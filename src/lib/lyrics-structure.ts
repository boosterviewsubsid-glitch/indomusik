/**
 * Memastikan lirik selalu memiliki struktur lengkap ala Suno:
 * - Setiap bagian diawali metatag [Section - Deskripsi] pada baris sendiri.
 * - Selalu dimulai dengan [Intro ...] dan diakhiri [Outro ...].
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

export function ensureSunoStructure(raw: string): string {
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

  if (!firstTag.includes("intro")) {
    body = `[Intro - Melodic Build-up]\n\n${body}`;
  }
  if (!lastTag.includes("outro")) {
    body = `${body}\n\n[Outro - Fade Out]`;
  }

  return body;
}

/**
 * Menyusun prompt style MiniMax (maks 300 karakter) dengan pengaturan ala Suno:
 * styles, exclude styles, weirdness, dan style influence.
 */
export function composeStylePrompt(options: {
  style: string;
  excludeStyles?: string;
  weirdness?: number;
  styleInfluence?: number;
}): string {
  const base = options.style.trim() || "Modern Indonesian Pop";
  const enrichedBase =
    base.length < 30
      ? `${base}, high quality studio music production, rich instruments, catchy rhythm, clear vocals`
      : base;

  const extras: string[] = [];
  const weird = options.weirdness ?? 50;
  const influence = options.styleInfluence ?? 50;

  if (weird >= 70) extras.push("experimental, unconventional arrangement");
  else if (weird <= 30) extras.push("conventional, radio-friendly arrangement");

  if (influence >= 70) extras.push("strictly faithful to the genre");
  else if (influence <= 30) extras.push("loose creative genre blend");

  const exclude = (options.excludeStyles || "").trim();
  if (exclude) extras.push(`avoid: ${exclude}`);

  const suffix = extras.length ? `, ${extras.join(", ")}` : "";
  const room = Math.max(40, 300 - suffix.length);
  return `${enrichedBase.slice(0, room)}${suffix}`.slice(0, 300);
}
