import { NextRequest, NextResponse } from "next/server";
import { createFalClient } from "@fal-ai/client";
import { measureAudioBufferDurationSeconds } from "@/lib/audio-utils";
import {
  cleanupTemporarySegments,
  crossfadeAudioSegments,
  uploadFinalSongAudio,
  uploadTemporarySegment,
} from "@/lib/music-postprocessor";
import {
  getSongById,
  refundPointsAtomic,
  updateSongRecord,
} from "@/lib/songs-repository";
import { GENERATION_COST_POINTS } from "@/types/music";

const TARGET_EXTENDED_MIN_SECONDS = 300;
const MAX_EXTEND_STAGES = 5;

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

function buildNextStageLyrics(
  lyrics: string,
  nextStage: number,
  instrumental: boolean
): string {
  if (instrumental) {
    return "[Extended Musical Solo]\n\n[Climax Theme]\n\n[Outro - Long Fade Out]";
  }
  const lines = lyrics.split("\n");
  const midpoint = Math.ceil(lines.length / 2);
  if (nextStage === 2) {
    return (
      lines.slice(midpoint).join("\n").trim() ||
      "[Bridge]\n\n[Extended Musical Solo]\n\n[Double Chorus Finale]\n\n[Outro - Long Fade Out]"
    );
  }
  const sungLines = lines.filter((l) => l.trim() && !/^\[.*\]$/.test(l.trim()));
  const chorusTail = sungLines.slice(-6).join("\n");
  return `[Extended Musical Solo]\n\n[Double Chorus Finale]\n${chorusTail}\n\n[Outro - Long Fade Out]`;
}

async function finalizeSegmentsAsCompleted(options: {
  songId: string;
  userId: string;
  segmentUrls: string[];
  extraBuffer?: Buffer;
  contentType?: string;
  fallbackUrl?: string;
}): Promise<{ audioUrl: string; duration: number }> {
  const buffers: Buffer[] = [];
  for (const url of options.segmentUrls) {
    const dl = await downloadAudioBuffer(url);
    buffers.push(dl.buffer);
  }
  if (options.extraBuffer) {
    buffers.push(options.extraBuffer);
  }

  const stitched = await crossfadeAudioSegments(buffers, 2.5);
  const permanentUrl = await uploadFinalSongAudio({
    userId: options.userId,
    songId: options.songId,
    buffer: stitched.buffer,
    contentType: options.contentType || "audio/mpeg",
    fallbackUrl: options.fallbackUrl || options.segmentUrls[0],
  });

  await cleanupTemporarySegments(options.userId, options.songId, MAX_EXTEND_STAGES);
  await updateSongRecord(options.songId, {
    status: "completed",
    audioUrl: permanentUrl,
    duration: stitched.duration,
  });

  return { audioUrl: permanentUrl, duration: stitched.duration };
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
    const extendStage = Math.max(1, Number(searchParams.get("extendStage") || "1"));
    const previousSegmentUrls =
      song.segmentAudioUrls && song.segmentAudioUrls.length > 0
        ? song.segmentAudioUrls
        : song.part1AudioUrl
        ? [song.part1AudioUrl]
        : [];

    const rawStatus = (body.status || "").toUpperCase();
    const isOk = rawStatus === "OK" || rawStatus === "COMPLETED" || rawStatus === "";
    const isFailed =
      rawStatus === "ERROR" ||
      rawStatus === "FAILED" ||
      Boolean(body.error) ||
      !isOk;

    const refundAmount = song.costPoints || GENERATION_COST_POINTS;

    // Jika tahap lanjutan gagal, gabungkan semua segmen yang sudah berhasil dan selesaikan
    if (isFailed) {
      if (extendStage >= 2 && previousSegmentUrls.length > 0) {
        const finalized = await finalizeSegmentsAsCompleted({
          songId,
          userId: targetUserId,
          segmentUrls: previousSegmentUrls,
        });
        return NextResponse.json({
          received: true,
          status: "completed",
          ...finalized,
          note: `Stage ${extendStage} gagal, diselesaikan dengan ${previousSegmentUrls.length} segmen sebelumnya.`,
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
      if (extendStage >= 2 && previousSegmentUrls.length > 0) {
        const finalized = await finalizeSegmentsAsCompleted({
          songId,
          userId: targetUserId,
          segmentUrls: previousSegmentUrls,
        });
        return NextResponse.json({
          received: true,
          status: "completed",
          ...finalized,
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
    const segmentDuration =
      extractAudioDuration(body) ||
      measureAudioBufferDurationSeconds(downloaded.buffer);

    // Kumpulkan seluruh segmen sejauh ini untuk mengukur total durasi gabungan
    const priorBuffers: Buffer[] = [];
    for (const prevUrl of previousSegmentUrls) {
      const dl = await downloadAudioBuffer(prevUrl);
      priorBuffers.push(dl.buffer);
    }
    const allBuffers = [...priorBuffers, downloaded.buffer];
    const currentStitched = await crossfadeAudioSegments(allBuffers, 2.5);
    const totalDurationSoFar = currentStitched.duration || segmentDuration;

    // Loop auto-extend di latar belakang: jika target Full Extended dan total durasi masih < 300 detik
    const falApiKey = (process.env.FAL_KEY || process.env.FAL_AI || "")
      .trim()
      .replace(/^["']|["']$/g, "");

    if (
      song.targetDuration === "extended_5m" &&
      totalDurationSoFar > 0 &&
      totalDurationSoFar < TARGET_EXTENDED_MIN_SECONDS &&
      extendStage < MAX_EXTEND_STAGES &&
      falApiKey
    ) {
      try {
        const savedSegUrl =
          (await uploadTemporarySegment(
            targetUserId,
            songId,
            extendStage,
            downloaded.buffer,
            downloaded.contentType
          )) || temporaryAudioUrl;

        const updatedSegmentUrls = [...previousSegmentUrls, savedSegUrl];
        const nextStage = extendStage + 1;

        await updateSongRecord(songId, {
          segmentAudioUrls: updatedSegmentUrls,
          part1AudioUrl: updatedSegmentUrls[0],
          extendedStage: nextStage,
          duration: totalDurationSoFar,
        });

        const appUrl = (
          process.env.NEXT_PUBLIC_APP_URL ||
          request.nextUrl.origin ||
          "http://localhost:3000"
        ).replace(/\/$/, "");
        const nextWebhookUrl = `${appUrl}/api/music/webhook?songId=${encodeURIComponent(
          songId
        )}&userId=${encodeURIComponent(targetUserId)}&extendStage=${nextStage}`;

        const falClient = createFalClient({ credentials: falApiKey });
        const nextLyrics = buildNextStageLyrics(
          song.lyrics,
          nextStage,
          song.instrumental
        );

        const nextInput = {
          prompt: song.style.slice(0, 300),
          lyrics_prompt: nextLyrics.slice(0, 3500),
        };

        try {
          await falClient.queue.submit("fal-ai/minimax-music/v2", {
            input: {
              ...nextInput,
              reference_audio_url: savedSegUrl,
            } as typeof nextInput & Record<string, unknown>,
            webhookUrl: nextWebhookUrl,
          });
        } catch (refErr) {
          const refStatus = (refErr as { status?: number }).status;
          if (refStatus === 400 || refStatus === 422) {
            await falClient.queue.submit("fal-ai/minimax-music/v2", {
              input: nextInput,
              webhookUrl: nextWebhookUrl,
            });
          } else {
            throw refErr;
          }
        }

        return NextResponse.json({
          received: true,
          status: "processing",
          extendingStage: nextStage,
          totalDurationSoFar,
        });
      } catch (extendErr) {
        console.warn(
          `[Webhook] Gagal memicu auto-extend tahap ${extendStage + 1}, menyelesaikan dengan ${totalDurationSoFar}s:`,
          extendErr instanceof Error ? extendErr.message : extendErr
        );
      }
    }

    // Durasi >= 300 detik (atau batas tahap tercapai): unggah 1 file gabungan final & tandai completed
    const permanentUrl = await uploadFinalSongAudio({
      userId: targetUserId,
      songId,
      buffer: currentStitched.buffer,
      contentType: downloaded.contentType,
      fallbackUrl: temporaryAudioUrl,
    });

    await cleanupTemporarySegments(targetUserId, songId, MAX_EXTEND_STAGES);

    await updateSongRecord(songId, {
      status: "completed",
      audioUrl: permanentUrl,
      duration: totalDurationSoFar || song.duration || 0,
    });

    return NextResponse.json({
      received: true,
      status: "completed",
      audioUrl: permanentUrl,
      duration: totalDurationSoFar,
      segmentsMerged: allBuffers.length,
    });
  } catch (error) {
    console.error("[API /api/music/webhook] Error:", error);
    return NextResponse.json(
      { error: "Gagal memproses webhook fal.ai." },
      { status: 500 }
    );
  }
}
