import { NextRequest, NextResponse } from "next/server";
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

/**
 * Mengunduh file .mp3 dari server fal.ai dan mengunggahnya secara permanen ke
 * Firebase Storage di path `songs/{userId}/{songId}.mp3` dengan akses publik.
 */
async function persistAudioToFirebaseStorage(
  userId: string,
  songId: string,
  sourceUrl: string
): Promise<string> {
  const storage = getAdminStorage();
  if (!storage) {
    return sourceUrl;
  }

  try {
    const audioResponse = await fetch(sourceUrl);
    if (!audioResponse.ok) {
      throw new Error(`Gagal mengunduh audio (${audioResponse.status})`);
    }

    const arrayBuffer = await audioResponse.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const contentType =
      audioResponse.headers.get("content-type") || "audio/mpeg";

    const bucket = storage.bucket();
    const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filePath = `songs/${safeUserId}/${songId}.mp3`;
    const file = bucket.file(filePath);

    await file.save(buffer, {
      metadata: {
        contentType,
        cacheControl: "public, max-age=31536000",
      },
    });

    await file.makePublic();
    return `https://storage.googleapis.com/${bucket.name}/${filePath}`;
  } catch (error) {
    console.warn(
      "[Webhook] Gagal menyimpan ke Firebase Storage, menggunakan URL fal.ai:",
      error instanceof Error ? error.message : error
    );
    return sourceUrl;
  }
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
    const rawStatus = (body.status || "").toUpperCase();
    const isOk = rawStatus === "OK" || rawStatus === "COMPLETED" || rawStatus === "";
    const isFailed =
      rawStatus === "ERROR" ||
      rawStatus === "FAILED" ||
      Boolean(body.error) ||
      !isOk;

    const refundAmount = song.costPoints || GENERATION_COST_POINTS;

    if (isFailed) {
      await updateSongRecord(songId, {
        status: "failed",
        errorMessage:
          body.error || "Generasi musik fal.ai gagal diproses.",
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

    const permanentUrl = await persistAudioToFirebaseStorage(
      targetUserId,
      songId,
      temporaryAudioUrl
    );

    const webhookDuration = extractAudioDuration(body);

    await updateSongRecord(songId, {
      status: "completed",
      audioUrl: permanentUrl,
      duration: webhookDuration || song.duration || 0,
    });

    return NextResponse.json({
      received: true,
      status: "completed",
      audioUrl: permanentUrl,
    });
  } catch (error) {
    console.error("[API /api/music/webhook] Error:", error);
    return NextResponse.json(
      { error: "Gagal memproses webhook fal.ai." },
      { status: 500 }
    );
  }
}
