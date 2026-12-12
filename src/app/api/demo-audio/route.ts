import { NextRequest, NextResponse } from "next/server";

const SAMPLE_RATE = 22050;
const DURATION_SECONDS = 18;

const STYLE_CHORDS: Record<string, { chords: number[][]; bpm: number; wave: "sine" | "triangle" | "warm" }> = {
  pop: {
    chords: [
      [261.63, 329.63, 392.0], // C
      [196.0, 246.94, 293.66], // G
      [220.0, 261.63, 329.63], // Am
      [174.61, 220.0, 261.63], // F
    ],
    bpm: 110,
    wave: "warm",
  },
  koplo: {
    chords: [
      [220.0, 261.63, 329.63], // Am
      [174.61, 220.0, 261.63], // F
      [196.0, 246.94, 293.66], // G
      [220.0, 261.63, 329.63], // Am
    ],
    bpm: 136,
    wave: "triangle",
  },
  lofi: {
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 349.23], // G7
    ],
    bpm: 78,
    wave: "sine",
  },
  rock: {
    chords: [
      [164.81, 246.94, 329.63], // E5
      [196.0, 293.66, 392.0], // G5
      [220.0, 329.63, 440.0], // A5
      [146.83, 220.0, 293.66], // D5
    ],
    bpm: 128,
    wave: "triangle",
  },
  jazz: {
    chords: [
      [293.66, 349.23, 440.0, 523.25], // Dm7
      [196.0, 246.94, 293.66, 349.23], // G7
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0], // Am7
    ],
    bpm: 92,
    wave: "sine",
  },
  edm: {
    chords: [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [261.63, 329.63, 392.0],
      [196.0, 246.94, 293.66],
    ],
    bpm: 128,
    wave: "triangle",
  },
  ballad: {
    chords: [
      [261.63, 329.63, 392.0],
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [196.0, 246.94, 293.66],
    ],
    bpm: 72,
    wave: "sine",
  },
};

function detectStyleKey(rawStyle: string): string {
  const s = rawStyle.toLowerCase();
  if (s.includes("koplo") || s.includes("dangdut")) return "koplo";
  if (s.includes("lofi") || s.includes("lo-fi") || s.includes("chill")) return "lofi";
  if (s.includes("rock")) return "rock";
  if (s.includes("jazz")) return "jazz";
  if (s.includes("edm") || s.includes("electronic")) return "edm";
  if (s.includes("ballad") || s.includes("sedih")) return "ballad";
  return "pop";
}

function synthesizeDemoWav(styleKey: string, seedOffset: number): Buffer {
  const preset = STYLE_CHORDS[styleKey] || STYLE_CHORDS.pop;
  const numSamples = SAMPLE_RATE * DURATION_SECONDS;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  // WAV Header
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM
  buffer.writeUInt16LE(1, 20); // Linear PCM
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  const beatDuration = 60 / preset.bpm;
  const chordDuration = beatDuration * 4;
  const pitchShift = 1 + ((seedOffset % 5) - 2) * 0.03;

  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    const chordIdx = Math.floor(t / chordDuration) % preset.chords.length;
    const chord = preset.chords[chordIdx];

    const beatPos = (t % beatDuration) / beatDuration;
    const kickEnv = Math.exp(-beatPos * 9);
    const padEnv = 0.7 + 0.3 * Math.sin(2 * Math.PI * (t / chordDuration));

    let sample = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = chord[n] * pitchShift;
      const phase = 2 * Math.PI * freq * t;
      if (preset.wave === "sine") {
        sample += Math.sin(phase) * 0.22;
      } else if (preset.wave === "triangle") {
        sample += (2 / Math.PI) * Math.asin(Math.sin(phase)) * 0.2;
      } else {
        sample += (Math.sin(phase) * 0.7 + Math.sin(phase * 2) * 0.2) * 0.22;
      }
    }

    // Soft rhythmic pulse
    const kickFreq = 55 + 65 * Math.exp(-beatPos * 25);
    const kick = Math.sin(2 * Math.PI * kickFreq * (t % beatDuration)) * kickEnv * 0.22;

    // Gentle fade in/out
    const fadeIn = Math.min(1, t / 0.5);
    const fadeOut = Math.min(1, (DURATION_SECONDS - t) / 1.2);
    const mixed = (sample * padEnv + kick) * fadeIn * fadeOut;

    const clamped = Math.max(-0.95, Math.min(0.95, mixed));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  return buffer;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const styleParam = searchParams.get("style") || "pop";
  const seedParam = Number(searchParams.get("seed") || "1") || 1;
  const download = searchParams.get("download") === "1";
  const title = (searchParams.get("title") || "indo-musik-track")
    .replace(/[^a-zA-Z0-9-_ ]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase();

  const styleKey = detectStyleKey(styleParam);
  const wavBuffer = synthesizeDemoWav(styleKey, seedParam);

  const headers: Record<string, string> = {
    "Content-Type": "audio/wav",
    "Content-Length": String(wavBuffer.length),
    "Cache-Control": "public, max-age=3600",
  };

  if (download) {
    headers["Content-Disposition"] = `attachment; filename="${title || "indo-musik"}.wav"`;
  }

  return new NextResponse(new Uint8Array(wavBuffer), {
    status: 200,
    headers,
  });
}
