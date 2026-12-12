import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { fal } from "@fal-ai/client";
import { resolveRequestUser } from "@/lib/auth-server";
import { generateLyricsAndMetadata } from "@/lib/lyrics-generator";
import { pickCoverPalette } from "@/lib/demo-store";
import {
  buildDemoAudioUrl,
  createSongRecord,
  deductPointsAtomic,
  refundPointsAtomic,
  updateSongRecord,
} from "@/lib/songs-repository";
import { GENERATION_COST_POINTS, type Song } from "@/types/music";

interface GenerateMusicBody {
  mode?: "simple" | "custom";
  prompt?: string;
  title?: string;
  lyrics?: string;
  style?: string;
  instrumental?: boolean;
}

export async function POST(request: NextRequest) {
  let userUid = "guest-demo";
  let pointsDeducted = false;

  try {
    const user = await resolveRequestUser(request);
    userUid = user.uid;

    const body = (await request.json()) as GenerateMusicBody;
    const mode = body.mode === "custom" ? "custom" : "simple";
    const instrumental = Boolean(body.instrumental);

    if (mode === "simple" && !body.prompt?.trim()) {
      return NextResponse.json(
        { error: "Masukkan deskripsi ide lagu terlebih dahulu." },
        { status: 400 }
      );
    }

    if (mode === "custom" && !instrumental && !body.lyrics?.trim()) {
      return NextResponse.json(
        { error: "Masukkan lirik lagu atau aktifkan mode Instrumental." },
        { status: 400 }
      );
    }

    // Potong 10 poin secara transaksi atomik sebelum memproses
    let remainingPoints: number;
    try {
      remainingPoints = await deductPointsAtomic(
        user.uid,
        GENERATION_COST_POINTS
      );
      pointsDeducted = true;
    } catch (err) {
      if (err instanceof Error && err.message === "INSUFFICIENT_POINTS") {
        return NextResponse.json(
          {
            error: `Saldo poin tidak mencukupi. Dibutuhkan ${GENERATION_COST_POINTS} poin untuk membuat lagu.`,
          },
          { status: 402 }
        );
      }
      throw err;
    }

    let finalTitle = body.title?.trim() || "";
    let finalStyle =
      body.style?.trim() ||
      "Modern Indonesian Pop, acoustic guitar, warm synth, expressive vocal, 105 BPM";
    let finalLyrics = instrumental ? "" : body.lyrics?.trim() || "";

    // Jika Simple Mode dipilih, otomatis generate lirik & stylePrompt terlebih dahulu
    if (mode === "simple") {
      const generated = await generateLyricsAndMetadata({
        prompt: body.prompt?.trim() || "",
        style: body.style?.trim(),
        instrumental,
      });
      finalTitle = finalTitle || generated.title;
      finalStyle = body.style?.trim() || generated.stylePrompt;
      finalLyrics = instrumental ? "" : generated.lyrics;
    } else if (!finalTitle) {
      finalTitle = instrumental ? "Karya Instrumental Baru" : "Lagu Kustom Baru";
    }

    const songId = `song-${randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const palette = pickCoverPalette(songId + finalTitle);

    const newSong: Song = {
      id: songId,
      userId: user.uid,
      userName: user.displayName,
      title: finalTitle,
      prompt: body.prompt?.trim() || "",
      lyrics: finalLyrics,
      style: finalStyle,
      instrumental,
      status: "processing",
      audioUrl: null,
      coverGradient: palette.gradient,
      coverAccent: palette.accent,
      duration: 18,
      favoritedBy: [],
      createdAt: now,
      updatedAt: now,
    };

    await createSongRecord(newSong);

    const falApiKey = (process.env.FAL_AI || process.env.MUSIC_API_KEY)?.trim();
    const appUrl = (
      process.env.NEXT_PUBLIC_APP_URL ||
      request.nextUrl.origin ||
      "http://localhost:3000"
    ).replace(/\/$/, "");
    const webhookUrl = `${appUrl}/api/music/webhook?songId=${encodeURIComponent(
      songId
    )}&userId=${encodeURIComponent(user.uid)}`;

    if (falApiKey) {
      // Konfigurasi @fal-ai/client dan kirim job ke fal-ai/minimax-music/v2
      try {
        fal.config({ credentials: falApiKey });

        const falPrompt = finalStyle.slice(0, 300);
        const falLyricsPrompt = instrumental
          ? "[Instrumental]"
          : (finalLyrics || finalTitle).slice(0, 3000);

        const queueResult = await fal.queue.submit("fal-ai/minimax-music/v2", {
          input: {
            prompt: falPrompt,
            lyrics_prompt: falLyricsPrompt,
          },
          webhookUrl,
        });

        if (queueResult.request_id) {
          await updateSongRecord(songId, { externalId: queueResult.request_id });
          newSong.externalId = queueResult.request_id;
        }
      } catch (providerErr) {
        console.error("[API /api/music/generate] fal.ai gagal:", providerErr);
        await updateSongRecord(songId, {
          status: "failed",
          errorMessage:
            "Gagal menghubungi antrean fal.ai MiniMax Music. Poin telah dikembalikan.",
        });
        const refundedPoints = await refundPointsAtomic(
          user.uid,
          GENERATION_COST_POINTS
        );
        return NextResponse.json(
          {
            error:
              "Gagal memproses generasi musik di fal.ai. Poin Anda telah dikembalikan.",
            points: refundedPoints,
          },
          { status: 502 }
        );
      }
    } else {
      // Mode Simulasi Otomatis (8 detik) ketika FAL_AI belum diisi
      const demoUrl = buildDemoAudioUrl(finalStyle, songId);
      setTimeout(() => {
        updateSongRecord(songId, {
          status: "completed",
          audioUrl: demoUrl,
          duration: 18,
        }).catch((err) =>
          console.error("[Simulation] Gagal memperbarui status lagu:", err)
        );
      }, 8000);
    }

    return NextResponse.json({
      song: newSong,
      points: remainingPoints,
      simulated: !falApiKey,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED_TOKEN") {
      return NextResponse.json(
        { error: "Sesi login tidak valid. Silakan masuk kembali." },
        { status: 401 }
      );
    }
    if (pointsDeducted) {
      await refundPointsAtomic(userUid, GENERATION_COST_POINTS).catch(() => {});
    }
    console.error("[API /api/music/generate] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat membuat lagu." },
      { status: 500 }
    );
  }
}
