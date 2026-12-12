import {
  DURATION_CONFIG,
  type Song,
  type TargetDuration,
  type VocalGender,
} from "@/types/music";
import {
  ensureSongStructure,
  expandLyricsForDuration,
  upgradeLyricsToExtended5m,
} from "@/lib/lyrics-structure";

interface GenreProfile {
  keywords: string[];
  genre: string;
  instruments: string;
  vocal: string;
  mood: string;
  bpm: string;
  isDangdut?: boolean;
}

const GENRE_PROFILES: GenreProfile[] = [
  {
    keywords: ["dangdut", "koplo", "pantura", "campursari"],
    genre: "Modern Indonesian Dangdut Koplo",
    instruments:
      "syncopated kendang ketipung percussion, bamboo suling flute, electric guitar riffs, punchy electric bass",
    vocal: "expressive vocals with authentic Indonesian cengkok ornaments",
    mood: "festive energetic street-party mood",
    bpm: "136 BPM",
    isDangdut: true,
  },
  {
    keywords: ["ballad", "sedih", "galau", "rindu", "akustik", "acoustic"],
    genre: "Indonesian Acoustic Pop Ballad",
    instruments:
      "warm grand piano, fingerpicked acoustic guitar, lush strings, soft bass, subtle bamboo suling flute",
    vocal: "intimate emotional vocals with dynamic phrasing",
    mood: "melancholic heartfelt nostalgic atmosphere",
    bpm: "74 BPM",
  },
  {
    keywords: ["lofi", "lo-fi", "chill", "santai", "kopi", "ambient"],
    genre: "Indonesian Lo-Fi Chillhop and Neo-Soul",
    instruments:
      "warm Rhodes electric piano, clean electric guitar plucks, deep round bass, brushed boom-bap drums",
    vocal: "soft breathy relaxed vocals",
    mood: "cozy calm late-night atmosphere",
    bpm: "80 BPM",
  },
  {
    keywords: ["rock", "alternatif", "metal", "punk", "grunge"],
    genre: "Modern Indonesian Alternative Rock",
    instruments:
      "crunchy overdriven electric guitar, driving bass guitar, punchy live acoustic drums, subtle synth pads",
    vocal: "powerful gritty high-energy rock vocals",
    mood: "anthemic uplifting defiant mood",
    bpm: "128 BPM",
  },
  {
    keywords: ["jazz", "bossa", "swing"],
    genre: "Indonesian Acoustic Jazz",
    instruments:
      "warm upright bass, hollow-body electric guitar, grand piano, brushed snare drums, mellow saxophone",
    vocal: "smooth velvety jazz vocals",
    mood: "sophisticated warm lounge atmosphere",
    bpm: "92 BPM",
  },
  {
    keywords: ["edm", "electronic", "house", "dance", "techno", "remix"],
    genre: "Modern Electronic Dance Pop",
    instruments:
      "analog synth leads, deep sub bass, crisp electronic drums, electric guitar accents",
    vocal: "clean soaring festival pop vocals",
    mood: "euphoric energetic club mood",
    bpm: "126 BPM",
  },
];

const DEFAULT_GENRE_PROFILE: GenreProfile = {
  keywords: ["pop", "indonesia", "indie"],
  genre: "Modern Indonesian Pop",
  instruments:
    "warm acoustic guitar, clean electric guitar, grand piano, melodic bass, crisp live drums",
  vocal: "clear expressive studio lead vocals",
  mood: "warm uplifting heartfelt mood",
  bpm: "102 BPM",
};

export const EXTENDED_INSTRUMENTAL_TAGS = [
  "[Intro]",
  "[Main Theme]",
  "[Instrumental Break]",
  "[Bridge]",
  "[Instrumental Solo]",
  "[Climax Theme]",
  "[Outro]",
].join("\n\n");

function detectGenreProfile(rawStyle: string): GenreProfile {
  const lower = rawStyle.toLowerCase();
  return (
    GENRE_PROFILES.find((p) =>
      p.keywords.some((kw) => lower.includes(kw))
    ) || DEFAULT_GENRE_PROFILE
  );
}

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
    .replace(/\b(?:singing|singer|falsetto|harmonies)\b/gi, "")
    .replace(/\s*,\s*,+/g, ", ")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
}

/**
 * Memperkaya Style of Music secara otomatis agar selalu memiliki:
 * genre spesifik, instrumen utama, karakter vokal (atau melodi murni jika instrumental),
 * suasana lagu, dan tempo BPM.
 */
export function enrichStylePrompt(options: {
  rawStyle: string;
  instrumental: boolean;
  vocalGender: VocalGender;
  excludeStyles?: string;
  weirdness?: number;
  styleInfluence?: number;
  referenceAudioUrl?: string;
  maxLength?: number;
}): { soundPrompt: string; displayStyle: string } {
  const raw = options.rawStyle.trim();
  const profile = detectGenreProfile(raw);
  const cleanedBase = options.instrumental
    ? stripVocalTermsForInstrumental(raw)
    : raw;

  const lower = cleanedBase.toLowerCase();
  const parts: string[] = [];

  if (cleanedBase) {
    parts.push(cleanedBase);
  } else {
    parts.push(profile.genre);
  }

  // Pastikan instrumen utama tercakup
  const hasInstrument =
    /(kendang|suling|flute|guitar|gitar|piano|rhodes|bass|drum|synth|strings|violin|sax)/i.test(
      lower
    );
  if (!hasInstrument) {
    parts.push(profile.instruments);
  } else if (profile.isDangdut && !/(kendang|suling|flute)/i.test(lower)) {
    parts.push("kendang percussion, bamboo suling flute, electric guitar, bass");
  } else if (!/(bass)/i.test(lower)) {
    parts.push("melodic bass");
  }

  // Karakter vokal atau fokus melodi instrumental
  if (options.instrumental) {
    parts.push(
      "pure instrumental arrangement, expressive lead melody, rich harmonic instrumentation, zero vocals, no singing"
    );
  } else {
    const vocalPrefix =
      options.vocalGender === "male"
        ? "prominent male lead vocals, rich masculine voice"
        : options.vocalGender === "female"
        ? "prominent female lead vocals, clear feminine voice"
        : options.vocalGender === "duet"
        ? "melodic male and female vocal duet, harmonizing vocals"
        : "";

    if (vocalPrefix) {
      parts.unshift(
        profile.isDangdut
          ? `${vocalPrefix} with authentic cengkok ornaments`
          : vocalPrefix
      );
    } else if (!/(vocal|vokal|cengkok|singing|voice)/i.test(lower)) {
      parts.push(profile.vocal);
    } else if (profile.isDangdut && !/cengkok/i.test(lower)) {
      parts.push("authentic cengkok vocal ornaments");
    }
  }

  // Suasana lagu
  if (
    !/(mood|atmosphere|nostalgic|melancholic|energetic|festive|warm|cozy|uplifting|calm|euphoric|romantic|sad|happy)/i.test(
      lower
    )
  ) {
    parts.push(profile.mood);
  }

  // Tempo BPM
  if (!/\b\d{2,3}\s*bpm\b/i.test(lower)) {
    parts.push(profile.bpm);
  }

  // Referensi suara
  if (options.referenceAudioUrl) {
    parts.push("match vocal timbre and melodic groove of reference audio");
  }

  // Pengaturan lanjutan (Weirdness, Style Influence, Exclude Styles)
  const weird = options.weirdness ?? 50;
  const influence = options.styleInfluence ?? 50;
  if (weird >= 70) parts.push("experimental unconventional arrangement");
  else if (weird <= 30) parts.push("natural radio-friendly arrangement");

  if (influence >= 70) parts.push("strictly faithful to the genre");
  else if (influence <= 30) parts.push("creative genre blend");

  const exclude = (options.excludeStyles || "").trim();
  if (exclude) {
    parts.push(`avoid: ${exclude}`);
  }

  const displayStyle = parts.slice(0, 5).join(", ").slice(0, 350);
  const fullPrompt = parts.join(", ");
  const maxLen = options.maxLength ?? 420;

  return {
    soundPrompt: fullPrompt.slice(0, maxLen),
    displayStyle,
  };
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
  finalLyrics: string;
  vocalGender: VocalGender;
  effectiveReferenceUrl?: string;
}

/**
 * Modul pra-pemrosesan terpusat sebelum mengirim permintaan ke engine AI (Lyria 3 Pro / MiniMax):
 * 1. Memperkaya Style of Music (genre, instrumen utama, karakter vokal/cengkok, mood, BPM).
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
    finalTitle = `[Part 2 / Extended] ${baseTitle || params.parentSong.title}`;
  } else if (!finalTitle) {
    finalTitle = params.instrumental
      ? "Karya Instrumental Baru"
      : "Lagu Kustom Baru";
  }

  // 1 & 3 & 4: Perkaya Style + Fokus Instrumental / Karakter Vokal + Referensi Audio
  const lyriaEnriched = enrichStylePrompt({
    rawStyle: params.rawStyle || params.parentSong?.style || "",
    instrumental: params.instrumental,
    vocalGender: effectiveVocalGender,
    excludeStyles: params.excludeStyles,
    weirdness: params.weirdness,
    styleInfluence: params.styleInfluence,
    referenceAudioUrl: effectiveReferenceUrl,
    maxLength: 420,
  });

  const minimaxEnriched = enrichStylePrompt({
    rawStyle: params.rawStyle || params.parentSong?.style || "",
    instrumental: params.instrumental,
    vocalGender: effectiveVocalGender,
    excludeStyles: params.excludeStyles,
    weirdness: params.weirdness,
    styleInfluence: params.styleInfluence,
    referenceAudioUrl: effectiveReferenceUrl,
    maxLength: 300,
  });

  // 2 & 3: Bersihkan lirik di mode Instrumental, atau rapikan + validasi struktur di mode vokal
  let finalLyrics = "";
  if (params.instrumental) {
    finalLyrics = isExtended ? EXTENDED_INSTRUMENTAL_TAGS : "";
  } else {
    let structured = ensureSongStructure(params.rawLyrics, {
      requireIntro: !params.parentSong,
    });
    if (!params.parentSong) {
      structured =
        params.targetDuration === "extended_5m"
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
    displayStyle: lyriaEnriched.displayStyle,
    lyriaSoundPrompt: lyriaEnriched.soundPrompt,
    minimaxSoundPrompt: minimaxEnriched.soundPrompt,
    finalLyrics,
    vocalGender: effectiveVocalGender,
    effectiveReferenceUrl,
  };
}
