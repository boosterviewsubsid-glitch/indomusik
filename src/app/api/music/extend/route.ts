import { NextRequest, NextResponse } from "next/server";
import { createFalClient } from "@fal-ai/client";
import { resolveRequestUser } from "@/lib/auth-server";
import { generateLyricsAndMetadata } from "@/lib/lyrics-generator";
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
  deductPointsAtomic,
  getSongById,
  refundPointsAtomic,
  updateSongRecord,
} from "@/lib/songs-repository";
import { GENERATION_COST_POINTS, type Song } from "@/types/music";

export const maxDuration = 300;

const AUTO_EXTEND_COST_POINTS = GENERATION_COST_POINTS;

export async function POST(request: NextRequest) {
  let userUid = "guest-demo";
  let pointsDeducted = 0;
  let targetSong: Song | null = null;

  try {
    const user = await resolveRequestUser(request);
    userUid = user.uid;

    const body = (await request.json()) as { songId?: string };
    const songId = body.songId?.trim();
    if (!songId) {
      return NextResponse.json(
        { error: "Parameter songId diperlukan untuk extend otomatis." },
        { status: 400 }
      );
    }

    const existing = await getSongById(songId);
    if (!existing) {
      return NextResponse.json(
        { error: "Lagu tidak ditemukan." },
        { status: 404 }
      );
    }

    if (existing.status !== "completed" || !existing.audioUrl) {
      return NextResponse.json(
        { error: "Lagu belum selesai diproses, belum dapat diperpanjang." },
        { status: 400 }
      );
    }

    if (existing.duration >= 300) {
      return NextResponse.json(
        { error: "Lagu ini sudah berdurasi penuh (≥ 5 menit)." },
        { status: 400 }
      );
    }

    targetSong = existing;

    let remainingPoints: number;
    try {
      remainingPoints = await deductPointsAtomic(
        user.uid,
        AUTO_EXTEND_COST_POINTS
      );
      pointsDeducted = AUTO_EXTEND_COST_POINTS;
    } catch (err) {
      if (err instanceof Error && err.message === "INSUFFICIENT_POINTS") {
        return NextResponse.json(
          {
            error: `Saldo poin tidak mencukupi. Dibutuhkan ${AUTO_EXTEND_COST_POINTS} poin untuk Extend Otomatis.`,
          },
          { status: 402 }
        );
      }
      throw err;
    }

    const previousAudioUrl = existing.audioUrl;
    const previousDuration = existing.duration || 0;
    const hasHttpSource = /^https:\/\//i.test(previousAudioUrl);

    // 1. Otomatis buat kelanjutan lirik & struktur dengan AI tanpa input manual pengguna
    const continuation = await generateLyricsAndMetadata({
      prompt: `Lanjutkan secara mulus klimaks, solo instrumen, dan finale untuk lagu "${existing.title}"`,
      style: existing.style,
      instrumental: existing.instrumental,
      targetDuration: "extended_5m",
      extendFrom: {
        title: existing.title,
        style: existing.style,
        lyrics: existing.lyrics,
      },
    });

    const mergedLyrics = existing.instrumental
      ? ""
      : `${existing.lyrics.trim()}\n\n${continuation.lyrics.trim()}`
          .trim()
          .slice(0, 3500);

    const preprocessed = preprocessMusicGeneration({
      title: existing.title,
      rawStyle: existing.style || continuation.stylePrompt,
      rawLyrics: mergedLyrics,
      instrumental: existing.instrumental,
      vocalGender: existing.vocalGender || "auto",
      targetDuration: "extended_5m",
      excludeStyles: existing.excludeStyles,
      weirdness: existing.weirdness,
      styleInfluence: existing.styleInfluence,
      uploadedReferenceUrl: hasHttpSource ? previousAudioUrl : undefined,
      parentSong: existing,
    });

    const nextStage = hasHttpSource ? 2 : 1;
    const initialSegments = hasHttpSource ? [previousAudioUrl] : [];

    await updateSongRecord(existing.id, {
      status: "processing",
      quality: "pro",
      targetDuration: "extended_5m",
      lyrics: preprocessed.finalLyrics || existing.lyrics,
      style: preprocessed.displayStyle,
      part1AudioUrl: hasHttpSource ? previousAudioUrl : undefined,
      segmentAudioUrls: initialSegments,
      extendedStage: nextStage,
      costPoints: AUTO_EXTEND_COST_POINTS,
      errorMessage: "",
    });

    const updatedProcessingSong: Song = {
      ...existing,
      status: "processing",
      quality: "pro",
      targetDuration: "extended_5m",
      lyrics: preprocessed.finalLyrics || existing.lyrics,
      style: preprocessed.displayStyle,
      part1AudioUrl: hasHttpSource ? previousAudioUrl : undefined,
      segmentAudioUrls: initialSegments,
      extendedStage: nextStage,
      costPoints: AUTO_EXTEND_COST_POINTS,
      errorMessage: "",
      updatedAt: new Date().toISOString(),
    };

    const geminiApiKey = sanitizeEnvKey(process.env.GEMINI_API_KEY);
    const falApiKey = sanitizeEnvKey(process.env.FAL_KEY || process.env.FAL_AI);

    // 2. Coba Google Lyria 3 Pro terlebih dahulu (langsung sambungkan dengan bagian 1 bila HTTPS)
    let lyriaErrorMsg: string | null = null;
    if (geminiApiKey) {
      try {
        const initialBuffers: Buffer[] = [];
        if (hasHttpSource) {
          const dl = await fetch(previousAudioUrl);
          if (dl.ok) {
            initialBuffers.push(Buffer.from(await dl.arrayBuffer()));
          }
        }

        const lyriaResult = await generateWithLyria3Pro({
          geminiApiKey,
          title: existing.title,
          soundDescription: preprocessed.lyriaSoundPrompt,
          dynamicsGuide: preprocessed.dynamicsGuide,
          mixingGuide: preprocessed.mixingGuide,
          vocalGender: preprocessed.vocalGender,
          instrumental: existing.instrumental,
          lyrics: preprocessed.finalLyrics || existing.lyrics,
          targetDuration: "extended_5m",
          parentSong: existing,
          initialBuffers,
          startStage: initialBuffers.length > 0 ? 2 : 1,
        });

        const permanentUrl = await uploadFinalSongAudio({
          userId: user.uid,
          songId: existing.id,
          buffer: lyriaResult.buffer,
          contentType: lyriaResult.mimeType,
        });

        await updateSongRecord(existing.id, {
          status: "completed",
          audioUrl: permanentUrl,
          duration: lyriaResult.measuredDuration,
          modelId: "lyria-3-pro-preview",
        });

        return NextResponse.json({
          song: {
            ...updatedProcessingSong,
            status: "completed",
            audioUrl: permanentUrl,
            duration: lyriaResult.measuredDuration,
            modelId: "lyria-3-pro-preview",
          },
          points: remainingPoints,
          engine: "lyria-3-pro-preview",
        });
      } catch (lyriaErr) {
        lyriaErrorMsg = extractAiErrorMessage(lyriaErr, "Lyria 3 Pro");
        console.warn(
          "[API /api/music/extend] Lyria 3 Pro gagal, mencoba fal.ai:",
          lyriaErrorMsg
        );
      }
    }

    // 3. Fallback ke fal.ai MiniMax Music (webhook otomatis akan melanjutkannya hingga >= 5 menit & merge 1 file)
    if (falApiKey) {
      const appUrl = (
        process.env.NEXT_PUBLIC_APP_URL ||
        request.nextUrl.origin ||
        "http://localhost:3000"
      ).replace(/\/$/, "");
      const webhookUrl = `${appUrl}/api/music/webhook?songId=${encodeURIComponent(
        existing.id
      )}&userId=${encodeURIComponent(user.uid)}&extendStage=${nextStage}`;

      try {
        const falClient = createFalClient({ credentials: falApiKey });
        const falModelId = "fal-ai/minimax-music/v2";
        const stageLyrics = buildContinuationLyricsForStage(
          preprocessed.finalLyrics || continuation.lyrics,
          nextStage,
          existing.instrumental
        );

        const queueInput = {
          prompt: preprocessed.minimaxSoundPrompt,
          lyrics_prompt: existing.instrumental
            ? "[Instrumental]"
            : normalizeLyricsForMiniMax(stageLyrics).slice(0, 3000),
        };

        let queueResult;
        if (hasHttpSource) {
          try {
            queueResult = await falClient.queue.submit(falModelId, {
              input: {
                ...queueInput,
                reference_audio_url: previousAudioUrl,
              } as typeof queueInput & Record<string, unknown>,
              webhookUrl,
            });
          } catch (refErr) {
            const refStatus = (refErr as { status?: number }).status;
            if (refStatus === 400 || refStatus === 422) {
              queueResult = await falClient.queue.submit(falModelId, {
                input: queueInput,
                webhookUrl,
              });
            } else {
              throw refErr;
            }
          }
        } else {
          queueResult = await falClient.queue.submit(falModelId, {
            input: queueInput,
            webhookUrl,
          });
        }

        await updateSongRecord(existing.id, {
          modelId: falModelId,
          ...(queueResult.request_id
            ? { externalId: queueResult.request_id }
            : {}),
        });

        return NextResponse.json({
          song: {
            ...updatedProcessingSong,
            modelId: falModelId,
            ...(queueResult.request_id
              ? { externalId: queueResult.request_id }
              : {}),
          },
          points: remainingPoints,
          engine: falModelId,
          fallbackFromLyria: Boolean(lyriaErrorMsg),
        });
      } catch (falErr) {
        const falErrorDetail = extractAiErrorMessage(falErr, "fal.ai");
        const combinedError = lyriaErrorMsg
          ? `${lyriaErrorMsg} | Fallback ${falErrorDetail}`
          : falErrorDetail;

        // Pulihkan lagu semula agar lagu yang sudah selesai tidak rusak
        await updateSongRecord(existing.id, {
          status: "completed",
          audioUrl: previousAudioUrl,
          duration: previousDuration,
          errorMessage: "",
        });
        const refundedPoints = await refundPointsAtomic(
          user.uid,
          AUTO_EXTEND_COST_POINTS
        );
        return NextResponse.json(
          {
            error: `Extend otomatis gagal — ${combinedError}. Poin Anda (${AUTO_EXTEND_COST_POINTS} poin) telah dikembalikan.`,
            points: refundedPoints,
          },
          { status: 502 }
        );
      }
    }

    if (lyriaErrorMsg) {
      await updateSongRecord(existing.id, {
        status: "completed",
        audioUrl: previousAudioUrl,
        duration: previousDuration,
        errorMessage: "",
      });
      const refundedPoints = await refundPointsAtomic(
        user.uid,
        AUTO_EXTEND_COST_POINTS
      );
      return NextResponse.json(
        {
          error: `Extend otomatis gagal — ${lyriaErrorMsg}. Poin Anda (${AUTO_EXTEND_COST_POINTS} poin) telah dikembalikan.`,
          points: refundedPoints,
        },
        { status: 502 }
      );
    }

    // 4. Mode Simulasi Lokal (jika GEMINI_API_KEY & FAL_KEY belum diset)
    const demoUrl = buildDemoAudioUrl(existing.style, existing.id);
    setTimeout(() => {
      updateSongRecord(existing.id, {
        status: "completed",
        audioUrl: hasHttpSource ? previousAudioUrl : demoUrl,
        duration: 312,
      }).catch((err) =>
        console.error("[Simulation Extend] Gagal update lagu:", err)
      );
    }, 6000);

    return NextResponse.json({
      song: updatedProcessingSong,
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
    if (targetSong) {
      await updateSongRecord(targetSong.id, {
        status: "completed",
        audioUrl: targetSong.audioUrl,
        duration: targetSong.duration || 0,
        errorMessage: "",
      }).catch(() => {});
    }
    if (pointsDeducted > 0) {
      await refundPointsAtomic(userUid, pointsDeducted).catch(() => {});
    }
    console.error("[API /api/music/extend] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menjalankan extend otomatis." },
      { status: 500 }
    );
  }
}
