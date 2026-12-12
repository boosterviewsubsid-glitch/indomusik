import {
  concatMp3Buffers,
  measureAudioBufferDurationSeconds,
} from "@/lib/audio-utils";
import { getAdminDb, getAdminStorage } from "@/lib/firebase-admin";

export interface PostprocessedAudio {
  buffer: Buffer;
  duration: number;
}

/**
 * Modul pasca-pemrosesan audio otomatis:
 * Menggabungkan satu atau beberapa segmen audio hasil generasi AI,
 * membersihkan header ID3v2 duplikat, dan mengukur durasi akurat dalam detik.
 */
export function postprocessAudioSegments(
  buffers: Buffer[]
): PostprocessedAudio {
  const validBuffers = buffers.filter((b) => b && b.length > 0);
  if (validBuffers.length === 0) {
    throw new Error("Buffer audio hasil generasi AI kosong.");
  }

  const stitched = concatMp3Buffers(validBuffers);
  const duration = measureAudioBufferDurationSeconds(stitched);
  return { buffer: stitched, duration };
}

/**
 * Mengunggah audio final hasil pasca-pemrosesan ke Firebase Storage secara permanen
 * di path `songs/{userId}/{songId}.mp3` dan menjadikannya dapat diakses publik.
 */
export async function uploadFinalSongAudio(options: {
  userId: string;
  songId: string;
  buffer: Buffer;
  contentType?: string;
  fallbackUrl?: string;
}): Promise<string> {
  const storage = getAdminStorage();
  if (!storage) {
    if (options.fallbackUrl) return options.fallbackUrl;
    if (!getAdminDb()) {
      return `data:audio/mpeg;base64,${options.buffer.toString("base64")}`;
    }
    throw new Error(
      "Firebase Storage belum dikonfigurasi. Klik Get Started di Firebase Storage Console."
    );
  }

  const safeUserId = options.userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const filePath = `songs/${safeUserId}/${options.songId}.mp3`;

  try {
    const bucket = storage.bucket();
    const file = bucket.file(filePath);
    await file.save(options.buffer, {
      metadata: {
        contentType: options.contentType || "audio/mpeg",
        cacheControl: "public, max-age=31536000",
      },
    });
    await file.makePublic();
    return `https://storage.googleapis.com/${bucket.name}/${filePath}`;
  } catch (err) {
    if (options.fallbackUrl) {
      console.warn(
        "[Postprocessor] Gagal mengunggah ke Firebase Storage, menggunakan fallback URL:",
        err instanceof Error ? err.message : err
      );
      return options.fallbackUrl;
    }
    throw err;
  }
}

export async function uploadTemporaryPart1(
  userId: string,
  songId: string,
  buffer: Buffer,
  contentType = "audio/mpeg"
): Promise<string | null> {
  const storage = getAdminStorage();
  if (!storage) return null;

  const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const filePath = `songs/${safeUserId}/${songId}_part1.mp3`;
  const bucket = storage.bucket();
  const file = bucket.file(filePath);

  await file.save(buffer, {
    metadata: {
      contentType,
      cacheControl: "public, max-age=86400",
    },
  });
  await file.makePublic();
  return `https://storage.googleapis.com/${bucket.name}/${filePath}`;
}

export async function cleanupTemporaryPart1(
  userId: string,
  songId: string
): Promise<void> {
  const storage = getAdminStorage();
  if (!storage) return;
  try {
    const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
    await storage
      .bucket()
      .file(`songs/${safeUserId}/${songId}_part1.mp3`)
      .delete({ ignoreNotFound: true });
  } catch {
    // Abaikan jika file sementara sudah tidak ada
  }
}
