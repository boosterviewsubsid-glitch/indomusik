export type SongStatus = "processing" | "completed" | "failed";
export type MusicQuality = "standard" | "pro";
export type TargetDuration = "short" | "standard" | "extended_5m";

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
  excludeStyles?: string;
  weirdness?: number;
  styleInfluence?: number;
  versionLabel?: string;
  versionGroupId?: string;
  modelId?: string;
  costPoints?: number;
  parentSongId?: string;
  parentSongTitle?: string;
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
    badge: "MiniMax v2",
    description: "Cepat & seimbang untuk sketsa dan lagu harian",
    costPoints: 10,
    modelId: "fal-ai/minimax-music/v2",
  },
  pro: {
    label: "Pro Studio",
    badge: "Music 3",
    description: "Vokal ekspresif & aransemen studio kelas atas",
    costPoints: 25,
    modelId: "minimax/music-3",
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
    hint: "Hingga 5 Menit",
    maxLyricsChars: 3500,
  },
};

export const GENERATION_COST_POINTS = QUALITY_CONFIG.standard.costPoints;
export const INITIAL_FREE_POINTS = 50;
