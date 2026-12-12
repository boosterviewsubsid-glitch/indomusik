import {
  DURATION_CONFIG,
  type Song,
  type TargetDuration,
  type VocalGender,
} from "@/types/music";
import {
  buildUniversalGenrePrompt,
  resolveGenreBlueprint,
  type GenreBlueprint,
} from "@/lib/genre-mapper";
import {
  ensureSongStructure,
  expandLyricsForDuration,
  upgradeLyricsToExtended5m,
} from "@/lib/lyrics-structure";

export function sanitizeEnvKey(raw: string | undefined): string {
  return (raw || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^FAL_KEY=/i, "")
    .replace(/^Key\s+/i, "")
    .trim();
}

export function normalizeLyricsForMiniMax(rawLyrics: string): string {
  const mappedLines = rawLyrics.split("\n").map((line) => {
    const trimmed = line.trim();
    if (!/^\[.*\]$/.test(trimmed)) return line;

    const lower = trimmed.toLowerCase();
    if (
      lower === "[male vocal]" ||
      lower === "[female vocal]" ||
      lower === "[duet vocal]"
    ) {
      return trimmed;
    }
    if (lower.includes("intro")) return "[intro]";
    if (lower.includes("pre-chorus") || lower.includes("pre chorus"))
      return "[pre-chorus]";
    if (lower.includes("post-chorus") || lower.includes("post chorus"))
      return "[post-chorus]";
    if (lower.includes("chorus") || lower.includes("reff")) return "[chorus]";
    if (lower.includes("verse") || lower.includes("bait")) return "[verse]";
    if (lower.includes("bridge")) return "[bridge]";
    if (lower.includes("instrumental") || lower.includes("break"))
      return "[instrumental]";
    if (lower.includes("solo")) return "[solo]";
    if (lower.includes("outro")) return "[outro]";
    if (lower.includes("interlude")) return "[interlude]";
    if (lower.includes("hook")) return "[hook]";
    if (
      lower.includes("theme") ||
      lower.includes("development") ||
      lower.includes("climax")
    )
      return "[instrumental]";
    return "[verse]";
  });

  return mappedLines.join("\n").slice(0, 3000);
}

export const EXTENDED_INSTRUMENTAL_TAGS = [
  "[Intro - Extended Instrumental]",
  "[Main Theme]",
  "[Instrumental Break & Solo]",
  "[Bridge]",
  "[Extended Musical Solo]",
  "[Climax Theme]",
  "[Outro - Long Fade Out]",
].join("\n\n");

/**
 * Menghapus frasa vokal saat mode Instrumental aktif agar fokus murni pada melodi & instrumen.
 */
function stripVocalTermsForInstrumental(styleText: string): string {
  return styleText
    .replace(
      /\b(?:prominent\s+)?(?:male|female|duet|expressive|intimate|clear|soft|breathy|soaring|powerful|gritty|emotional|smooth|velvety)?\s*(?:lead\s+)?vocals?(?:\s+with[^,]*)?/gi,
      ""
    )
    .replace(/\bcengkok(?:\s+ornaments)?\b/gi, "")
    .replace(/\bgregel(?:\s+ornaments)?\b/gi, "")
    .replace(/\b(?:singing|singer|falsetto|harmonies|belting)\b/gi, "")
    .replace(/\s*,\s*,+/g, ", ")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
}

function injectVocalCueInLyrics(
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
  if (vocalGender === "duet" && !/\[duet vocal\]/i.test(trimmed)) {
    return `[Duet Vocal]\n${trimmed}`;
  }
  return trimmed;
}

export interface PreprocessedMusicInput {
  finalTitle: string;
  displayStyle: string;
  lyriaSoundPrompt: string;
  minimaxSoundPrompt: string;
  dynamicsGuide: string;
  mixingGuide: string;
  genreBlueprint: GenreBlueprint;
  finalLyrics: string;
  vocalGender: VocalGender;
  effectiveReferenceUrl?: string;
}

/**
 * Modul pra-pemrosesan terpusat sebelum mengirim permintaan ke engine AI (Lyria 3 Pro / MiniMax):
 * 1. Menggunakan lapisan pemetaan genre universal (instrumen khas, pola ketukan & BPM, vokal/cengkok, dinamika & mixing).
 * 2. Merapikan & memvalidasi Lirik + Metatags Struktur ([Intro], [Verse], [Pre-Chorus], [Chorus], [Instrumental Break], [Bridge], [Outro]).
 * 3. Mode Instrumental menghapus lirik nyanyian & memfokuskan prompt pada melodi dan instrumen.
 * 4. Menerjemahkan Karakter Vokal & Referensi Suara ke parameter prompt secara eksplisit.
 */
export function preprocessMusicGeneration(params: {
  title: string;
  rawStyle: string;
  rawLyrics: string;
  instrumental: boolean;
  vocalGender: VocalGender;
  targetDuration: TargetDuration;
  excludeStyles?: string;
  weirdness?: number;
  styleInfluence?: number;
  uploadedReferenceUrl?: string;
  parentSong?: Song | null;
}): PreprocessedMusicInput {
  const maxLyricsChars = DURATION_CONFIG[params.targetDuration].maxLyricsChars;
  const isExtended = params.targetDuration === "extended_5m";
  const effectiveVocalGender: VocalGender = params.instrumental
    ? "auto"
    : params.vocalGender;

  const effectiveReferenceUrl =
    params.uploadedReferenceUrl ||
    (params.parentSong?.audioUrl &&
    /^https:\/\//i.test(params.parentSong.audioUrl)
      ? params.parentSong.audioUrl
      : undefined);

  let finalTitle = params.title.trim();
  if (params.parentSong) {
    const baseTitle = (finalTitle || params.parentSong.title)
      .replace(/^\[Part \d+ \/ Extended\]\s*/i, "")
      .replace(/\s*\(Lanjutan\)\s*$/i, "")
      .trim();
    finalTitle = baseTitle || params.parentSong.title;
  } else if (!finalTitle) {
    finalTitle = params.instrumental
      ? "Karya Instrumental Baru"
      : "Lagu Kustom Baru";
  }

  const baseRawStyle = params.rawStyle || params.parentSong?.style || "";
  const cleanedStyleForMode = params.instrumental
    ? stripVocalTermsForInstrumental(baseRawStyle)
    : baseRawStyle;

  const lyriaMapped = buildUniversalGenrePrompt({
    rawStyle: cleanedStyleForMode,
    instrumental: params.instrumental,
    vocalGender: effectiveVocalGender,
    excludeStyles: params.excludeStyles,
    weirdness: params.weirdness,
    styleInfluence: params.styleInfluence,
    referenceAudioUrl: effectiveReferenceUrl,
    maxLength: 520,
  });

  const minimaxMapped = buildUniversalGenrePrompt({
    rawStyle: cleanedStyleForMode,
    instrumental: params.instrumental,
    vocalGender: effectiveVocalGender,
    excludeStyles: params.excludeStyles,
    weirdness: params.weirdness,
    styleInfluence: params.styleInfluence,
    referenceAudioUrl: effectiveReferenceUrl,
    maxLength: 300,
  });

  let finalLyrics = "";
  if (params.instrumental) {
    finalLyrics = isExtended ? EXTENDED_INSTRUMENTAL_TAGS : "";
  } else {
    let structured = ensureSongStructure(params.rawLyrics, {
      requireIntro: !params.parentSong,
    });
    if (!params.parentSong) {
      structured = isExtended
        ? upgradeLyricsToExtended5m(structured)
        : expandLyricsForDuration(structured, params.targetDuration);
    }
    finalLyrics = injectVocalCueInLyrics(
      structured,
      effectiveVocalGender
    ).slice(0, maxLyricsChars);
  }

  return {
    finalTitle,
    displayStyle: lyriaMapped.displayStyle,
    lyriaSoundPrompt: lyriaMapped.soundPrompt,
    minimaxSoundPrompt: minimaxMapped.soundPrompt,
    dynamicsGuide: lyriaMapped.dynamicsGuide,
    mixingGuide: lyriaMapped.mixingGuide,
    genreBlueprint: resolveGenreBlueprint(cleanedStyleForMode),
    finalLyrics,
    vocalGender: effectiveVocalGender,
    effectiveReferenceUrl,
  };
}
