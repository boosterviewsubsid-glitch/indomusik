import type { VocalGender } from "@/types/music";

export interface GenreBlueprint {
  id: string;
  keywords: string[];
  subGenre: string;
  instruments: string;
  rhythmPattern: string;
  bpm: string;
  vocalTechnique: string;
  arrangementDynamics: string;
  mixingBalance: string;
  isDangdut?: boolean;
}

const GENRE_BLUEPRINTS: GenreBlueprint[] = [
  {
    id: "dangdut_koplo",
    keywords: ["koplo", "pantura", "jandhut", "campursari", "ambyar"],
    subGenre: "Modern Indonesian Dangdut Koplo",
    instruments:
      "syncopated kendang ketipung percussion, melodic bamboo suling flute, distorted rhythm electric guitar, snappy electric bass, bright brass stabs",
    rhythmPattern: "driving double-tempo syncopated koplo ketipung groove",
    bpm: "136 BPM",
    vocalTechnique:
      "powerful festive vocals with rapid Indonesian cengkok ornaments and dynamic call-and-response phrasing",
    arrangementDynamics:
      "explosive kendang fill intro, bouncy groovy verse, high-energy full-band chorus, electrifying kendang and suling break, celebratory double-chorus finale",
    mixingBalance:
      "punchy modern mix, tight kick-and-bass lock, crisp percussion transients, prominent upfront lead vocals",
    isDangdut: true,
  },
  {
    id: "dangdut_klasik",
    keywords: ["dangdut klasik", "melayu", "dangdut lawas", "dangdut", "rhoma"],
    subGenre: "Classic Indonesian Dangdut Melayu",
    instruments:
      "traditional tabla and tak-tung kendang, expressive bamboo suling flute, acoustic mandolin, clean electric guitar arpeggios, warm electric bass, string accents",
    rhythmPattern: "classic syncopated 4/4 dangdut groove with crisp tak-tung accents",
    bpm: "118 BPM",
    vocalTechnique:
      "melodic expressive vocals with authentic Indonesian cengkok, gregel ornaments, and controlled vibrato",
    arrangementDynamics:
      "bamboo suling flute solo intro, intimate rhythmic verse, soaring full-ensemble chorus, emotive suling and mandolin interlude, gentle fade outro",
    mixingBalance:
      "warm analog studio mix, forward crystal-clear lead vocals, articulate tabla midrange punch, balanced bass warmth",
    isDangdut: true,
  },
  {
    id: "ballad",
    keywords: [
      "ballad",
      "balada",
      "sedih",
      "galau",
      "rindu",
      "patah hati",
      "akustik",
      "acoustic",
      "senja",
    ],
    subGenre: "Indonesian Emotional Pop Ballad",
    instruments:
      "expressive concert grand piano, fingerpicked nylon acoustic guitar, sweeping string quartet, warm cello, fretless bass, soft brushed drums",
    rhythmPattern: "slow swaying emotional 4/4 ballad pulse with spacious phrasing",
    bpm: "72 BPM",
    vocalTechnique:
      "intimate breathy verse vocals building into powerful resonant chest-voice belting with heartfelt vibrato",
    arrangementDynamics:
      "minimalist solo piano intro, fragile whispered verse, swelling strings pre-chorus, dramatic full-orchestra chorus, stripped-back bridge, emotional fade outro",
    mixingBalance:
      "spacious cinematic studio mix, lush hall reverb on strings, intimate forward lead vocal, zero low-mid muddiness",
  },
  {
    id: "lofi",
    keywords: ["lofi", "lo-fi", "chill", "santai", "kopi", "belajar", "fokus", "ambient"],
    subGenre: "Indonesian Lo-Fi Chillhop and Neo-Soul",
    instruments:
      "warm Rhodes electric piano, muted clean electric guitar plucks, deep round sub-bass, dusty brushed boom-bap drums, subtle vinyl warmth",
    rhythmPattern: "laid-back swung boom-bap groove with soft off-grid snare",
    bpm: "80 BPM",
    vocalTechnique:
      "soft intimate breathy vocals with effortless conversational delivery and gentle double-tracked chorus",
    arrangementDynamics:
      "atmospheric Rhodes intro, steady hypnotic verse groove, warm layered chorus, dreamy instrumental break, gentle tape-fade outro",
    mixingBalance:
      "warm cozy analog mix, rolled-off harsh highs, rounded sub-bass warmth, soft glue compression, clear vocal pocket",
  },
  {
    id: "rock",
    keywords: ["rock", "alternatif", "alternative", "metal", "punk", "grunge", "band"],
    subGenre: "Modern Indonesian Alternative Rock",
    instruments:
      "crunchy overdriven twin electric guitars, gritty lead guitar solo, driving picked electric bass, thunderous live acoustic drums, subtle dark synth layer",
    rhythmPattern: "driving straight-ahead 4/4 rock groove with tight snare crack",
    bpm: "128 BPM",
    vocalTechnique:
      "powerful gritty rock vocals with raw chest belting, sustained high notes, and urgent dynamic edge",
    arrangementDynamics:
      "clean-to-crunch guitar riff intro, tense palm-muted verse, explosive wall-of-guitars chorus, blistering guitar solo bridge, stadium finale outro",
    mixingBalance:
      "energetic modern rock mix, wide panned rhythm guitars, punchy kick-bass low end, cutting lead vocals above distortion",
  },
  {
    id: "jazz",
    keywords: ["jazz", "bossa", "swing", "soul", "lounge"],
    subGenre: "Indonesian Acoustic Lounge Jazz",
    instruments:
      "warm upright double bass, hollow-body clean electric guitar, acoustic grand piano voicings, brushed snare and ride cymbal drums, mellow saxophone",
    rhythmPattern: "relaxed swung 4/4 jazz pocket with walking upright bass",
    bpm: "92 BPM",
    vocalTechnique:
      "smooth velvety jazz vocals with relaxed behind-the-beat phrasing, subtle melisma, and warm breathy tone",
    arrangementDynamics:
      "walking bass and piano intro, intimate conversational verse, horn-supported chorus, expressive saxophone and piano solo, soft chord-resolve outro",
    mixingBalance:
      "organic live-room jazz mix, natural acoustic resonance, airy cymbals, warm woody upright bass, clear unforced vocals",
  },
  {
    id: "edm",
    keywords: ["edm", "electronic", "house", "dance", "techno", "trance", "remix", "synthpop"],
    subGenre: "Modern Festival Electronic Dance Pop",
    instruments:
      "wide supersaw analog synth leads, punchy sidechained sub-bass, crisp four-on-the-floor electronic drums, filtered electric guitar plucks, riser FX",
    rhythmPattern: "pumping four-on-the-floor dance groove with crisp off-beat hi-hats",
    bpm: "126 BPM",
    vocalTechnique:
      "clean soaring festival pop vocals with bright airy presence and wide stereo vocal harmonies",
    arrangementDynamics:
      "filtered pluck intro, atmospheric verse, tense snare-roll build-up, explosive bass-drop chorus, euphoric breakdown bridge, high-energy outro",
    mixingBalance:
      "loud club-ready stereo mix, phase-aligned sub-bass and punchy kick, sparkling synth width, crystal-clear lead vocal cut",
  },
  {
    id: "pop",
    keywords: ["pop indonesia", "pop", "indie", "city pop", "r&b"],
    subGenre: "Modern Indonesian Pop",
    instruments:
      "fingerpicked acoustic guitar, warm grand piano, clean chorused electric guitar, melodic electric bass, crisp live drum kit, lush synth pads",
    rhythmPattern: "steady radio-friendly 4/4 pop pocket with tight snare backbeat",
    bpm: "102 BPM",
    vocalTechnique:
      "clear expressive lead vocals with smooth chest-to-head voice transitions and stacked chorus harmonies",
    arrangementDynamics:
      "delicate piano-guitar intro, intimate verse, rising pre-chorus build, wide anthemic chorus, lush bridge lift, polished fade outro",
    mixingBalance:
      "polished studio pop mix, silky midrange vocal clarity, wide stereo guitars and pads, tight clean bass separation",
  },
];

const DEFAULT_BLUEPRINT = GENRE_BLUEPRINTS[GENRE_BLUEPRINTS.length - 1];

/**
 * Mengenali genre dari teks deskripsi/tag pengguna dan mengembalikan blueprint produksi lengkap.
 */
export function resolveGenreBlueprint(rawText: string): GenreBlueprint {
  const lower = rawText.toLowerCase();
  return (
    GENRE_BLUEPRINTS.find((bp) =>
      bp.keywords.some((kw) => lower.includes(kw))
    ) || DEFAULT_BLUEPRINT
  );
}

/**
 * Menerjemahkan blueprint genre + preferensi pengguna menjadi prompt produksi yang
 * seimbang dan kaya detail untuk engine AI (Lyria 3 Pro / MiniMax).
 */
export function buildUniversalGenrePrompt(options: {
  rawStyle: string;
  instrumental: boolean;
  vocalGender: VocalGender;
  excludeStyles?: string;
  weirdness?: number;
  styleInfluence?: number;
  referenceAudioUrl?: string;
  maxLength?: number;
}): {
  blueprint: GenreBlueprint;
  soundPrompt: string;
  displayStyle: string;
  dynamicsGuide: string;
  mixingGuide: string;
} {
  const blueprint = resolveGenreBlueprint(options.rawStyle);
  const raw = options.rawStyle.trim();
  const lower = raw.toLowerCase();
  const parts: string[] = [];

  if (raw) {
    parts.push(raw);
  } else {
    parts.push(blueprint.subGenre);
  }

  // 1. Kombinasi instrumen khas
  const hasInstruments =
    /(kendang|tabla|suling|flute|guitar|gitar|piano|rhodes|bass|drum|synth|strings|violin|sax|mandolin)/i.test(
      lower
    );
  if (!hasInstruments) {
    parts.push(blueprint.instruments);
  } else if (blueprint.isDangdut && !/(kendang|tabla|suling|flute)/i.test(lower)) {
    parts.push(
      "kendang percussion, bamboo suling flute, electric guitar, melodic bass"
    );
  } else if (!/bass/i.test(lower)) {
    parts.push("tight melodic bass");
  }

  // 2. Pola ketukan & tempo BPM presisi
  const hasBpm = /\b\d{2,3}\s*bpm\b/i.test(lower);
  if (!/(groove|beat|pulse|ketukan|pocket|four-on-the-floor|swung|tempo)/i.test(lower)) {
    parts.push(blueprint.rhythmPattern);
  }
  if (!hasBpm) {
    parts.push(blueprint.bpm);
  }

  // 3. Karakter vokal & teknik bernyanyi autentik (atau fokus melodi murni jika Instrumental)
  if (options.instrumental) {
    parts.push(
      "pure instrumental arrangement, expressive lead melody carrying the hook, zero vocals, no singing"
    );
  } else {
    const genderPrefix =
      options.vocalGender === "male"
        ? "prominent male lead vocals, rich masculine voice"
        : options.vocalGender === "female"
        ? "prominent female lead vocals, clear feminine voice"
        : options.vocalGender === "duet"
        ? "melodic male and female vocal duet, harmonizing vocals"
        : "";

    if (genderPrefix) {
      parts.unshift(
        blueprint.isDangdut
          ? `${genderPrefix} with authentic cengkok and gregel ornaments`
          : genderPrefix
      );
    } else if (!/(vocal|vokal|cengkok|singing|voice|belting|falsetto)/i.test(lower)) {
      parts.push(blueprint.vocalTechnique);
    } else if (blueprint.isDangdut && !/cengkok/i.test(lower)) {
      parts.push("authentic cengkok vocal ornaments");
    }
  }

  // 4. Dinamika aransemen & keseimbangan mixing
  const dynamicsText = options.instrumental
    ? blueprint.arrangementDynamics.replace(/vocal\s+/gi, "melodic ")
    : blueprint.arrangementDynamics;
  const mixingText = options.instrumental
    ? blueprint.mixingBalance.replace(/lead\s+vocals?/gi, "lead instrument")
    : blueprint.mixingBalance;

  parts.push(dynamicsText);
  parts.push(mixingText);

  if (options.referenceAudioUrl) {
    parts.push("match timbre, groove, and sonic balance of reference audio");
  }

  const weird = options.weirdness ?? 50;
  const influence = options.styleInfluence ?? 50;
  if (weird >= 70) parts.push("experimental unconventional arrangement");
  else if (weird <= 30) parts.push("natural radio-friendly arrangement");

  if (influence >= 70) parts.push("strictly faithful to the genre");
  else if (influence <= 30) parts.push("creative genre fusion");

  const exclude = (options.excludeStyles || "").trim();
  if (exclude) {
    parts.push(`avoid: ${exclude}`);
  }

  const maxLen = options.maxLength ?? 480;
  const displayStyle = [
    raw || blueprint.subGenre,
    blueprint.instruments.split(",").slice(0, 3).join(",").trim(),
    hasBpm ? "" : blueprint.bpm,
  ]
    .filter(Boolean)
    .join(", ")
    .slice(0, 350);

  return {
    blueprint,
    soundPrompt: parts.join(", ").slice(0, maxLen),
    displayStyle,
    dynamicsGuide: dynamicsText,
    mixingGuide: mixingText,
  };
}
