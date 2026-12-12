import { NextRequest, NextResponse } from "next/server";
import { generateLyricsAndMetadata } from "@/lib/lyrics-generator";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      prompt?: string;
      style?: string;
      instrumental?: boolean;
    };

    const prompt = body.prompt?.trim() || "";
    if (!prompt && !body.style?.trim()) {
      return NextResponse.json(
        { error: "Mohon isi ide lagu atau gaya musik terlebih dahulu." },
        { status: 400 }
      );
    }

    const result = await generateLyricsAndMetadata({
      prompt: prompt || `Lagu bergaya ${body.style}`,
      style: body.style,
      instrumental: Boolean(body.instrumental),
    });

    return NextResponse.json({
      title: result.title,
      stylePrompt: result.stylePrompt,
      style_of_music: result.stylePrompt,
      lyrics: result.lyrics,
      source: result.source,
    });
  } catch (error) {
    console.error("[API /api/lyrics] Error:", error);
    return NextResponse.json(
      { error: "Gagal membuat lirik lagu." },
      { status: 500 }
    );
  }
}
