import { NextRequest, NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth-server";
import { deleteSongRecord } from "@/lib/songs-repository";

export async function DELETE(request: NextRequest) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as { songId?: string };

    if (!body.songId) {
      return NextResponse.json(
        { error: "songId wajib diisi." },
        { status: 400 }
      );
    }

    await deleteSongRecord(body.songId, user.uid);
    return NextResponse.json({ deleted: true, songId: body.songId });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json(
          { error: "Lagu tidak ditemukan." },
          { status: 404 }
        );
      }
      if (error.message === "FORBIDDEN") {
        return NextResponse.json(
          { error: "Anda tidak memiliki izin untuk menghapus lagu ini." },
          { status: 403 }
        );
      }
    }
    console.error("[API /api/music/delete] Error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus lagu." },
      { status: 500 }
    );
  }
}
