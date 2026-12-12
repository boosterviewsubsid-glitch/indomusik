import { GoogleGenAI, Modality } from "@google/genai";
import { measureAudioBufferDurationSeconds } from "@/lib/audio-utils";
import { crossfadeAudioSegments } from "@/lib/music-postprocessor";
import type { Song, TargetDuration, VocalGender } from "@/types/music";

export const TARGET_EXTENDED_MIN_SECONDS = 300;
export const MAX_EXTEND_STAGES = 5;

export function extractAiErrorMessage(
  err: unknown,
  prefixLabel: string
): string {
  if (!err || typeof err !== "object") {
    return `${prefixLabel}: ${String(err || "Kesalahan tidak diketahui")}`;
  }
  const apiErr = err as {
    status?: number;
    message?: string;
    body?: {
      detail?: unknown;
      message?: string;
      error?: string;
    };
  };

  const detail = apiErr.body?.detail;
  let detailStr = "";
  if (typeof detail === "string") {
    detailStr = detail;
  } else if (Array.isArray(detail)) {
    detailStr = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "msg" in item) {
          return String((item as { msg: unknown }).msg);
        }
        return JSON.stringify(item);
      })
      .join("; ");
  }

  const rawMsg =
    detailStr ||
    apiErr.body?.message ||
    apiErr.body?.error ||
    apiErr.message ||
    "Gagal memproses permintaan.";

  return apiErr.status
    ? `${prefixLabel} (${apiErr.status}): ${rawMsg}`
    : `${prefixLabel}: ${rawMsg}`;
}

export function buildContinuationLyricsForStage(
  fullLyrics: string,
  stageIndex: number,
  instrumental: boolean
): string {
  if (instrumental) {
    if (stageIndex === 1) {
      return "[Intro - Extended Instrumental]\n\n[Main Theme]\n\n[Instrumental Break & Solo]";
    }
    if (stageIndex === 2) {
      return "[Bridge]\n\n[Extended Musical Solo]\n\n[Climax Theme]";
    }
    return "[Extended Musical Solo]\n\n[Climax Theme]\n\n[Outro - Long Fade Out]";
  }

  const lines = fullLyrics.split("\n");
  const midpoint = Math.ceil(lines.length / 2);
  if (stageIndex === 1) {
    return lines.slice(0, midpoint).join("\n").trim() || fullLyrics;
  }
  if (stageIndex === 2) {
    return lines.slice(midpoint).join("\n").trim() || fullLyrics;
  }

  const sungLines = lines.filter((l) => l.trim() && !/^\[.*\]$/.test(l.trim()));
  const chorusTail = sungLines.slice(-6).join("\n");
  return `[Extended Musical Solo]\n\n[Double Chorus Finale]\n${chorusTail}\n\n[Outro - Long Fade Out]`;
}

export function buildLyriaPrompt(options: {
  title: string;
  soundDescription: string;
  dynamicsGuide: string;
  mixingGuide: string;
  vocalGender: VocalGender;
  instrumental: boolean;
  lyrics: string;
  parentSong: Song | null;
  stageNumber?: number;
}): string {
  const vocalInstruction = options.instrumental
    ? "Purely instrumental composition, NO vocals or singing."
    : options.vocalGender === "male"
    ? "Vocals: prominent male lead vocals, rich masculine voice."
    : options.vocalGender === "female"
    ? "Vocals: prominent female lead vocals, clear feminine voice."
    : options.vocalGender === "duet"
    ? "Vocals: melodic male and female vocal duet, harmonizing vocals."
    : "Vocals: natural expressive vocals matching the Indonesian song style.";

  const extendNote = options.parentSong
    ? `\nContinuation context: Seamlessly continue the song "${options.parentSong.title}", keeping the exact same tempo, key, instrumentation, and vocal timbre.`
    : "";

  const stageNote =
    options.stageNumber === 1
      ? "\nSection focus (Part 1): Build the extended instrumental intro, first verse, pre-chorus, chorus, and mid-song instrumental break."
      : options.stageNumber && options.stageNumber >= 2
      ? `\nSection focus (Continuation Part ${options.stageNumber}): Seamlessly continue from the previous section with matching tempo, key, vocal timbre, solo dynamics, and smooth transition toward the finale.`
      : "";

  return `Create a full studio-quality music track titled "${options.title}".
Sound & Instrumentation: ${options.soundDescription}
Arrangement Dynamics: ${options.dynamicsGuide}
Studio Mixing Balance: ${options.mixingGuide}
${vocalInstruction}${extendNote}${stageNote}

${
  options.instrumental
    ? `Instrumental Structure:\n${options.lyrics || "[Intro] -> [Main Theme] -> [Solo] -> [Outro]"}`
    : `Lyrics & Musical Structure:\n${options.lyrics}`
}`;
}

export async function callLyria3ProSingle(
  ai: GoogleGenAI,
  prompt: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  const response = await ai.models.generateContent({
    model: "lyria-3-pro-preview",
    contents: prompt,
    config: {
      responseModalities: [Modality.AUDIO, Modality.TEXT],
    },
  });

  const parts = response.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    if (
      part.inlineData?.data &&
      (!part.inlineData.mimeType || part.inlineData.mimeType.startsWith("audio/"))
    ) {
      return {
        buffer: Buffer.from(part.inlineData.data, "base64"),
        mimeType: part.inlineData.mimeType || "audio/mpeg",
      };
    }
  }

  throw new Error("Lyria 3 Pro tidak mengembalikan data audio pada respons.");
}

export async function generateWithLyria3Pro(options: {
  geminiApiKey: string;
  title: string;
  soundDescription: string;
  dynamicsGuide: string;
  mixingGuide: string;
  vocalGender: VocalGender;
  instrumental: boolean;
  lyrics: string;
  targetDuration: TargetDuration;
  parentSong: Song | null;
  initialBuffers?: Buffer[];
  startStage?: number;
}): Promise<{ buffer: Buffer; mimeType: string; measuredDuration: number }> {
  const ai = new GoogleGenAI({ apiKey: options.geminiApiKey });

  if (options.targetDuration !== "extended_5m") {
    const prompt = buildLyriaPrompt({
      title: options.title,
      soundDescription: options.soundDescription,
      dynamicsGuide: options.dynamicsGuide,
      mixingGuide: options.mixingGuide,
      vocalGender: options.vocalGender,
      instrumental: options.instrumental,
      lyrics: options.lyrics,
      parentSong: options.parentSong,
    });
    const single = await callLyria3ProSingle(ai, prompt);
    return {
      ...single,
      measuredDuration: measureAudioBufferDurationSeconds(single.buffer),
    };
  }

  const startTime = Date.now();
  const buffers: Buffer[] = [...(options.initialBuffers || [])];
  let stage = options.startStage ?? (buffers.length > 0 ? 2 : 1);
  let mimeType = "audio/mpeg";

  if (buffers.length === 0) {
    const stage1Lyrics = buildContinuationLyricsForStage(
      options.lyrics,
      1,
      options.instrumental
    );
    const part1 = await callLyria3ProSingle(
      ai,
      buildLyriaPrompt({
        title: options.title,
        soundDescription: options.soundDescription,
        dynamicsGuide: options.dynamicsGuide,
        mixingGuide: options.mixingGuide,
        vocalGender: options.vocalGender,
        instrumental: options.instrumental,
        lyrics: stage1Lyrics,
        parentSong: options.parentSong,
        stageNumber: 1,
      })
    );
    buffers.push(part1.buffer);
    mimeType = part1.mimeType;
    stage = 2;
  }

  let stitched = await crossfadeAudioSegments(buffers, 2.5);

  while (
    (buffers.length === (options.initialBuffers?.length || 0) ||
      stitched.duration < TARGET_EXTENDED_MIN_SECONDS) &&
    stage <= MAX_EXTEND_STAGES &&
    Date.now() - startTime < 235000
  ) {
    try {
      const stageLyrics = buildContinuationLyricsForStage(
        options.lyrics,
        stage,
        options.instrumental
      );
      const nextPart = await callLyria3ProSingle(
        ai,
        buildLyriaPrompt({
          title: `${options.title} (Bagian ${stage})`,
          soundDescription: options.soundDescription,
          dynamicsGuide: options.dynamicsGuide,
          mixingGuide: options.mixingGuide,
          vocalGender: options.vocalGender,
          instrumental: options.instrumental,
          lyrics: stageLyrics,
          parentSong: options.parentSong,
          stageNumber: stage,
        })
      );
      buffers.push(nextPart.buffer);
      mimeType = nextPart.mimeType;
      stitched = await crossfadeAudioSegments(buffers, 2.5);
      stage += 1;
    } catch (stageErr) {
      if (buffers.length === (options.initialBuffers?.length || 0)) {
        throw stageErr;
      }
      console.warn(
        `[Lyria 3 Pro] Auto-extend tahap ${stage} berhenti lebih awal:`,
        stageErr instanceof Error ? stageErr.message : stageErr
      );
      break;
    }
  }

  return {
    buffer: stitched.buffer,
    mimeType,
    measuredDuration: stitched.duration,
  };
}
