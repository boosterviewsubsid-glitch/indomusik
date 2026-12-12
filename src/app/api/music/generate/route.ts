import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createFalClient } from "@fal-ai/client";
import { resolveRequestUser } from "@/lib/auth-server";
import { generateLyricsAndMetadata } from "@/lib/lyrics-generator";
import { pickCoverPalette } from "@/lib/demo-store";
import {
  applyVocalTagToLyrics,
  composeStylePrompt,
  ensureSongStructure,
  expandLyricsForDuration,
} from "@/lib/lyrics-structure";
import {
  buildDemoAudioUrl,
  createSongRecord,
  deductPointsAtomic,
  getSongById,
  refundPointsAtomic,
  updateSongRecord,
} from "@/lib/songs-repository";
import {
  DURATION_CONFIG,
  QUALITY_CONFIG,
  type MusicQuality,
  type Song,
  type TargetDuration,
  type VocalGender,
} from "@/types/music";

interface GenerateMusicBody {
  mode?: "simple" | "custom";
  quality?: MusicQuality;
  targetDuration?: TargetDuration;
  vocalGender?: VocalGender;
  referenceAudioUrl?: string;
  excludeStyles?: string;
  weirdness?: number;
  styleInfluence?: number;
  versionLabel?: string;
  versionGroupId?: string;
  prompt?: string;
  title?: string;
  lyrics?: string;
  style?: string;
  instrumental?: boolean;
  parentSongId?: string;
  parentSongTitle?: string;
}

function sanitizeFalCredentials(raw: string | undefined): string {
  return (raw || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^FAL_KEY=/i, "")
    .replace(/^Key\s+/i, "")
    .trim();
}

function clampSlider(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 50;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/**
 * Mengonversi metatags musikal kaya detail (misal "[Intro - Melodic Piano]")
 * menjadi tag struktur resmi MiniMax Music 3 ("[intro]", "[verse]", "[chorus]", dll.).
 */
function normalizeLyricsForMusic3(rawLyrics: string): string {
  const mappedLines = rawLyrics.split("\n").map((line) => {
    const trimmed = line.trim();
    if (!/^\[.*\]$/.test(trimmed)) return line;

    const lower = trimmed.toLowerCase();
    if (lower === "[male vocal]" || lower === "[female vocal]") {
      return trimmed;
    }
    if (lower.includes("intro")) return "[intro]";
    if (lower.includes("pre-chorus") || lower.includes("pre chorus"))
      return "[pre-chorus]";
    if (lower.includes("post-chorus") || lower.includes("post chorus"))
      return "[post-chorus]";
    if (lower.includes("chorus") || lower.includes("reff")) return "[chorus]";
    if (lower.includes("verse") || lower.includes("bait")) return "[verse]";
    if (lower.includes("bridge")) return "[bridge]";
    if (lower.includes("instrumental") || lower.includes("break"))
      return "[instrumental]";
    if (lower.includes("solo")) return "[solo]";
    if (lower.includes("outro")) return "[outro]";
    if (lower.includes("interlude")) return "[interlude]";
    if (lower.includes("hook")) return "[hook]";
    if (
      lower.includes("theme") ||
      lower.includes("development") ||
      lower.includes("climax")
    )
      return "[instrumental]";
    return "[verse]";
  });

  return mappedLines.join("\n").slice(0, 3500);
}

const EXTENDED_INSTRUMENTAL_TAGS = [
  "[Intro]",
  "[Main Theme A]",
  "[Development]",
  "[Main Theme A]",
  "[Bridge]",
  "[Solo Section]",
  "[Climax Theme]",
  "[Main Theme A]",
  "[Extended Outro]",
].join("\n\n");

function extractFalErrorMessage(err: unknown): string {
  if (!err || typeof err !== "object") {
    return String(err || "Kesalahan tidak diketahui dari fal.ai");
  }
  const falErr = err as {
    status?: number;
    message?: string;
    body?: {
      detail?: unknown;
      message?: string;
      error?: string;
    };
  };

  const detail = falErr.body?.detail;
  let detailStr = "";
  if (typeof detail === "string") {
    detailStr = detail;
  } else if (Array.isArray(detail)) {
    detailStr = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "msg" in item) {
          const loc = Array.isArray((item as { loc?: unknown[] }).loc)
            ? (item as { loc: unknown[] }).loc.join(".")
            : "";
          return loc
            ? `${loc}: ${String((item as { msg: unknown }).msg)}`
            : String((item as { msg: unknown }).msg);
        }
        return JSON.stringify(item);
      })
      .join("; ");
  } else if (detail && typeof detail === "object") {
    detailStr = JSON.stringify(detail);
  }

  const rawMsg =
    detailStr ||
    falErr.body?.message ||
    falErr.body?.error ||
    falErr.message ||
    "Gagal menghubungi antrean fal.ai MiniMax Music.";

  return falErr.status ? `fal.ai (${falErr.status}): ${rawMsg}` : rawMsg;
}

export async function POST(request: NextRequest) {
  let userUid = "guest-demo";
  let pointsDeducted = 0;

  try {
    const user = await resolveRequestUser(request);
    userUid = user.uid;

    const body = (await request.json()) as GenerateMusicBody;
    const mode = body.mode === "custom" ? "custom" : "simple";
    const targetDuration: TargetDuration =
      body.targetDuration === "short" ||
      body.targetDuration === "extended_5m"
        ? body.targetDuration
        : "standard";
    const isExtended = targetDuration === "extended_5m";
    // Full Extended (hingga 5 menit) dan Lanjutkan (Extend) otomatis memakai engine Pro Studio (minimax/music-3)
    const quality: MusicQuality =
      body.quality === "pro" || isExtended || Boolean(body.parentSongId)
        ? "pro"
        : "standard";
    const maxLyricsChars = DURATION_CONFIG[targetDuration].maxLyricsChars;
    const qualityMeta = QUALITY_CONFIG[quality];
    const costPoints = qualityMeta.costPoints;
    const instrumental = Boolean(body.instrumental);
    const vocalGender: VocalGender =
      !instrumental &&
      (body.vocalGender === "male" ||
        body.vocalGender === "female" ||
        body.vocalGender === "duet")
        ? body.vocalGender
        : "auto";
    const uploadedReferenceUrl =
      typeof body.referenceAudioUrl === "string" &&
      /^https:\/\//i.test(body.referenceAudioUrl.trim())
        ? body.referenceAudioUrl.trim()
        : undefined;

    // Fitur Lanjutkan (Extend): validasi lagu induk
    let parentSong: Song | null = null;
    if (body.parentSongId) {
      parentSong = await getSongById(body.parentSongId);
      if (!parentSong) {
        return NextResponse.json(
          { error: "Lagu induk tidak ditemukan untuk dilanjutkan." },
          { status: 404 }
        );
      }
      if (parentSong.status !== "completed" || !parentSong.audioUrl) {
        return NextResponse.json(
          { error: "Lagu induk belum selesai diproses, belum bisa dilanjutkan." },
          { status: 400 }
        );
      }
    }

    if (mode === "simple" && !body.prompt?.trim()) {
      return NextResponse.json(
        { error: "Masukkan deskripsi ide lagu terlebih dahulu." },
        { status: 400 }
      );
    }

    if (mode === "custom" && !instrumental && !body.lyrics?.trim()) {
      return NextResponse.json(
        { error: "Masukkan lirik lagu atau aktifkan mode Instrumental." },
        { status: 400 }
      );
    }

    // Potong poin (10 untuk Standard, 25 untuk Pro Studio) secara transaksi atomik
    let remainingPoints: number;
    try {
      remainingPoints = await deductPointsAtomic(user.uid, costPoints);
      pointsDeducted = costPoints;
    } catch (err) {
      if (err instanceof Error && err.message === "INSUFFICIENT_POINTS") {
        return NextResponse.json(
          {
            error: `Saldo poin tidak mencukupi. Dibutuhkan ${costPoints} poin untuk mode ${qualityMeta.label}.`,
          },
          { status: 402 }
        );
      }
      throw err;
    }

    let finalTitle = body.title?.trim() || "";
    let finalStyle =
      body.style?.trim() ||
      parentSong?.style ||
      "Modern Indonesian Pop, warm acoustic guitar, lush synth pads, expressive clear vocals, 105 BPM";
    let finalLyrics = instrumental
      ? isExtended
        ? EXTENDED_INSTRUMENTAL_TAGS
        : ""
      : body.lyrics?.trim() || "";

    // Jika Simple Mode dipilih, otomatis generate lirik & stylePrompt terlebih dahulu
    if (mode === "simple") {
      const generated = await generateLyricsAndMetadata({
        prompt: body.prompt?.trim() || "",
        style: body.style?.trim(),
        instrumental,
        targetDuration,
      });
      finalTitle = finalTitle || generated.title;
      finalStyle = body.style?.trim() || generated.stylePrompt;
      finalLyrics = instrumental
        ? isExtended
          ? generated.lyrics || EXTENDED_INSTRUMENTAL_TAGS
          : ""
        : generated.lyrics;
    } else if (!finalTitle) {
      finalTitle = instrumental ? "Karya Instrumental Baru" : "Lagu Kustom Baru";
    }

    // Tandai hasil Extend di koleksi sebagai "[Part 2 / Extended] Judul Lagu"
    if (parentSong) {
      const baseTitle = (finalTitle || parentSong.title)
        .replace(/^\[Part \d+ \/ Extended\]\s*/i, "")
        .replace(/\s*\(Lanjutan\)\s*$/i, "")
        .trim();
      finalTitle = `[Part 2 / Extended] ${baseTitle || parentSong.title}`;
    }

    // Pastikan struktur lirik lengkap (Intro ... Outro, tag per bagian) & tag vokal
    if (!instrumental) {
      finalLyrics = ensureSongStructure(finalLyrics, {
        requireIntro: !parentSong,
      });
      // Lirik singkat + durasi panjang: tambahkan pengulangan Chorus & Instrumental Solo
      if (!parentSong) {
        finalLyrics = expandLyricsForDuration(finalLyrics, targetDuration);
      }
      finalLyrics = applyVocalTagToLyrics(finalLyrics, vocalGender).slice(
        0,
        maxLyricsChars
      );
    }

    const excludeStyles = (body.excludeStyles || "").trim().slice(0, 80);
    const weirdness = clampSlider(body.weirdness);
    const styleInfluence = clampSlider(body.styleInfluence);

    const songId = `song-${randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const palette = pickCoverPalette(songId + finalTitle);

    const newSong: Song = {
      id: songId,
      userId: user.uid,
      userName: user.displayName,
      title: finalTitle,
      prompt: body.prompt?.trim() || "",
      lyrics: finalLyrics,
      style: finalStyle,
      instrumental,
      status: "processing",
      audioUrl: null,
      coverGradient: palette.gradient,
      coverAccent: palette.accent,
      duration: 0,
      favoritedBy: [],
      quality,
      targetDuration,
      vocalGender,
      ...(uploadedReferenceUrl ? { referenceAudioUrl: uploadedReferenceUrl } : {}),
      excludeStyles,
      weirdness,
      styleInfluence,
      ...(body.versionLabel ? { versionLabel: body.versionLabel } : {}),
      ...(body.versionGroupId ? { versionGroupId: body.versionGroupId } : {}),
      modelId: qualityMeta.modelId,
      costPoints,
      ...(parentSong ? { parentSongId: parentSong.id } : {}),
      ...(parentSong ? { parentSongTitle: parentSong.title } : {}),
      createdAt: now,
      updatedAt: now,
    };

    await createSongRecord(newSong);

    let referenceUsed = false;
    const falApiKey = sanitizeFalCredentials(
      process.env.FAL_KEY || process.env.FAL_AI
    );
    const appUrl = (
      process.env.NEXT_PUBLIC_APP_URL ||
      request.nextUrl.origin ||
      "http://localhost:3000"
    ).replace(/\/$/, "");
    const webhookUrl = `${appUrl}/api/music/webhook?songId=${encodeURIComponent(
      songId
    )}&userId=${encodeURIComponent(user.uid)}`;

    if (falApiKey) {
      try {
        const falClient = createFalClient({ credentials: falApiKey });
        const falPrompt = composeStylePrompt({
          style: finalStyle,
          vocalGender: instrumental ? "auto" : vocalGender,
          excludeStyles,
          weirdness,
          styleInfluence,
        });

        const queueInput: Record<string, unknown> =
          quality === "pro"
            ? {
                prompt: falPrompt,
                ...(instrumental && !isExtended
                  ? {}
                  : {
                      lyrics: normalizeLyricsForMusic3(
                        instrumental
                          ? finalLyrics || EXTENDED_INSTRUMENTAL_TAGS
                          : finalLyrics || finalTitle
                      ).slice(0, maxLyricsChars),
                    }),
              }
            : {
                prompt: falPrompt,
                lyrics_prompt: instrumental
                  ? "[Instrumental]"
                  : (finalLyrics || finalTitle).slice(0, maxLyricsChars),
              };

        const submitToFal = (input: Record<string, unknown>) =>
          falClient.queue.submit(qualityMeta.modelId, { input, webhookUrl });

        // Teruskan audio referensi (dari unggahan pengguna atau lagu induk Extend) ke fal.ai
        const effectiveReferenceUrl =
          uploadedReferenceUrl ||
          (parentSong?.audioUrl && /^https:\/\//i.test(parentSong.audioUrl)
            ? parentSong.audioUrl
            : null);

        let queueResult;
        if (effectiveReferenceUrl) {
          try {
            queueResult = await submitToFal({
              ...queueInput,
              reference_audio_url: effectiveReferenceUrl,
            });
            referenceUsed = true;
          } catch (refErr) {
            const refStatus = (refErr as { status?: number }).status;
            // Model menolak parameter referensi -> ulangi tanpa audio referensi
            if (refStatus === 400 || refStatus === 422) {
              queueResult = await submitToFal(queueInput);
            } else {
              throw refErr;
            }
          }
        } else {
          queueResult = await submitToFal(queueInput);
        }

        if (queueResult.request_id) {
          await updateSongRecord(songId, { externalId: queueResult.request_id });
          newSong.externalId = queueResult.request_id;
        }
      } catch (providerErr) {
        const falErrorDetail = extractFalErrorMessage(providerErr);
        console.error(
          "[API /api/music/generate] fal.ai gagal:",
          falErrorDetail,
          providerErr
        );
        await updateSongRecord(songId, {
          status: "failed",
          errorMessage: `${falErrorDetail} (${costPoints} poin dikembalikan)`,
        });
        const refundedPoints = await refundPointsAtomic(user.uid, costPoints);
        return NextResponse.json(
          {
            error: `Gagal memproses musik — ${falErrorDetail}. Poin Anda (${costPoints} poin) telah dikembalikan.`,
            detail: falErrorDetail,
            points: refundedPoints,
          },
          { status: 502 }
        );
      }
    } else {
      // Mode Simulasi Otomatis (8 detik) ketika FAL_KEY belum diisi
      const demoUrl = buildDemoAudioUrl(finalStyle, songId);
      setTimeout(() => {
        updateSongRecord(songId, {
          status: "completed",
          audioUrl: demoUrl,
          duration: 18,
        }).catch((err) =>
          console.error("[Simulation] Gagal memperbarui status lagu:", err)
        );
      }, 8000);
    }

    return NextResponse.json({
      song: newSong,
      points: remainingPoints,
      simulated: !falApiKey,
      referenceUsed,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED_TOKEN") {
      return NextResponse.json(
        { error: "Sesi login tidak valid. Silakan masuk kembali." },
        { status: 401 }
      );
    }
    if (pointsDeducted > 0) {
      await refundPointsAtomic(userUid, pointsDeducted).catch(() => {});
    }
    console.error("[API /api/music/generate] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat membuat lagu." },
      { status: 500 }
    );
  }
}
