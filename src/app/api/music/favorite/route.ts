import { NextRequest, NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth-server";
import { toggleFavoriteSong } from "@/lib/songs-repository";

export async function POST(request: NextRequest) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as { songId?: string };

    if (!body.songId) {
      return NextResponse.json(
        { error: "songId wajib diisi." },
        { status: 400 }
      );
    }

    const isFavorite = await toggleFavoriteSong(body.songId, user.uid);
    return NextResponse.json({ songId: body.songId, isFavorite });
  } catch (error) {
    console.error("[API /api/music/favorite] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui status favorit." },
      { status: 500 }
    );
  }
}
