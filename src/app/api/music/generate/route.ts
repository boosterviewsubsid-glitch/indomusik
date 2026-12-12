import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createFalClient } from "@fal-ai/client";
import { resolveRequestUser } from "@/lib/auth-server";
import { generateLyricsAndMetadata } from "@/lib/lyrics-generator";
import { pickCoverPalette } from "@/lib/demo-store";
import {
  buildContinuationLyricsForStage,
  extractAiErrorMessage,
  generateWithLyria3Pro,
} from "@/lib/lyria-engine";
import { uploadFinalSongAudio } from "@/lib/music-postprocessor";
import {
  normalizeLyricsForMiniMax,
  preprocessMusicGeneration,
  sanitizeEnvKey,
} from "@/lib/music-preprocessor";
import {
  buildDemoAudioUrl,
  createSongRecord,
  deductPointsAtomic,
  getSongById,
  refundPointsAtomic,
  updateSongRecord,
} from "@/lib/songs-repository";
import {
  QUALITY_CONFIG,
  type MusicQuality,
  type Song,
  type TargetDuration,
  type VocalGender,
} from "@/types/music";

export const maxDuration = 300;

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

function clampSlider(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 50;
  return Math.min(100, Math.max(0, Math.round(n)));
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
    const quality: MusicQuality =
      body.quality === "pro" || isExtended || Boolean(body.parentSongId)
        ? "pro"
        : "standard";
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

    // Potong poin secara transaksi atomik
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

    const rawTitle = body.title?.trim() || "";
    let rawStyle = body.style?.trim() || "";
    let rawLyrics = instrumental ? "" : body.lyrics?.trim() || "";
    let resolvedTitle = rawTitle;

    // Jika Simple Mode dipilih, otomatis generate lirik & Sound description terlebih dahulu
    if (mode === "simple") {
      const generated = await generateLyricsAndMetadata({
        prompt: body.prompt?.trim() || "",
        style: rawStyle || undefined,
        instrumental,
        targetDuration,
      });
      resolvedTitle = resolvedTitle || generated.title;
      rawStyle = rawStyle || generated.stylePrompt;
      rawLyrics = instrumental ? "" : generated.lyrics;
    }

    const excludeStyles = (body.excludeStyles || "").trim().slice(0, 80);
    const weirdness = clampSlider(body.weirdness);
    const styleInfluence = clampSlider(body.styleInfluence);

    // Modul pra-pemrosesan: perkaya Style, rapikan & validasi Lirik/Metatags,
    // bersihkan lirik pada mode Instrumental, dan terjemahkan Karakter Vokal + Referensi Audio
    const preprocessed = preprocessMusicGeneration({
      title: resolvedTitle,
      rawStyle,
      rawLyrics,
      instrumental,
      vocalGender,
      targetDuration,
      excludeStyles,
      weirdness,
      styleInfluence,
      uploadedReferenceUrl,
      parentSong,
    });

    const finalTitle = preprocessed.finalTitle;
    const finalStyle = preprocessed.displayStyle;
    const finalLyrics = preprocessed.finalLyrics;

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
      vocalGender: preprocessed.vocalGender,
      ...(preprocessed.effectiveReferenceUrl
        ? { referenceAudioUrl: preprocessed.effectiveReferenceUrl }
        : {}),
      excludeStyles,
      weirdness,
      styleInfluence,
      ...(body.versionLabel ? { versionLabel: body.versionLabel } : {}),
      ...(body.versionGroupId ? { versionGroupId: body.versionGroupId } : {}),
      modelId: qualityMeta.modelId,
      costPoints,
      ...(parentSong ? { parentSongId: parentSong.id } : {}),
      ...(parentSong ? { parentSongTitle: parentSong.title } : {}),
      ...(isExtended ? { extendedStage: 1 } : {}),
      createdAt: now,
      updatedAt: now,
    };

    await createSongRecord(newSong);

    const geminiApiKey = sanitizeEnvKey(process.env.GEMINI_API_KEY);
    const falApiKey = sanitizeEnvKey(process.env.FAL_KEY || process.env.FAL_AI);
    const soundPrompt = preprocessed.lyriaSoundPrompt;

    // 1. Engine Utama: Google Lyria 3 Pro (`lyria-3-pro-preview`) via @google/genai
    let lyriaErrorMsg: string | null = null;
    if (geminiApiKey) {
      try {
        const lyriaResult = await generateWithLyria3Pro({
          geminiApiKey,
          title: finalTitle,
          soundDescription: soundPrompt,
          dynamicsGuide: preprocessed.dynamicsGuide,
          mixingGuide: preprocessed.mixingGuide,
          vocalGender,
          instrumental,
          lyrics: finalLyrics,
          targetDuration,
          parentSong,
        });

        const permanentUrl = await uploadFinalSongAudio({
          userId: user.uid,
          songId,
          buffer: lyriaResult.buffer,
          contentType: lyriaResult.mimeType,
        });

        await updateSongRecord(songId, {
          status: "completed",
          audioUrl: permanentUrl,
          duration: lyriaResult.measuredDuration,
          modelId: "lyria-3-pro-preview",
        });

        newSong.status = "completed";
        newSong.audioUrl = permanentUrl;
        newSong.duration = lyriaResult.measuredDuration;
        newSong.modelId = "lyria-3-pro-preview";

        return NextResponse.json({
          song: newSong,
          points: remainingPoints,
          simulated: false,
          engine: "lyria-3-pro-preview",
        });
      } catch (lyriaErr) {
        lyriaErrorMsg = extractAiErrorMessage(lyriaErr, "Lyria 3 Pro");
        console.warn(
          "[API /api/music/generate] Lyria 3 Pro gagal, mencoba fallback fal.ai jika tersedia:",
          lyriaErrorMsg
        );
      }
    }

    // 2. Fallback Otomatis ke fal-ai/minimax-music/v2 jika Lyria 3 Pro terkendala kuota/akses
    if (falApiKey) {
      const appUrl = (
        process.env.NEXT_PUBLIC_APP_URL ||
        request.nextUrl.origin ||
        "http://localhost:3000"
      ).replace(/\/$/, "");
      const webhookUrl = `${appUrl}/api/music/webhook?songId=${encodeURIComponent(
        songId
      )}&userId=${encodeURIComponent(user.uid)}&extendStage=1`;

      try {
        const falClient = createFalClient({ credentials: falApiKey });
        const falModelId = "fal-ai/minimax-music/v2";
        const falPrompt = preprocessed.minimaxSoundPrompt;

        const stage1Lyrics = isExtended
          ? buildContinuationLyricsForStage(
              finalLyrics || finalTitle,
              1,
              instrumental
            )
          : finalLyrics || finalTitle;

        const queueInput: { prompt: string; lyrics_prompt: string } = {
          prompt: falPrompt,
          lyrics_prompt: instrumental
            ? "[Instrumental]"
            : normalizeLyricsForMiniMax(stage1Lyrics).slice(0, 3000),
        };

        const effectiveReferenceUrl = preprocessed.effectiveReferenceUrl;

        const submitToFal = (
          input: { prompt: string; lyrics_prompt: string } & Record<
            string,
            unknown
          >
        ) => falClient.queue.submit(falModelId, { input, webhookUrl });

        let queueResult;
        if (effectiveReferenceUrl) {
          try {
            queueResult = await submitToFal({
              ...queueInput,
              reference_audio_url: effectiveReferenceUrl,
            });
          } catch (refErr) {
            const refStatus = (refErr as { status?: number }).status;
            if (refStatus === 400 || refStatus === 422) {
              queueResult = await submitToFal(queueInput);
            } else {
              throw refErr;
            }
          }
        } else {
          queueResult = await submitToFal(queueInput);
        }

        await updateSongRecord(songId, {
          modelId: falModelId,
          ...(queueResult.request_id ? { externalId: queueResult.request_id } : {}),
        });
        newSong.modelId = falModelId;
        if (queueResult.request_id) {
          newSong.externalId = queueResult.request_id;
        }

        return NextResponse.json({
          song: newSong,
          points: remainingPoints,
          simulated: false,
          engine: falModelId,
          fallbackFromLyria: Boolean(lyriaErrorMsg),
        });
      } catch (falErr) {
        const falErrorDetail = extractAiErrorMessage(falErr, "fal.ai");
        const combinedError = lyriaErrorMsg
          ? `${lyriaErrorMsg} | Fallback ${falErrorDetail}`
          : falErrorDetail;

        await updateSongRecord(songId, {
          status: "failed",
          errorMessage: `${combinedError} (${costPoints} poin dikembalikan)`,
        });
        const refundedPoints = await refundPointsAtomic(user.uid, costPoints);
        return NextResponse.json(
          {
            error: `Gagal memproses musik — ${combinedError}. Poin Anda (${costPoints} poin) telah dikembalikan.`,
            detail: combinedError,
            points: refundedPoints,
          },
          { status: 502 }
        );
      }
    }

    // Jika Lyria gagal dan FAL_KEY tidak tersedia, kembalikan poin
    if (lyriaErrorMsg) {
      await updateSongRecord(songId, {
        status: "failed",
        errorMessage: `${lyriaErrorMsg} (${costPoints} poin dikembalikan)`,
      });
      const refundedPoints = await refundPointsAtomic(user.uid, costPoints);
      return NextResponse.json(
        {
          error: `Gagal memproses musik — ${lyriaErrorMsg}. Poin Anda (${costPoints} poin) telah dikembalikan.`,
          detail: lyriaErrorMsg,
          points: refundedPoints,
        },
        { status: 502 }
      );
    }

    // Mode Simulasi Otomatis (8 detik) ketika GEMINI_API_KEY & FAL_KEY belum diisi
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

    return NextResponse.json({
      song: newSong,
      points: remainingPoints,
      simulated: true,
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
