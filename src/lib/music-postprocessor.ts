import { execFile } from "child_process";
import { existsSync } from "fs";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import ffmpegStatic from "ffmpeg-static";
import {
  concatMp3Buffers,
  measureAudioBufferDurationSeconds,
} from "@/lib/audio-utils";
import { getDownloadURL } from "firebase-admin/storage";
import { getAdminDb, getAdminStorage } from "@/lib/firebase-admin";

const execFileAsync = promisify(execFile);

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

function resolveFfmpegBinary(): string | null {
  if (typeof ffmpegStatic === "string" && existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  return null;
}

/**
 * Menggabungkan dua atau lebih segmen MP3 secara mulus dengan audio crossfade (ffmpeg acrossfade)
 * menjadi satu file MP3 utuh. Jika binary ffmpeg tidak tersedia, otomatis fallback ke concatMp3Buffers.
 */
export async function crossfadeAudioSegments(
  buffers: Buffer[],
  crossfadeSeconds = 2.5
): Promise<PostprocessedAudio> {
  const validBuffers = buffers.filter((b) => b && b.length > 0);
  if (validBuffers.length === 0) {
    throw new Error("Buffer audio hasil generasi AI kosong.");
  }
  if (validBuffers.length === 1) {
    return {
      buffer: validBuffers[0],
      duration: measureAudioBufferDurationSeconds(validBuffers[0]),
    };
  }

  const ffmpegBin = resolveFfmpegBinary();
  if (!ffmpegBin) {
    return postprocessAudioSegments(validBuffers);
  }

  const minSegDuration = Math.min(
    ...validBuffers.map((b) => measureAudioBufferDurationSeconds(b) || 10)
  );
  const safeFade = Number(
    Math.min(crossfadeSeconds, Math.max(0.4, minSegDuration / 4)).toFixed(2)
  );

  let tempDir: string | null = null;
  try {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "indo-musik-xfade-"));
    const inputArgs: string[] = [];

    for (let i = 0; i < validBuffers.length; i++) {
      const partPath = path.join(tempDir, `part_${i}.mp3`);
      await writeFile(partPath, validBuffers[i]);
      inputArgs.push("-i", partPath);
    }

    const filterParts: string[] = [];
    let currentLabel = "[0:a]";
    for (let i = 1; i < validBuffers.length; i++) {
      const outLabel = i === validBuffers.length - 1 ? "[outa]" : `[a${i}]`;
      filterParts.push(
        `${currentLabel}[${i}:a]acrossfade=d=${safeFade}:c1=tri:c2=tri${outLabel}`
      );
      currentLabel = outLabel;
    }

    const outputPath = path.join(tempDir, "stitched_output.mp3");
    await execFileAsync(
      ffmpegBin,
      [
        "-y",
        ...inputArgs,
        "-filter_complex",
        filterParts.join(";"),
        "-map",
        "[outa]",
        "-codec:a",
        "libmp3lame",
        "-b:a",
        "192k",
        outputPath,
      ],
      { timeout: 60000 }
    );

    const stitchedBuffer = await readFile(outputPath);
    if (stitchedBuffer.length === 0) {
      throw new Error("Output ffmpeg crossfade kosong.");
    }

    return {
      buffer: stitchedBuffer,
      duration: measureAudioBufferDurationSeconds(stitchedBuffer),
    };
  } catch (err) {
    console.warn(
      "[Postprocessor] Crossfade ffmpeg gagal, fallback ke concat MP3:",
      err instanceof Error ? err.message : err
    );
    return postprocessAudioSegments(validBuffers);
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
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
    try {
      await file.makePublic();
      return `https://storage.googleapis.com/${bucket.name}/${filePath}`;
    } catch {
      return await getDownloadURL(file);
    }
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

export async function uploadTemporarySegment(
  userId: string,
  songId: string,
  stageIndex: number,
  buffer: Buffer,
  contentType = "audio/mpeg"
): Promise<string | null> {
  const storage = getAdminStorage();
  if (!storage) return null;

  try {
    const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filePath = `songs/${safeUserId}/${songId}_part${stageIndex}.mp3`;
    const bucket = storage.bucket();
    const file = bucket.file(filePath);

    await file.save(buffer, {
      metadata: {
        contentType,
        cacheControl: "public, max-age=86400",
      },
    });
    try {
      await file.makePublic();
      return `https://storage.googleapis.com/${bucket.name}/${filePath}`;
    } catch {
      return await getDownloadURL(file);
    }
  } catch (err) {
    console.warn(
      `[Postprocessor] Gagal mengunggah part${stageIndex} sementara ke Storage, memakai URL CDN provider:`,
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

export async function cleanupTemporarySegments(
  userId: string,
  songId: string,
  maxStage = 5
): Promise<void> {
  const storage = getAdminStorage();
  if (!storage) return;
  const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const bucket = storage.bucket();

  await Promise.all(
    Array.from({ length: maxStage }, (_, idx) =>
      bucket
        .file(`songs/${safeUserId}/${songId}_part${idx + 1}.mp3`)
        .delete({ ignoreNotFound: true })
        .catch(() => {})
    )
  );
}
