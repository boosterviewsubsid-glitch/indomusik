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
