import { NextRequest, NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth-server";
import { getAdminStorage } from "@/lib/firebase-admin";

const MAX_BYTES = 10 * 1024 * 1024; // 10MB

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

    const storage = getAdminStorage();
    if (!storage) {
      return NextResponse.json(
        {
          error:
            "Firebase Storage belum dikonfigurasi pada server. Isi variabel Firebase untuk mengunggah referensi audio.",
        },
        { status: 503 }
      );
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const safeUserId = user.uid.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filePath = `references/${safeUserId}/${Date.now()}_${safeName}`;

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const bucket = storage.bucket();
    const storageFile = bucket.file(filePath);

    await storageFile.save(buffer, {
      metadata: {
        contentType: file.type || "audio/mpeg",
        cacheControl: "public, max-age=86400",
      },
    });
    await storageFile.makePublic();

    return NextResponse.json({
      url: `https://storage.googleapis.com/${bucket.name}/${filePath}`,
      path: filePath,
    });
  } catch (error) {
    console.error("[API /api/music/upload-reference] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengunggah audio referensi." },
      { status: 500 }
    );
  }
}
