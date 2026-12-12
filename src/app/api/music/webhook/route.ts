import { NextRequest, NextResponse } from "next/server";
import { createFalClient } from "@fal-ai/client";
import {
  concatMp3Buffers,
  measureAudioBufferDurationSeconds,
} from "@/lib/audio-utils";
import { getAdminStorage } from "@/lib/firebase-admin";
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

async function uploadBufferToFirebaseStorage(
  filePath: string,
  buffer: Buffer,
  contentType = "audio/mpeg"
): Promise<string | null> {
  const storage = getAdminStorage();
  if (!storage) return null;

  const bucket = storage.bucket();
  const file = bucket.file(filePath);
  await file.save(buffer, {
    metadata: {
      contentType,
      cacheControl: "public, max-age=31536000",
    },
  });
  await file.makePublic();
  return `https://storage.googleapis.com/${bucket.name}/${filePath}`;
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
    const safeUserId = targetUserId.replace(/[^a-zA-Z0-9_-]/g, "_");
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
          (await uploadBufferToFirebaseStorage(
            `songs/${safeUserId}/${songId}_part1.mp3`,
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

        await falClient.queue.submit("fal-ai/minimax-music/v2", {
          input: {
            prompt: song.style.slice(0, 300),
            lyrics_prompt: part2Lyrics.slice(0, 3500),
          },
          webhookUrl: nextWebhookUrl,
        });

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

    // Jika ini hasil Tahap 2, gabungkan buffer Part 1 + Part 2 menjadi 1 file MP3 utuh
    let finalBuffer = downloaded.buffer;
    let finalDuration = measuredDuration;
    if (extendStage >= 2 && song.part1AudioUrl) {
      try {
        const part1 = await downloadAudioBuffer(song.part1AudioUrl);
        finalBuffer = concatMp3Buffers([part1.buffer, downloaded.buffer]);
        finalDuration = measureAudioBufferDurationSeconds(finalBuffer);
      } catch (stitchErr) {
        console.warn(
          "[Webhook] Gagal menggabungkan Part 1 + Part 2:",
          stitchErr instanceof Error ? stitchErr.message : stitchErr
        );
      }
    }

    let permanentUrl = temporaryAudioUrl;
    try {
      const uploaded = await uploadBufferToFirebaseStorage(
        `songs/${safeUserId}/${songId}.mp3`,
        finalBuffer,
        downloaded.contentType
      );
      if (uploaded) permanentUrl = uploaded;
    } catch (storageErr) {
      console.warn(
        "[Webhook] Gagal mengunggah ke Firebase Storage, menggunakan URL fal.ai:",
        storageErr instanceof Error ? storageErr.message : storageErr
      );
    }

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
