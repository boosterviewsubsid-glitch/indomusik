import { NextRequest, NextResponse } from "next/server";
import { getDownloadURL } from "firebase-admin/storage";
import { createFalClient } from "@fal-ai/client";
import { resolveRequestUser } from "@/lib/auth-server";
import { getAdminStorage } from "@/lib/firebase-admin";
import { sanitizeEnvKey } from "@/lib/music-preprocessor";

const MAX_BYTES = 10 * 1024 * 1024; // 10MB

function resolveAudioMimeType(fileName: string, rawType: string): string {
  if (rawType && rawType.startsWith("audio/")) {
    return rawType;
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".aac")) return "audio/aac";
  if (lower.endsWith(".flac")) return "audio/flac";
  if (lower.endsWith(".webm")) return "audio/webm";
  return "audio/mpeg";
}

export async function POST(request: NextRequest) {
  try {
    const user = await resolveRequestUser(request);
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "File audio referensi tidak ditemukan." },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Ukuran file audio maksimal 10MB." },
        { status: 400 }
      );
    }

    const safeName = (file.name || "reference.mp3").replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );
    const safeUserId = user.uid.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filePath = `references/${safeUserId}/${Date.now()}_${safeName}`;
    const contentType = resolveAudioMimeType(safeName, file.type);

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let lastError = "";

    // 1. Coba unggah ke Firebase Storage (jika sudah diaktifkan di Console)
    const storage = getAdminStorage();
    if (storage) {
      try {
        const bucket = storage.bucket();
        const storageFile = bucket.file(filePath);

        await storageFile.save(buffer, {
          metadata: {
            contentType,
            cacheControl: "public, max-age=86400",
          },
        });

        let url: string;
        try {
          await storageFile.makePublic();
          url = `https://storage.googleapis.com/${bucket.name}/${filePath}`;
        } catch {
          url = await getDownloadURL(storageFile);
        }

        return NextResponse.json({
          url,
          path: filePath,
          provider: "firebase-storage",
        });
      } catch (storageErr) {
        lastError =
          storageErr instanceof Error ? storageErr.message : String(storageErr);
        console.warn(
          "[API /api/music/upload-reference] Firebase Storage gagal, mencoba fal.storage:",
          lastError
        );
      }
    }

    // 2. Fallback otomatis ke fal.ai CDN Storage (berfungsi walau Firebase Storage belum diaktifkan)
    const falApiKey = sanitizeEnvKey(process.env.FAL_KEY || process.env.FAL_AI);
    if (falApiKey) {
      try {
        const falClient = createFalClient({ credentials: falApiKey });
        const uploadFile = new File([buffer], safeName, { type: contentType });
        const falUrl = await falClient.storage.upload(uploadFile);

        return NextResponse.json({
          url: falUrl,
          path: filePath,
          provider: "fal-storage",
        });
      } catch (falErr) {
        lastError =
          falErr instanceof Error ? falErr.message : String(falErr);
        console.warn(
          "[API /api/music/upload-reference] fal.storage.upload gagal:",
          lastError
        );
      }
    }

    // 3. Fallback lokal bila keduanya tidak tersedia (file <= 2MB)
    if (buffer.length <= 2 * 1024 * 1024) {
      return NextResponse.json({
        url: `data:${contentType};base64,${buffer.toString("base64")}`,
        path: filePath,
        provider: "inline-data",
      });
    }

    return NextResponse.json(
      {
        error: lastError
          ? `Gagal mengunggah audio referensi: ${lastError}`
          : "Penyimpanan audio referensi belum tersedia di server.",
      },
      { status: 503 }
    );
  } catch (error) {
    console.error("[API /api/music/upload-reference] Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? `Gagal mengunggah audio referensi: ${error.message}`
            : "Gagal mengunggah audio referensi.",
      },
      { status: 500 }
    );
  }
}
