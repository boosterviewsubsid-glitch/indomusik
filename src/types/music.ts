export type SongStatus = "processing" | "completed" | "failed";
export type MusicQuality = "standard" | "pro";
export type TargetDuration = "short" | "standard" | "extended_5m";
export type VocalGender = "auto" | "male" | "female" | "duet";

export interface Song {
  id: string;
  userId: string;
  userName?: string;
  title: string;
  prompt?: string;
  lyrics: string;
  style: string;
  instrumental: boolean;
  status: SongStatus;
  audioUrl: string | null;
  coverGradient: string;
  coverAccent: string;
  duration: number;
  favoritedBy: string[];
  quality?: MusicQuality;
  targetDuration?: TargetDuration;
  vocalGender?: VocalGender;
  referenceAudioUrl?: string;
  excludeStyles?: string;
  weirdness?: number;
  styleInfluence?: number;
  versionLabel?: string;
  versionGroupId?: string;
  modelId?: string;
  costPoints?: number;
  parentSongId?: string;
  parentSongTitle?: string;
  part1AudioUrl?: string;
  segmentAudioUrls?: string[];
  extendedStage?: number;
  externalId?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  points: number;
  isGuest: boolean;
}

export interface LyricsGenerationResult {
  title: string;
  stylePrompt: string;
  lyrics: string;
  source: "gemini" | "fallback";
}

export const MUSIC_STYLE_TAGS = [
  "Pop Indonesia",
  "Dangdut Klasik",
  "Dangdut Koplo",
  "Lo-Fi Chill",
  "Rock Alternatif",
  "Jazz Akustik",
  "EDM",
  "Ballad Sedih",
] as const;

export const QUALITY_CONFIG: Record<
  MusicQuality,
  {
    label: string;
    badge: string;
    description: string;
    costPoints: number;
    modelId: string;
  }
> = {
  standard: {
    label: "Standard",
    badge: "Lyria 3 Pro",
    description: "Google Lyria 3 Pro • Kualitas studio hingga ~3 menit",
    costPoints: 10,
    modelId: "lyria-3-pro-preview",
  },
  pro: {
    label: "Pro Studio",
    badge: "Lyria 3 Pro Max",
    description: "Render penuh & aransemen epik hingga 5-6 menit",
    costPoints: 25,
    modelId: "lyria-3-pro-preview",
  },
};

export const DURATION_CONFIG: Record<
  TargetDuration,
  { label: string; hint: string; maxLyricsChars: number }
> = {
  short: {
    label: "Singkat",
    hint: "~1-2 Menit",
    maxLyricsChars: 3000,
  },
  standard: {
    label: "Standar",
    hint: "~3 Menit",
    maxLyricsChars: 3000,
  },
  extended_5m: {
    label: "Full Extended",
    hint: "5–6 Menit",
    maxLyricsChars: 3500,
  },
};

export const VOCAL_GENDER_OPTIONS: Array<{
  id: VocalGender;
  label: string;
  hint: string;
}> = [
  { id: "auto", label: "Otomatis", hint: "Sesuai genre" },
  { id: "male", label: "Vokal Pria", hint: "Suara maskulin" },
  { id: "female", label: "Vokal Wanita", hint: "Suara jernih" },
  { id: "duet", label: "Duet Pria & Wanita", hint: "Harmoni vokal" },
];

export const GENERATION_COST_POINTS = QUALITY_CONFIG.standard.costPoints;
export const INITIAL_FREE_POINTS = 50;
