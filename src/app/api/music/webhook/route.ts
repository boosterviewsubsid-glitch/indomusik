import { NextRequest, NextResponse } from "next/server";
import { createFalClient } from "@fal-ai/client";
import { measureAudioBufferDurationSeconds } from "@/lib/audio-utils";
import {
  cleanupTemporaryPart1,
  crossfadeAudioSegments,
  uploadFinalSongAudio,
  uploadTemporaryPart1,
} from "@/lib/music-postprocessor";
import {
  getSongById,
  refundPointsAtomic,
  updateSongRecord,
} from "@/lib/songs-repository";
import { GENERATION_COST_POINTS } from "@/types/music";

interface FalWebhookPayload {
  songId?: string;
  userId?: string;
  request_id?: string;
  status?: string;
  error?: string;
  payload?: {
    audio?: { url?: string; duration?: number };
    audio_file?: { url?: string; duration?: number };
    url?: string;
    duration?: number;
    detail?: unknown;
  };
  output?: {
    audio_url?: string;
    url?: string;
    duration?: number;
  };
  audio_url?: string;
  duration?: number;
}

function extractAudioDuration(body: FalWebhookPayload): number {
  const candidate =
    body.payload?.audio?.duration ??
    body.payload?.audio_file?.duration ??
    body.payload?.duration ??
    body.output?.duration ??
    body.duration;
  return typeof candidate === "number" && Number.isFinite(candidate) && candidate > 0
    ? Math.round(candidate)
    : 0;
}

function extractAudioUrl(body: FalWebhookPayload): string | null {
  return (
    body.payload?.audio?.url ||
    body.payload?.audio_file?.url ||
    body.payload?.url ||
    body.output?.audio_url ||
    body.output?.url ||
    body.audio_url ||
    null
  );
}

async function downloadAudioBuffer(
  sourceUrl: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const res = await fetch(sourceUrl);
  if (!res.ok) {
    throw new Error(`Gagal mengunduh audio (${res.status})`);
  }
  const arrayBuffer = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: res.headers.get("content-type") || "audio/mpeg",
  };
}

function extractSecondHalfLyrics(lyrics: string): string {
  const lines = lyrics.split("\n");
  const midpoint = Math.ceil(lines.length / 2);
  return (
    lines.slice(midpoint).join("\n").trim() ||
    "[Bridge]\n\n[Extended Musical Solo]\n\n[Double Chorus Finale]\n\n[Outro - Long Fade Out]"
  );
}

export async function POST(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const body = (await request.json()) as FalWebhookPayload;

    const songId = searchParams.get("songId") || body.songId;
    if (!songId) {
      return NextResponse.json(
        { error: "Parameter songId tidak ditemukan." },
        { status: 400 }
      );
    }

    const song = await getSongById(songId);
    if (!song) {
      return NextResponse.json(
        { error: "Dokumen lagu tidak ditemukan." },
        { status: 404 }
      );
    }

    const targetUserId = searchParams.get("userId") || body.userId || song.userId;
    const extendStage = Number(searchParams.get("extendStage") || "1");
    const rawStatus = (body.status || "").toUpperCase();
    const isOk = rawStatus === "OK" || rawStatus === "COMPLETED" || rawStatus === "";
    const isFailed =
      rawStatus === "ERROR" ||
      rawStatus === "FAILED" ||
      Boolean(body.error) ||
      !isOk;

    const refundAmount = song.costPoints || GENERATION_COST_POINTS;

    // Jika tahap 2 penyambungan gagal, selesaikan dengan audio tahap 1 yang sudah tersimpan
    if (isFailed) {
      if (extendStage >= 2 && song.part1AudioUrl) {
        await updateSongRecord(songId, {
          status: "completed",
          audioUrl: song.part1AudioUrl,
        });
        return NextResponse.json({
          received: true,
          status: "completed",
          audioUrl: song.part1AudioUrl,
          note: "Stage 2 gagal, menggunakan audio tahap 1.",
        });
      }

      await updateSongRecord(songId, {
        status: "failed",
        errorMessage: body.error || "Generasi musik fal.ai gagal diproses.",
      });
      await refundPointsAtomic(targetUserId, refundAmount);
      return NextResponse.json({
        received: true,
        status: "failed",
        refunded: refundAmount,
      });
    }

    const temporaryAudioUrl = extractAudioUrl(body);
    if (!temporaryAudioUrl) {
      if (extendStage >= 2 && song.part1AudioUrl) {
        await updateSongRecord(songId, {
          status: "completed",
          audioUrl: song.part1AudioUrl,
        });
        return NextResponse.json({
          received: true,
          status: "completed",
          audioUrl: song.part1AudioUrl,
        });
      }

      await updateSongRecord(songId, {
        status: "failed",
        errorMessage: "URL audio tidak ditemukan pada payload webhook fal.ai.",
      });
      await refundPointsAtomic(targetUserId, refundAmount);
      return NextResponse.json(
        { error: "URL audio tidak ditemukan, poin dikembalikan." },
        { status: 400 }
      );
    }

    const downloaded = await downloadAudioBuffer(temporaryAudioUrl);
    const measuredDuration =
      extractAudioDuration(body) ||
      measureAudioBufferDurationSeconds(downloaded.buffer);

    // Penyambungan otomatis Tahap 2 saat target durasi Full Extended (5-6 menit)
    // namun hasil awal masih di bawah 5 menit (< 300 detik)
    const falApiKey = (process.env.FAL_KEY || process.env.FAL_AI || "")
      .trim()
      .replace(/^["']|["']$/g, "");

    if (
      extendStage === 1 &&
      song.targetDuration === "extended_5m" &&
      measuredDuration > 0 &&
      measuredDuration < 300 &&
      falApiKey &&
      !song.part1AudioUrl
    ) {
      try {
        const part1Url =
          (await uploadTemporaryPart1(
            targetUserId,
            songId,
            downloaded.buffer,
            downloaded.contentType
          )) || temporaryAudioUrl;

        await updateSongRecord(songId, {
          part1AudioUrl: part1Url,
          extendedStage: 2,
          duration: measuredDuration,
        });

        const appUrl = (
          process.env.NEXT_PUBLIC_APP_URL ||
          request.nextUrl.origin ||
          "http://localhost:3000"
        ).replace(/\/$/, "");
        const nextWebhookUrl = `${appUrl}/api/music/webhook?songId=${encodeURIComponent(
          songId
        )}&userId=${encodeURIComponent(targetUserId)}&extendStage=2`;

        const falClient = createFalClient({ credentials: falApiKey });
        const part2Lyrics = song.instrumental
          ? "[Instrumental]"
          : extractSecondHalfLyrics(song.lyrics);

        const stage2Input = {
          prompt: song.style.slice(0, 300),
          lyrics_prompt: part2Lyrics.slice(0, 3500),
        };

        try {
          await falClient.queue.submit("fal-ai/minimax-music/v2", {
            input: {
              ...stage2Input,
              reference_audio_url: part1Url,
            } as typeof stage2Input & Record<string, unknown>,
            webhookUrl: nextWebhookUrl,
          });
        } catch (refErr) {
          const refStatus = (refErr as { status?: number }).status;
          if (refStatus === 400 || refStatus === 422) {
            await falClient.queue.submit("fal-ai/minimax-music/v2", {
              input: stage2Input,
              webhookUrl: nextWebhookUrl,
            });
          } else {
            throw refErr;
          }
        }

        return NextResponse.json({
          received: true,
          status: "processing",
          extendingStage: 2,
          initialDuration: measuredDuration,
        });
      } catch (extendErr) {
        console.warn(
          "[Webhook] Gagal memicu penyambungan Tahap 2, menyelesaikan dengan Tahap 1:",
          extendErr instanceof Error ? extendErr.message : extendErr
        );
      }
    }

    // Pasca-pemrosesan: gabungkan Part 1 + Part 2 secara mulus dengan crossfade menjadi 1 file utuh
    let finalBuffer = downloaded.buffer;
    let finalDuration = measuredDuration;
    if (extendStage >= 2 && song.part1AudioUrl) {
      try {
        const part1 = await downloadAudioBuffer(song.part1AudioUrl);
        const stitched = await crossfadeAudioSegments(
          [part1.buffer, downloaded.buffer],
          2.5
        );
        finalBuffer = stitched.buffer;
        finalDuration = stitched.duration;
        await cleanupTemporaryPart1(targetUserId, songId);
      } catch (stitchErr) {
        console.warn(
          "[Webhook] Gagal menggabungkan Part 1 + Part 2:",
          stitchErr instanceof Error ? stitchErr.message : stitchErr
        );
      }
    }

    const permanentUrl = await uploadFinalSongAudio({
      userId: targetUserId,
      songId,
      buffer: finalBuffer,
      contentType: downloaded.contentType,
      fallbackUrl: temporaryAudioUrl,
    });

    await updateSongRecord(songId, {
      status: "completed",
      audioUrl: permanentUrl,
      duration: finalDuration || song.duration || 0,
    });

    return NextResponse.json({
      received: true,
      status: "completed",
      audioUrl: permanentUrl,
      duration: finalDuration,
    });
  } catch (error) {
    console.error("[API /api/music/webhook] Error:", error);
    return NextResponse.json(
      { error: "Gagal memproses webhook fal.ai." },
      { status: 500 }
    );
  }
}
