import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { GoogleGenAI, Modality } from "@google/genai";
import { createFalClient } from "@fal-ai/client";
import { resolveRequestUser } from "@/lib/auth-server";
import { generateLyricsAndMetadata } from "@/lib/lyrics-generator";
import { pickCoverPalette } from "@/lib/demo-store";
import { measureAudioBufferDurationSeconds } from "@/lib/audio-utils";
import {
  crossfadeAudioSegments,
  postprocessAudioSegments,
  uploadFinalSongAudio,
} from "@/lib/music-postprocessor";
import { preprocessMusicGeneration } from "@/lib/music-preprocessor";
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

function sanitizeKey(raw: string | undefined): string {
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

function normalizeLyricsForMiniMax(rawLyrics: string): string {
  const mappedLines = rawLyrics.split("\n").map((line) => {
    const trimmed = line.trim();
    if (!/^\[.*\]$/.test(trimmed)) return line;

    const lower = trimmed.toLowerCase();
    if (lower === "[male vocal]" || lower === "[female vocal]" || lower === "[duet vocal]") {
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

function extractErrorMessage(err: unknown, prefixLabel: string): string {
  if (!err || typeof err !== "object") {
    return `${prefixLabel}: ${String(err || "Kesalahan tidak diketahui")}`;
  }
  const apiErr = err as {
    status?: number;
    message?: string;
    body?: {
      detail?: unknown;
      message?: string;
      error?: string;
    };
  };

  const detail = apiErr.body?.detail;
  let detailStr = "";
  if (typeof detail === "string") {
    detailStr = detail;
  } else if (Array.isArray(detail)) {
    detailStr = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "msg" in item) {
          return String((item as { msg: unknown }).msg);
        }
        return JSON.stringify(item);
      })
      .join("; ");
  }

  const rawMsg =
    detailStr ||
    apiErr.body?.message ||
    apiErr.body?.error ||
    apiErr.message ||
    "Gagal memproses permintaan.";

  return apiErr.status
    ? `${prefixLabel} (${apiErr.status}): ${rawMsg}`
    : `${prefixLabel}: ${rawMsg}`;
}

function buildLyriaPrompt(options: {
  title: string;
  soundDescription: string;
  dynamicsGuide: string;
  mixingGuide: string;
  vocalGender: VocalGender;
  instrumental: boolean;
  lyrics: string;
  parentSong: Song | null;
  partStage?: "part1" | "part2" | "part3";
}): string {
  const vocalInstruction = options.instrumental
    ? "Purely instrumental composition, NO vocals or singing."
    : options.vocalGender === "male"
    ? "Vocals: prominent male lead vocals, rich masculine voice."
    : options.vocalGender === "female"
    ? "Vocals: prominent female lead vocals, clear feminine voice."
    : options.vocalGender === "duet"
    ? "Vocals: melodic male and female vocal duet, harmonizing vocals."
    : "Vocals: natural expressive vocals matching the Indonesian song style.";

  const extendNote = options.parentSong
    ? `\nContinuation context: Seamlessly continue the song "${options.parentSong.title}", keeping the exact same tempo, key, instrumentation, and vocal timbre.`
    : "";

  const stageNote =
    options.partStage === "part1"
      ? "\nSection focus (Part 1 of 2): Build the extended instrumental intro, first verse, pre-chorus, chorus, and mid-song instrumental break."
      : options.partStage === "part2"
      ? "\nSection focus (Part 2 of 2): Seamlessly continue from Part 1 into the bridge, extended musical solo, final verse, double chorus finale, and long fade-out outro."
      : options.partStage === "part3"
      ? "\nSection focus (Part 3 - Extended Outro & Solo): Continue seamlessly with an extended expressive musical solo, triumphant double chorus encore, and gradual long fade-out outro."
      : "";

  return `Create a full studio-quality music track titled "${options.title}".
Sound & Instrumentation: ${options.soundDescription}
Arrangement Dynamics: ${options.dynamicsGuide}
Studio Mixing Balance: ${options.mixingGuide}
${vocalInstruction}${extendNote}${stageNote}

${
  options.instrumental
    ? `Instrumental Structure:\n${options.lyrics || "[Intro] -> [Main Theme] -> [Solo] -> [Outro]"}`
    : `Lyrics & Musical Structure:\n${options.lyrics}`
}`;
}

async function callLyria3ProSingle(
  ai: GoogleGenAI,
  prompt: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  const response = await ai.models.generateContent({
    model: "lyria-3-pro-preview",
    contents: prompt,
    config: {
      responseModalities: [Modality.AUDIO, Modality.TEXT],
    },
  });

  const parts = response.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    if (
      part.inlineData?.data &&
      (!part.inlineData.mimeType || part.inlineData.mimeType.startsWith("audio/"))
    ) {
      return {
        buffer: Buffer.from(part.inlineData.data, "base64"),
        mimeType: part.inlineData.mimeType || "audio/mpeg",
      };
    }
  }

  throw new Error("Lyria 3 Pro tidak mengembalikan data audio pada respons.");
}

async function generateWithLyria3Pro(options: {
  geminiApiKey: string;
  title: string;
  soundDescription: string;
  dynamicsGuide: string;
  mixingGuide: string;
  vocalGender: VocalGender;
  instrumental: boolean;
  lyrics: string;
  targetDuration: TargetDuration;
  parentSong: Song | null;
}): Promise<{ buffer: Buffer; mimeType: string; measuredDuration: number }> {
  const ai = new GoogleGenAI({ apiKey: options.geminiApiKey });

  if (options.targetDuration !== "extended_5m") {
    const prompt = buildLyriaPrompt({
      title: options.title,
      soundDescription: options.soundDescription,
      dynamicsGuide: options.dynamicsGuide,
      mixingGuide: options.mixingGuide,
      vocalGender: options.vocalGender,
      instrumental: options.instrumental,
      lyrics: options.lyrics,
      parentSong: options.parentSong,
    });
    const single = await callLyria3ProSingle(ai, prompt);
    return {
      ...single,
      measuredDuration: measureAudioBufferDurationSeconds(single.buffer),
    };
  }

  // Untuk durasi Full Extended (5-6 menit): render tahap 1, cek durasi, dan sambung otomatis bila < 300 detik
  const lines = options.lyrics.split("\n");
  const midpoint = Math.ceil(lines.length / 2);
  const part1Lyrics = lines.slice(0, midpoint).join("\n").trim() || options.lyrics;
  const part2Lyrics = lines.slice(midpoint).join("\n").trim() || options.lyrics;

  const part1 = await callLyria3ProSingle(
    ai,
    buildLyriaPrompt({
      title: options.title,
      soundDescription: options.soundDescription,
      dynamicsGuide: options.dynamicsGuide,
      mixingGuide: options.mixingGuide,
      vocalGender: options.vocalGender,
      instrumental: options.instrumental,
      lyrics: part1Lyrics,
      parentSong: options.parentSong,
      partStage: "part1",
    })
  );

  const buffers: Buffer[] = [part1.buffer];
  let totalDuration = measureAudioBufferDurationSeconds(part1.buffer);

  if (totalDuration < 300) {
    try {
      const part2 = await callLyria3ProSingle(
        ai,
        buildLyriaPrompt({
          title: `${options.title} (Bagian 2)`,
          soundDescription: options.soundDescription,
          dynamicsGuide: options.dynamicsGuide,
          mixingGuide: options.mixingGuide,
          vocalGender: options.vocalGender,
          instrumental: options.instrumental,
          lyrics: part2Lyrics,
          parentSong: options.parentSong,
          partStage: "part2",
        })
      );
      buffers.push(part2.buffer);
      totalDuration = postprocessAudioSegments(buffers).duration;
    } catch (stage2Err) {
      console.warn(
        "[Lyria 3 Pro] Tahap 2 gagal, menggunakan audio Tahap 1:",
        stage2Err instanceof Error ? stage2Err.message : stage2Err
      );
    }
  }

  // Jika gabungan Tahap 1 + 2 masih di bawah 5 menit (< 285 detik), lakukan penyambungan Tahap 3
  if (buffers.length === 2 && totalDuration > 0 && totalDuration < 285) {
    try {
      const encoreLyrics = options.instrumental
        ? "[Extended Musical Solo]\n\n[Climax Theme]\n\n[Outro - Long Fade Out]"
        : `[Extended Musical Solo]\n\n[Double Chorus Finale]\n${part2Lyrics
            .split("\n")
            .filter((l) => l.trim() && !/^\[.*\]$/.test(l.trim()))
            .slice(-6)
            .join("\n")}\n\n[Outro - Long Fade Out]`;

      const part3 = await callLyria3ProSingle(
        ai,
        buildLyriaPrompt({
          title: `${options.title} (Finale)`,
          soundDescription: options.soundDescription,
          dynamicsGuide: options.dynamicsGuide,
          mixingGuide: options.mixingGuide,
          vocalGender: options.vocalGender,
          instrumental: options.instrumental,
          lyrics: encoreLyrics,
          parentSong: options.parentSong,
          partStage: "part3",
        })
      );
      buffers.push(part3.buffer);
    } catch (stage3Err) {
      console.warn(
        "[Lyria 3 Pro] Tahap 3 opsional dilewati:",
        stage3Err instanceof Error ? stage3Err.message : stage3Err
      );
    }
  }

  const stitched = await crossfadeAudioSegments(buffers, 2.5);
  return {
    buffer: stitched.buffer,
    mimeType: part1.mimeType,
    measuredDuration: stitched.duration,
  };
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

    const geminiApiKey = sanitizeKey(process.env.GEMINI_API_KEY);
    const falApiKey = sanitizeKey(process.env.FAL_KEY || process.env.FAL_AI);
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
        lyriaErrorMsg = extractErrorMessage(lyriaErr, "Lyria 3 Pro");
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

        // Untuk Full Extended (5-6 menit), kirim bagian pertama lirik pada Tahap 1
        // lalu webhook otomatis melanjutkan Tahap 2 di latar belakang & menggabungkannya dengan crossfade
        let stage1Lyrics = finalLyrics || finalTitle;
        if (isExtended && !instrumental) {
          const allLines = stage1Lyrics.split("\n");
          const mid = Math.ceil(allLines.length / 2);
          stage1Lyrics = allLines.slice(0, mid).join("\n").trim() || stage1Lyrics;
        }

        const queueInput: { prompt: string; lyrics_prompt: string } = {
          prompt: falPrompt,
          lyrics_prompt: instrumental
            ? "[Instrumental]"
            : normalizeLyricsForMiniMax(stage1Lyrics).slice(0, maxLyricsChars),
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
        const falErrorDetail = extractErrorMessage(falErr, "fal.ai");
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
