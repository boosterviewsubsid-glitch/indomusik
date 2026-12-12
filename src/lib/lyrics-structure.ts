import type { TargetDuration, VocalGender } from "@/types/music";

/**
 * Memastikan lirik selalu memiliki struktur lengkap:
 * - Setiap bagian diawali metatag [Section - Deskripsi] pada baris sendiri.
 * - Selalu dimulai dengan [Intro ...] (kecuali extend) dan diakhiri [Outro ...].
 * - Lirik polos tanpa tag otomatis dibagi per bait menjadi Verse/Chorus/Bridge.
 */

const AUTO_SECTION_SEQUENCE = [
  "Verse 1 - Warm Vocals",
  "Chorus - Powerful, Full Band",
  "Verse 2 - Dynamic Groove",
  "Chorus - Powerful, Full Band",
  "Bridge - Emotional Shift",
  "Chorus - Climactic Full Band",
];

const TAG_LINE = /^\[[^\]]+\]$/;

export function ensureSongStructure(
  raw: string,
  options: { requireIntro?: boolean } = {}
): string {
  const requireIntro = options.requireIntro !== false;
  const cleaned = raw.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return "";

  const lines = cleaned.split("\n");
  const hasTags = lines.some((line) => TAG_LINE.test(line.trim()));

  let body = cleaned;

  if (!hasTags) {
    const stanzas = cleaned
      .split(/\n\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    body = stanzas
      .map((stanza, idx) => {
        const tag =
          AUTO_SECTION_SEQUENCE[idx] ??
          (idx % 2 === 0 ? "Verse - Dynamic Groove" : "Chorus - Full Band");
        return `[${tag}]\n${stanza}`;
      })
      .join("\n\n");
  }

  const tagLines = body
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => TAG_LINE.test(l));

  const firstTag = tagLines[0]?.toLowerCase() ?? "";
  const lastTag = tagLines[tagLines.length - 1]?.toLowerCase() ?? "";

  if (requireIntro && !firstTag.includes("intro")) {
    body = `[Intro - Extended Instrumental]\n\n${body}`;
  }
  if (!lastTag.includes("outro")) {
    body = `${body}\n\n[Outro - Long Fade Out]`;
  }

  return body;
}

/**
 * Jika pengguna mengetik lirik singkat (< 15 baris) namun memilih durasi panjang
 * (Standar ~3 menit atau Full Extended ~5 menit), otomatis tambahkan pengulangan
 * [Chorus] dan [Instrumental Solo] agar durasi audio tidak berhenti di 1 menit.
 */
export function expandLyricsForDuration(
  lyrics: string,
  targetDuration: TargetDuration
): string {
  if (targetDuration === "short") return lyrics;

  const lines = lyrics.replace(/\r\n/g, "\n").split("\n");
  const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length >= 15) {
    return lyrics;
  }

  // Ekstrak blok [Chorus] atau bait vokal terakhir untuk diulang
  let chorusLines: string[] = [];
  let inChorus = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (TAG_LINE.test(trimmed)) {
      if (trimmed.toLowerCase().includes("chorus")) {
        inChorus = true;
        continue;
      }
      if (inChorus) break;
    } else if (inChorus && trimmed) {
      chorusLines.push(trimmed);
    }
  }

  if (chorusLines.length === 0) {
    const sungLines = nonEmptyLines.filter((l) => !TAG_LINE.test(l.trim()));
    chorusLines = sungLines.slice(-4);
  }

  const chorusBlock = chorusLines.join("\n");
  if (!chorusBlock) return lyrics;

  // Pisahkan [Outro...] jika ada di bagian akhir agar pengulangan disisipkan sebelum Outro
  const outroIdx = lines.findLastIndex((l) =>
    TAG_LINE.test(l.trim()) && l.trim().toLowerCase().includes("outro")
  );
  const corePart = (outroIdx !== -1 ? lines.slice(0, outroIdx) : lines)
    .join("\n")
    .trim();
  const outroPart =
    outroIdx !== -1
      ? lines.slice(outroIdx).join("\n").trim()
      : "[Outro - Long Fade Out]";

  const expansionBlocks = [
    "[Instrumental Solo]",
    `[Chorus]\n${chorusBlock}`,
  ];

  if (targetDuration === "extended_5m") {
    expansionBlocks.push(
      "[Extended Musical Solo]",
      `[Double Chorus Finale]\n${chorusBlock}\n${chorusBlock}`
    );
  }

  return `${corePart}\n\n${expansionBlocks.join("\n\n")}\n\n${outroPart}`.trim();
}

const VOCAL_PROMPT_PREFIX: Record<VocalGender, string> = {
  auto: "",
  male: "prominent male lead vocals, rich masculine voice",
  female: "prominent female lead vocals, clear feminine voice",
  duet: "melodic male and female vocal duet, harmonizing vocals",
};

/**
 * Menyisipkan tag [Male Vocal] atau [Female Vocal] ke dalam lirik bila dipilih.
 */
export function applyVocalTagToLyrics(
  lyrics: string,
  vocalGender: VocalGender
): string {
  const trimmed = lyrics.trim();
  if (!trimmed) return "";

  if (vocalGender === "male" && !/\[male vocal\]/i.test(trimmed)) {
    return `[Male Vocal]\n${trimmed}`;
  }
  if (vocalGender === "female" && !/\[female vocal\]/i.test(trimmed)) {
    return `[Female Vocal]\n${trimmed}`;
  }
  return trimmed;
}

/**
 * Menyusun prompt style MiniMax (maks 300 karakter) dengan pengaturan lanjutan:
 * karakter vokal (di awal prompt), styles, exclude styles, weirdness, dan style influence.
 */
export function composeStylePrompt(options: {
  style: string;
  vocalGender?: VocalGender;
  excludeStyles?: string;
  weirdness?: number;
  styleInfluence?: number;
  maxLength?: number;
}): string {
  const maxLen = options.maxLength ?? 350;
  const base = options.style.trim() || "Modern Indonesian Pop";
  const enrichedBase =
    base.length < 30
      ? `${base}, high quality studio music production, rich instruments, catchy rhythm, clear vocals`
      : base;

  const vocalPrefix = VOCAL_PROMPT_PREFIX[options.vocalGender || "auto"];

  const extras: string[] = [];
  const weird = options.weirdness ?? 50;
  const influence = options.styleInfluence ?? 50;

  if (weird >= 70) extras.push("experimental, unconventional arrangement");
  else if (weird <= 30) extras.push("conventional, radio-friendly arrangement");

  if (influence >= 70) extras.push("strictly faithful to the genre");
  else if (influence <= 30) extras.push("loose creative genre blend");

  const exclude = (options.excludeStyles || "").trim();
  if (exclude) extras.push(`avoid: ${exclude}`);

  const prefix = vocalPrefix ? `${vocalPrefix}, ` : "";
  const suffix = extras.length ? `, ${extras.join(", ")}` : "";
  const room = Math.max(40, maxLen - prefix.length - suffix.length);
  return `${prefix}${enrichedBase.slice(0, room)}${suffix}`.slice(0, maxLen);
}
