export type SongStatus = "processing" | "completed" | "failed";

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

export const GENERATION_COST_POINTS = 10;
export const INITIAL_FREE_POINTS = 50;
