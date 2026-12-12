/**
 * Utilitas ringan tanpa dependensi eksternal untuk:
 * 1. Mengukur durasi asli buffer audio MP3 / WAV dalam detik.
 * 2. Menggabungkan beberapa buffer MP3 secara bersih (menghapus header ID3v2 duplikat).
 */

const MPEG1_L3_BITRATES = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const MPEG2_L3_BITRATES = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];

const SAMPLE_RATES_V1 = [44100, 48000, 32000, 0];
const SAMPLE_RATES_V2 = [22050, 24000, 16000, 0];
const SAMPLE_RATES_V25 = [11025, 12000, 8000, 0];

function getId3v2Size(buf: Buffer): number {
  if (
    buf.length >= 10 &&
    buf[0] === 0x49 &&
    buf[1] === 0x44 &&
    buf[2] === 0x33
  ) {
    const size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    return Math.min(buf.length, 10 + size);
  }
  return 0;
}

/**
 * Mengukur durasi buffer MP3 atau WAV dalam detik (dibulatkan).
 */
export function measureAudioBufferDurationSeconds(buf: Buffer): number {
  if (!buf || buf.length < 16) return 0;

  // Cek format RIFF/WAV
  if (
    buf.length >= 44 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WAVE"
  ) {
    const byteRate = buf.readUInt32LE(28);
    const dataSize = buf.readUInt32LE(40);
    if (byteRate > 0 && dataSize > 0) {
      return Math.round(dataSize / byteRate);
    }
  }

  // Parse frame MP3
  let offset = getId3v2Size(buf);
  let totalSeconds = 0;
  let validFrames = 0;

  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) {
      offset++;
      continue;
    }

    const header = buf.readUInt32BE(offset);
    const versionBits = (header >> 19) & 0x03; // 3=MPEG1, 2=MPEG2, 0=MPEG2.5
    const layerBits = (header >> 17) & 0x03; // 1=Layer III
    const bitrateIdx = (header >> 12) & 0x0f;
    const sampleRateIdx = (header >> 10) & 0x03;
    const paddingBit = (header >> 9) & 0x01;

    if (
      versionBits === 1 ||
      layerBits !== 1 ||
      bitrateIdx === 0 ||
      bitrateIdx === 15 ||
      sampleRateIdx === 3
    ) {
      offset++;
      continue;
    }

    const isMpeg1 = versionBits === 3;
    const bitrateKbps = isMpeg1
      ? MPEG1_L3_BITRATES[bitrateIdx]
      : MPEG2_L3_BITRATES[bitrateIdx];
    const sampleRate = isMpeg1
      ? SAMPLE_RATES_V1[sampleRateIdx]
      : versionBits === 2
      ? SAMPLE_RATES_V2[sampleRateIdx]
      : SAMPLE_RATES_V25[sampleRateIdx];

    if (!bitrateKbps || !sampleRate) {
      offset++;
      continue;
    }

    const samplesPerFrame = isMpeg1 ? 1152 : 576;
    const frameSize = Math.floor(
      ((samplesPerFrame / 8) * (bitrateKbps * 1000)) / sampleRate + paddingBit
    );

    if (frameSize < 4 || offset + frameSize > buf.length) {
      break;
    }

    totalSeconds += samplesPerFrame / sampleRate;
    validFrames++;
    offset += frameSize;
  }

  if (validFrames > 0) {
    return Math.round(totalSeconds);
  }

  // Fallback estimasi kasar @ 128kbps jika frame sync tidak terbaca
  return Math.round((buf.length * 8) / 128000);
}

/**
 * Menggabungkan beberapa buffer MP3 menjadi satu stream berkelanjutan,
 * menghapus tag ID3v2 di awal segmen kedua dst agar durasi terbaca utuh.
 */
export function concatMp3Buffers(buffers: Buffer[]): Buffer {
  if (buffers.length === 0) return Buffer.alloc(0);
  if (buffers.length === 1) return buffers[0];

  const cleanedParts = buffers.map((part, idx) => {
    if (idx === 0) return part;
    const id3Offset = getId3v2Size(part);
    return id3Offset > 0 && id3Offset < part.length
      ? part.subarray(id3Offset)
      : part;
  });

  return Buffer.concat(cleanedParts);
}
