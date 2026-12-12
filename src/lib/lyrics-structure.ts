import type { TargetDuration } from "@/types/music";

/**
 * Modul normalisasi & validasi struktur lirik + metatags bagian lagu:
 * [Intro], [Verse], [Pre-Chorus], [Chorus], [Instrumental Break], [Bridge], [Outro].
 */

const AUTO_SECTION_SEQUENCE = [
  "Verse 1",
  "Pre-Chorus",
  "Chorus",
  "Verse 2",
  "Chorus",
  "Bridge",
  "Chorus",
];

const TAG_LINE = /^\[[^\]]+\]$/;

/**
 * Mengonversi header teks bebas (mis. "Reff:", "Verse 1:", "Bridge -") menjadi metatag [...] standar
 * serta menghapus catatan panggung dalam tanda kurung penuh agar tidak ikut dinyanyikan AI.
 */
function normalizeLooseSectionLines(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";

      // Hapus baris yang hanya berisi catatan dalam kurung, mis. "(Alunan piano lembut...)"
      if (/^\([^)]+\)$/.test(trimmed)) {
        return "";
      }

      if (TAG_LINE.test(trimmed)) {
        return trimmed;
      }

      // Konversi label bagian tanpa kurung siku, mis. "Reff:", "Verse 1:", "Intro:"
      const headerMatch = trimmed.match(
        /^(intro|verse\s*\d*|bait\s*\d*|pre-?chorus|chorus|reff|refrain|instrumental\s*(?:break|solo)?|bridge|solo|outro)\s*[:-]*$/i
      );
      if (headerMatch) {
        const key = headerMatch[1].toLowerCase();
        if (key.startsWith("reff") || key === "refrain" || key === "chorus") {
          return "[Chorus]";
        }
        if (key.startsWith("bait")) {
          const num = key.replace(/\D+/g, "");
          return num ? `[Verse ${num}]` : "[Verse]";
        }
        if (key.startsWith("verse")) {
          const num = key.replace(/\D+/g, "");
          return num ? `[Verse ${num}]` : "[Verse]";
        }
        if (key.startsWith("pre")) return "[Pre-Chorus]";
        if (key.startsWith("intro")) return "[Intro]";
        if (key.startsWith("bridge")) return "[Bridge]";
        if (key.startsWith("outro")) return "[Outro]";
        if (key.startsWith("instrumental") || key === "solo") {
          return "[Instrumental Break]";
        }
      }

      return trimmed;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function ensureSongStructure(
  raw: string,
  options: { requireIntro?: boolean } = {}
): string {
  const requireIntro = options.requireIntro !== false;
  const cleaned = normalizeLooseSectionLines(raw);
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
          (idx % 2 === 0 ? "Verse" : "Chorus");
        return `[${tag}]\n${stanza}`;
      })
      .join("\n\n");
  }

  // Pastikan ada [Instrumental Break] sebelum [Bridge] atau [Verse 2] jika belum ada jeda instrumental
  const bodyLines = body.split("\n");
  const hasInstrumentalBreak = bodyLines.some(
    (l) =>
      TAG_LINE.test(l.trim()) &&
      /(instrumental|break|solo|interlude)/i.test(l)
  );
  if (!hasInstrumentalBreak) {
    const bridgeIdx = bodyLines.findIndex(
      (l) => TAG_LINE.test(l.trim()) && /bridge/i.test(l)
    );
    const verse2Idx = bodyLines.findIndex(
      (l) => TAG_LINE.test(l.trim()) && /verse\s*2/i.test(l)
    );
    const insertIdx = bridgeIdx !== -1 ? bridgeIdx : verse2Idx;
    if (insertIdx > 0) {
      bodyLines.splice(insertIdx, 0, "[Instrumental Break]", "");
      body = bodyLines.join("\n").replace(/\n{3,}/g, "\n\n");
    }
  }

  const tagLines = body
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => TAG_LINE.test(l));

  const firstTag = tagLines[0]?.toLowerCase() ?? "";
  const lastTag = tagLines[tagLines.length - 1]?.toLowerCase() ?? "";

  if (requireIntro && !firstTag.includes("intro")) {
    body = `[Intro]\n\n${body}`;
  }
  if (!lastTag.includes("outro")) {
    body = `${body}\n\n[Outro]`;
  }

  return body.trim();
}

/**
 * Jika pengguna mengetik lirik singkat (< 15 baris) namun memilih durasi panjang
 * (Standar ~3 menit atau Full Extended ~5 menit), otomatis tambahkan pengulangan
 * [Chorus] dan [Instrumental Break] agar durasi audio tidak berhenti di 1 menit.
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

  const outroIdx = lines.findLastIndex(
    (l) => TAG_LINE.test(l.trim()) && l.trim().toLowerCase().includes("outro")
  );
  const corePart = (outroIdx !== -1 ? lines.slice(0, outroIdx) : lines)
    .join("\n")
    .trim();
  const outroPart =
    outroIdx !== -1 ? lines.slice(outroIdx).join("\n").trim() : "[Outro]";

  const expansionBlocks = [
    "[Instrumental Break]",
    `[Chorus]\n${chorusBlock}`,
  ];

  if (targetDuration === "extended_5m") {
    expansionBlocks.push(
      "[Bridge]",
      "[Instrumental Solo]",
      `[Double Chorus Finale]\n${chorusBlock}\n${chorusBlock}`
    );
  }

  return `${corePart}\n\n${expansionBlocks.join("\n\n")}\n\n${outroPart}`.trim();
}

export const EXTENDED_5M_SKELETON = `[Intro - Extended Instrumental]

[Verse 1]

[Pre-Chorus]

[Chorus]

[Instrumental Break & Solo]

[Verse 2]

[Pre-Chorus]

[Chorus]

[Bridge]

[Extended Musical Solo]

[Verse 3]

[Chorus]

[Double Chorus Finale]

[Outro - Long Fade Out]`;

/**
 * Memperpanjang struktur lirik untuk target durasi Full Extended (5–6 Menit):
 * memastikan adanya [Intro - Extended Instrumental], tiga [Verse],
 * [Instrumental Break & Solo], [Extended Musical Solo], [Double Chorus Finale],
 * dan [Outro - Long Fade Out].
 */
export function upgradeLyricsToExtended5m(rawLyrics: string): string {
  const trimmed = rawLyrics.trim();
  if (!trimmed) {
    return EXTENDED_5M_SKELETON;
  }

  const structured = ensureSongStructure(trimmed);
  const lines = structured.split("\n");

  const extractBlock = (pattern: RegExp): string => {
    const collected: string[] = [];
    let active = false;
    for (const line of lines) {
      const t = line.trim();
      if (TAG_LINE.test(t)) {
        if (pattern.test(t)) {
          active = true;
          continue;
        }
        if (active) break;
      } else if (active && t) {
        collected.push(t);
      }
    }
    return collected.join("\n").trim();
  };

  const sungLines = lines.filter((l) => l.trim() && !TAG_LINE.test(l.trim()));
  const chorusText = extractBlock(/chorus|reff/i) || sungLines.slice(-4).join("\n");
  const verseCount = lines.filter(
    (l) => TAG_LINE.test(l.trim()) && /\[verse/i.test(l)
  ).length;
  const hasBreakSolo = lines.some(
    (l) =>
      TAG_LINE.test(l.trim()) &&
      /\[instrumental break/i.test(l)
  );
  const hasExtendedSolo = lines.some(
    (l) =>
      TAG_LINE.test(l.trim()) &&
      /\[extended (?:musical )?solo/i.test(l)
  );
  const hasDoubleChorus = lines.some(
    (l) =>
      TAG_LINE.test(l.trim()) &&
      /\[double chorus/i.test(l)
  );
  const hasBridge = lines.some(
    (l) => TAG_LINE.test(l.trim()) && /\[bridge/i.test(l)
  );

  // Upgrade [Intro...] dan [Outro...] ke versi Extended
  const upgradedLines = lines.map((line) => {
    const t = line.trim();
    if (TAG_LINE.test(t) && /^\[intro(?:\b|\s*-)/i.test(t)) {
      return "[Intro - Extended Instrumental]";
    }
    if (TAG_LINE.test(t) && /^\[outro(?:\b|\s*-)/i.test(t)) {
      return "[Outro - Long Fade Out]";
    }
    return line;
  });

  const outroIdx = upgradedLines.findLastIndex(
    (l) => TAG_LINE.test(l.trim()) && /\[outro/i.test(l)
  );
  const bodyBeforeOutro = (
    outroIdx !== -1 ? upgradedLines.slice(0, outroIdx) : upgradedLines
  )
    .join("\n")
    .trim();
  const outroSection =
    outroIdx !== -1
      ? upgradedLines.slice(outroIdx).join("\n").trim()
      : "[Outro - Long Fade Out]";

  const additions: string[] = [];

  if (!hasBreakSolo) {
    additions.push("[Instrumental Break & Solo]");
  }

  if (verseCount < 2 && sungLines.length > 0) {
    additions.push(`[Verse 2]\n${sungLines.slice(0, 4).join("\n")}`);
  }

  if (!hasBridge && chorusText) {
    additions.push(`[Bridge]\n${chorusText.split("\n").slice(0, 2).join("\n")}`);
  }

  if (!hasExtendedSolo) {
    additions.push("[Extended Musical Solo]");
  }

  if (verseCount < 3 && sungLines.length > 0) {
    const verse3Lines =
      sungLines.length >= 6
        ? sungLines.slice(2, 6).join("\n")
        : sungLines.slice(0, 4).join("\n");
    additions.push(`[Verse 3]\n${verse3Lines}`);
  }

  if (!hasDoubleChorus && chorusText) {
    additions.push(`[Double Chorus Finale]\n${chorusText}\n${chorusText}`);
  }

  if (additions.length === 0) {
    return `${bodyBeforeOutro}\n\n${outroSection}`.trim();
  }

  return `${bodyBeforeOutro}\n\n${additions.join("\n\n")}\n\n${outroSection}`.trim();
}
