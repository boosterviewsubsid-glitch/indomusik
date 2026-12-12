import { NextResponse } from "next/server";
import { listSongs } from "@/lib/songs-repository";

export async function GET() {
  try {
    const songs = await listSongs();
    return NextResponse.json({ songs });
  } catch (error) {
    console.error("[API /api/music/list] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengambil daftar lagu.", songs: [] },
      { status: 500 }
    );
  }
}
