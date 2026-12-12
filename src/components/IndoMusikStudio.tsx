"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { Disc3, ListMusic, RefreshCw, Sparkles } from "lucide-react";
import {
  auth,
  db,
  googleProvider,
  isFirebaseClientConfigured,
} from "@/lib/firebase-client";
import { Header } from "@/components/Header";
import {
  CreateStudioPanel,
  type CreateSongPayload,
} from "@/components/CreateStudioPanel";
import { SongCard } from "@/components/SongCard";
import { LyricsModal } from "@/components/LyricsModal";
import { BottomAudioPlayer } from "@/components/BottomAudioPlayer";
import { INITIAL_FREE_POINTS, type Song, type UserProfile } from "@/types/music";

type FilterTab = "semua" | "lagu_saya" | "favorit" | "instrumental";

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: "semua", label: "Semua" },
  { id: "lagu_saya", label: "Lagu Saya" },
  { id: "favorit", label: "Favorit" },
  { id: "instrumental", label: "Instrumental" },
];

const SAVED_SONGS_STORAGE_KEY = "indo_musik_saved_songs_v1";
const DELETED_SONGS_STORAGE_KEY = "indo_musik_deleted_song_ids_v1";
const MAX_CACHED_DATA_URI_LENGTH = 200_000;

function readDeletedSongIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(DELETED_SONGS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((id): id is string => typeof id === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function readLocalSongs(): Song[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SAVED_SONGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deletedIds = readDeletedSongIds();
    return parsed.filter(
      (item): item is Song =>
        Boolean(item && typeof item.id === "string" && !deletedIds.has(item.id))
    );
  } catch {
    return [];
  }
}

function sanitizeSongForLocalStorage(song: Song, stripInlineData = false): Song {
  const isLargeDataUri =
    typeof song.audioUrl === "string" &&
    song.audioUrl.startsWith("data:") &&
    (stripInlineData || song.audioUrl.length > MAX_CACHED_DATA_URI_LENGTH);

  return {
    ...song,
    audioUrl: isLargeDataUri ? null : song.audioUrl,
  };
}

function writeLocalSongs(songsList: Song[]): void {
  if (typeof window === "undefined") return;
  const deletedIds = readDeletedSongIds();
  const filtered = songsList
    .filter((s) => s && s.id && !deletedIds.has(s.id))
    .slice(0, 60);

  try {
    const payload = filtered.map((s) => sanitizeSongForLocalStorage(s, false));
    window.localStorage.setItem(SAVED_SONGS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    try {
      const compact = filtered
        .slice(0, 30)
        .map((s) => sanitizeSongForLocalStorage(s, true));
      window.localStorage.setItem(SAVED_SONGS_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Abaikan jika penyimpanan browser penuh
    }
  }
}

function markSongDeletedLocally(songId: string): void {
  if (typeof window === "undefined") return;
  try {
    const deletedIds = readDeletedSongIds();
    deletedIds.add(songId);
    const nextDeleted = Array.from(deletedIds).slice(-200);
    window.localStorage.setItem(
      DELETED_SONGS_STORAGE_KEY,
      JSON.stringify(nextDeleted)
    );
    const remaining = readLocalSongs().filter((s) => s.id !== songId);
    writeLocalSongs(remaining);
  } catch {
    // Abaikan error localStorage
  }
}

function pickNewerSongRecord(a: Song, b: Song): Song {
  const aCompleted = a.status === "completed" && Boolean(a.audioUrl);
  const bCompleted = b.status === "completed" && Boolean(b.audioUrl);
  if (aCompleted && !bCompleted) return a;
  if (bCompleted && !aCompleted) return b;

  const aTime = new Date(a.updatedAt || a.createdAt).getTime();
  const bTime = new Date(b.updatedAt || b.createdAt).getTime();
  const winner = aTime >= bTime ? a : b;
  const fallback = winner === a ? b : a;

  return {
    ...winner,
    audioUrl: winner.audioUrl || fallback.audioUrl,
  };
}

function mergeServerAndLocalSongs(serverSongs: Song[]): Song[] {
  const deletedIds = readDeletedSongIds();
  const localSongs = readLocalSongs();
  const byId = new Map<string, Song>();

  for (const song of localSongs) {
    if (song?.id && !deletedIds.has(song.id)) {
      byId.set(song.id, song);
    }
  }

  for (const song of serverSongs) {
    if (!song?.id || deletedIds.has(song.id)) continue;
    const existing = byId.get(song.id);
    byId.set(song.id, existing ? pickNewerSongRecord(song, existing) : song);
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  writeLocalSongs(merged);
  return merged;
}

export function IndoMusikStudio() {
  const [guestId, setGuestId] = useState<string>("guest-demo");
  const [idToken, setIdToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile>({
    uid: "guest-demo",
    displayName: "Tamu Demo",
    points: INITIAL_FREE_POINTS,
    isGuest: true,
  });

  const [authLoading, setAuthLoading] = useState(false);
  const [topUpLoading, setTopUpLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [songs, setSongs] = useState<Song[]>([]);
  const [loadingSongs, setLoadingSongs] = useState(true);
  const [activeFilter, setActiveFilter] = useState<FilterTab>("semua");
  const [lyricsSong, setLyricsSong] = useState<Song | null>(null);
  const [extendingSongId, setExtendingSongId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "info" | "error" | "success";
    text: string;
  } | null>(null);

  // Audio Player State
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentSongId, setCurrentSongId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);

  const firebaseConfigured = isFirebaseClientConfigured();

  // Inisialisasi Guest ID stabil di localStorage tanpa memicu setState sinkron di effect
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const stored = window.localStorage.getItem("indo_musik_guest_id");
      const resolvedId =
        stored && /^guest-[a-zA-Z0-9_-]{3,40}$/.test(stored)
          ? stored
          : `guest-${Math.random().toString(36).slice(2, 10)}`;

      if (resolvedId !== stored) {
        window.localStorage.setItem("indo_musik_guest_id", resolvedId);
      }
      setGuestId(resolvedId);
      setUser((prev) => (prev.isGuest ? { ...prev, uid: resolvedId } : prev));
    });
    return () => {
      active = false;
    };
  }, []);

  const buildAuthHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-guest-id": guestId,
    };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    return headers;
  }, [guestId, idToken]);

  // Sinkronisasi poin dari API
  const refreshPoints = useCallback(async () => {
    try {
      const res = await fetch("/api/user/points", {
        headers: buildAuthHeaders(),
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { points?: number };
      if (typeof data.points === "number") {
        setUser((prev) => ({ ...prev, points: data.points! }));
      }
    } catch {
      // Abaikan error jaringan sementara
    }
  }, [buildAuthHeaders]);

  // Listener Firebase Auth & Firestore Real-time Points
  useEffect(() => {
    if (!firebaseConfigured || !auth) return;

    let unsubscribePoints: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubscribePoints) {
        unsubscribePoints();
        unsubscribePoints = null;
      }

      if (fbUser) {
        const token = await fbUser.getIdToken();
        setIdToken(token);
        setUser({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName || fbUser.email?.split("@")[0] || "Kreator",
          photoURL: fbUser.photoURL,
          points: INITIAL_FREE_POINTS,
          isGuest: false,
        });

        if (db) {
          unsubscribePoints = onSnapshot(
            doc(db, "users", fbUser.uid),
            (snap) => {
              if (snap.exists()) {
                const pts = snap.data()?.points;
                if (typeof pts === "number") {
                  setUser((prev) => ({ ...prev, points: pts }));
                }
              }
            },
            () => {
              // Fallback ke API jika rules Firestore belum mengizinkan client read
            }
          );
        }
      } else {
        setIdToken(null);
        setUser({
          uid: guestId,
          displayName: "Tamu Demo",
          points: INITIAL_FREE_POINTS,
          isGuest: true,
        });
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribePoints) unsubscribePoints();
    };
  }, [firebaseConfigured, guestId]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!active) return;
      await refreshPoints();
    })();
    return () => {
      active = false;
    };
  }, [refreshPoints]);

  // Fetch daftar lagu
  const fetchSongs = useCallback(async () => {
    try {
      const res = await fetch("/api/music/list", { cache: "no-store" });
      if (!res.ok) {
        const cached = readLocalSongs();
        if (cached.length > 0) {
          setSongs((prev) => (prev.length > 0 ? prev : cached));
        }
        return;
      }
      const data = (await res.json()) as { songs?: Song[] };
      if (Array.isArray(data.songs)) {
        const merged = mergeServerAndLocalSongs(data.songs);
        setSongs(merged);
      }
    } catch {
      const cached = readLocalSongs();
      if (cached.length > 0) {
        setSongs((prev) => (prev.length > 0 ? prev : cached));
      }
    } finally {
      setLoadingSongs(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!active) return;
      await fetchSongs();
    })();
    return () => {
      active = false;
    };
  }, [fetchSongs]);

  // Polling otomatis saat ada lagu berstatus processing
  const hasProcessingSongs = useMemo(
    () => songs.some((s) => s.status === "processing"),
    [songs]
  );

  useEffect(() => {
    if (!hasProcessingSongs) return;
    const interval = setInterval(() => {
      fetchSongs();
    }, 2500);
    return () => clearInterval(interval);
  }, [hasProcessingSongs, fetchSongs]);

  // Auth Actions
  const handleGoogleSignIn = async () => {
    if (!firebaseConfigured || !auth || !googleProvider) {
      setBanner({
        type: "info",
        text: "Mode Guest Demo aktif. Isi variabel NEXT_PUBLIC_FIREBASE_* di .env.local untuk mengaktifkan login Google.",
      });
      return;
    }
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setBanner({
        type: "success",
        text: "Berhasil masuk dengan akun Google!",
      });
    } catch (err) {
      setBanner({
        type: "error",
        text:
          err instanceof Error
            ? `Login dibatalkan atau gagal: ${err.message}`
            : "Gagal masuk dengan Google.",
      });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!auth) return;
    setAuthLoading(true);
    try {
      await signOut(auth);
      setBanner({
        type: "info",
        text: "Anda telah keluar dan kembali ke mode Guest Demo.",
      });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleTopUp = async (amount: number) => {
    setTopUpLoading(true);
    try {
      const res = await fetch("/api/user/points", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ amount }),
      });
      const data = (await res.json()) as { points?: number; error?: string };
      if (!res.ok) throw new Error(data.error || "Gagal top-up poin.");
      if (typeof data.points === "number") {
        setUser((prev) => ({ ...prev, points: data.points! }));
      }
      setBanner({
        type: "success",
        text: `Simulasi Top-Up +${amount} poin berhasil ditambahkan!`,
      });
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal top-up poin.",
      });
    } finally {
      setTopUpLoading(false);
    }
  };

  // Generate Lagu Baru
  const runSingleGeneration = async (
    payload: Omit<CreateSongPayload, "versions"> & {
      versionLabel?: string;
      versionGroupId?: string;
    }
  ): Promise<Song | null> => {
    setBanner(null);
    try {
      const res = await fetch("/api/music/generate", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        song?: Song;
        points?: number;
        simulated?: boolean;
        engine?: string;
        fallbackFromLyria?: boolean;
        error?: string;
        detail?: string;
      };

      if (!res.ok) {
        if (typeof data.points === "number") {
          setUser((prev) => ({ ...prev, points: data.points! }));
        }
        fetchSongs();
        throw new Error(data.error || data.detail || "Gagal membuat lagu.");
      }

      if (typeof data.points === "number") {
        setUser((prev) => ({ ...prev, points: data.points! }));
      }

      if (data.song) {
        setSongs((prev) => {
          const next = [data.song!, ...prev.filter((s) => s.id !== data.song!.id)];
          writeLocalSongs(next);
          return next;
        });
      }

      if (data.song?.status === "completed") {
        setBanner({
          type: "success",
          text: `Lagu "${data.song.title}" selesai dibuat dengan Google Lyria 3 Pro! Siap diputar atau diunduh.`,
        });
      } else {
        setBanner({
          type: "info",
          text: data.simulated
            ? "Lagu sedang dibuat dalam Mode Simulasi Studio (±8 detik)..."
            : data.fallbackFromLyria
            ? "Lyria 3 Pro dialihkan ke fal.ai MiniMax Music! Menunggu hasil audio..."
            : "Permintaan lagu dikirim ke AI Studio! Menunggu hasil audio...",
        });
      }
      return data.song ?? null;
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal membuat lagu.",
      });
      return null;
    }
  };

  // Generate 1 atau 2 versi (A/B); Versi B memakai lirik & style yang sama
  const handleGenerateSong = async (payload: CreateSongPayload) => {
    setIsGenerating(true);
    try {
      const { versions, ...base } = payload;
      if (versions === 2) {
        const first = await runSingleGeneration({
          ...base,
          versionLabel: "Versi A",
        });
        if (!first) return;
        await runSingleGeneration({
          ...base,
          mode: "custom",
          title: first.title,
          lyrics: first.lyrics,
          style: first.style,
          versionLabel: "Versi B",
          versionGroupId: first.id,
        });
      } else {
        await runSingleGeneration(base);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  // Toggle Favorit
  const handleToggleFavorite = async (songId: string) => {
    setSongs((prev) => {
      const next = prev.map((s) => {
        if (s.id !== songId) return s;
        const exists = s.favoritedBy.includes(user.uid);
        return {
          ...s,
          favoritedBy: exists
            ? s.favoritedBy.filter((id) => id !== user.uid)
            : [...s.favoritedBy, user.uid],
        };
      });
      writeLocalSongs(next);
      return next;
    });

    try {
      await fetch("/api/music/favorite", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ songId }),
      });
    } catch {
      fetchSongs();
    }
  };

  // Download Lagu
  const handleDownload = (song: Song) => {
    if (!song.audioUrl) return;
    const isDemo = song.audioUrl.startsWith("/api/demo-audio");
    const downloadUrl = isDemo
      ? `${song.audioUrl}&download=1&title=${encodeURIComponent(song.title)}`
      : song.audioUrl;

    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `${song.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")}.mp3`;
    link.target = "_blank";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  // Hapus Lagu
  const handleDeleteSong = async (songId: string) => {
    const previousSongs = songs;
    setSongs((prev) => prev.filter((s) => s.id !== songId));

    if (currentSongId === songId) {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setCurrentSongId(null);
      setIsPlaying(false);
    }

    try {
      const res = await fetch("/api/music/delete", {
        method: "DELETE",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ songId }),
      });
      if (!res.ok && res.status !== 404) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error || "Gagal menghapus lagu.");
      }
      markSongDeletedLocally(songId);
      setBanner({
        type: "info",
        text: "Lagu berhasil dihapus dari koleksi.",
      });
    } catch (err) {
      setSongs(previousSongs);
      writeLocalSongs(previousSongs);
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal menghapus lagu.",
      });
    }
  };

  // Pilih versi terbaik (A/B): tandai favorit dan opsional hapus versi lainnya
  const getVersionSiblings = useCallback(
    (song: Song) => {
      if (!song.versionLabel) return [];
      const groupKey = song.versionGroupId || song.id;
      return songs.filter(
        (s) =>
          s.id !== song.id &&
          s.versionLabel &&
          (s.versionGroupId || s.id) === groupKey
      );
    },
    [songs]
  );

  const handleChooseBest = async (song: Song) => {
    const siblings = getVersionSiblings(song);
    if (!song.favoritedBy.includes(user.uid)) {
      await handleToggleFavorite(song.id);
    }
    if (siblings.length === 0) return;

    const shouldDelete = window.confirm(
      `"${song.title}" (${song.versionLabel}) dipilih sebagai versi terbaik dan ditambahkan ke Favorit.\n\nHapus versi lainnya dari koleksi?`
    );
    if (shouldDelete) {
      for (const sibling of siblings) {
        await handleDeleteSong(sibling.id);
      }
    } else {
      setBanner({
        type: "success",
        text: `"${song.title}" (${song.versionLabel}) ditandai sebagai versi terbaik.`,
      });
    }
  };

  const handleExtendSong = async (song: Song) => {
    if (extendingSongId) return;
    setExtendingSongId(song.id);
    setBanner({
      type: "info",
      text: `Menjalankan Extend Otomatis untuk "${song.title}" hingga 5–6 menit...`,
    });

    try {
      const res = await fetch("/api/music/extend", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ songId: song.id }),
      });
      const data = (await res.json()) as {
        song?: Song;
        points?: number;
        simulated?: boolean;
        fallbackFromLyria?: boolean;
        error?: string;
      };

      if (!res.ok) {
        if (typeof data.points === "number") {
          setUser((prev) => ({ ...prev, points: data.points! }));
        }
        throw new Error(data.error || "Gagal menjalankan Extend Otomatis.");
      }

      if (typeof data.points === "number") {
        setUser((prev) => ({ ...prev, points: data.points! }));
      }

      if (data.song) {
        setSongs((prev) => {
          const next = prev.map((s) =>
            s.id === data.song!.id ? data.song! : s
          );
          writeLocalSongs(next);
          return next;
        });
      }

      if (data.song?.status === "completed") {
        setBanner({
          type: "success",
          text: `Lagu "${data.song.title}" selesai diperpanjang otomatis menjadi 1 lagu penuh!`,
        });
      } else {
        setBanner({
          type: "info",
          text: data.simulated
            ? `Extend Otomatis "${song.title}" berjalan dalam Mode Simulasi (±6 detik)...`
            : `Extend Otomatis "${song.title}" diproses di latar belakang hingga ≥ 5 menit lalu digabung mulus...`,
        });
      }
    } catch (err) {
      setBanner({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Gagal menjalankan Extend Otomatis.",
      });
    } finally {
      setExtendingSongId(null);
    }
  };

  // Salin Link Lagu (Share)
  const handleShareSong = async (song: Song) => {
    const shareUrl = `${window.location.origin}/?song=${encodeURIComponent(song.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setBanner({
        type: "success",
        text: `Link lagu "${song.title}" berhasil disalin ke clipboard!`,
      });
    } catch {
      setBanner({
        type: "info",
        text: `Salin tautan lagu ini: ${shareUrl}`,
      });
    }
  };

  // Filter Lagu
  const filteredSongs = useMemo(() => {
    return songs.filter((song) => {
      if (activeFilter === "lagu_saya") {
        return song.userId === user.uid;
      }
      if (activeFilter === "favorit") {
        return song.favoritedBy.includes(user.uid);
      }
      if (activeFilter === "instrumental") {
        return song.instrumental;
      }
      return true;
    });
  }, [songs, activeFilter, user.uid]);

  const playableSongs = useMemo(
    () => filteredSongs.filter((s) => s.status === "completed" && s.audioUrl),
    [filteredSongs]
  );

  const currentSong = useMemo(
    () => songs.find((s) => s.id === currentSongId) || null,
    [songs, currentSongId]
  );

  // Audio Controls
  const playSong = useCallback(
    (song: Song) => {
      if (!song.audioUrl || song.status !== "completed") return;
      const audio = audioRef.current;
      if (!audio) return;

      if (currentSongId === song.id) {
        if (isPlaying) {
          audio.pause();
          setIsPlaying(false);
        } else {
          audio.play().catch(() => {});
          setIsPlaying(true);
        }
        return;
      }

      setCurrentSongId(song.id);
      setCurrentTime(0);
      setDuration(0);
      audio.src = song.audioUrl;
      audio.volume = isMuted ? 0 : volume;
      audio.play().catch(() => {});
      setIsPlaying(true);
    },
    [currentSongId, isPlaying, isMuted, volume]
  );

  const handlePrev = useCallback(() => {
    if (playableSongs.length === 0) return;
    const idx = playableSongs.findIndex((s) => s.id === currentSongId);
    const prevIdx = idx <= 0 ? playableSongs.length - 1 : idx - 1;
    playSong(playableSongs[prevIdx]);
  }, [playableSongs, currentSongId, playSong]);

  const handleNext = useCallback(() => {
    if (playableSongs.length === 0) return;
    const idx = playableSongs.findIndex((s) => s.id === currentSongId);
    const nextIdx = idx === -1 || idx >= playableSongs.length - 1 ? 0 : idx + 1;
    playSong(playableSongs[nextIdx]);
  }, [playableSongs, currentSongId, playSong]);

  const handleSeek = (time: number) => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = time;
    setCurrentTime(time);
  };

  const handleVolumeChange = (nextVol: number) => {
    setVolume(nextVol);
    setIsMuted(nextVol === 0);
    if (audioRef.current) {
      audioRef.current.volume = nextVol;
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (audioRef.current) {
      audioRef.current.volume = nextMuted ? 0 : volume;
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100">
      <Header
        user={user}
        authLoading={authLoading}
        topUpLoading={topUpLoading}
        firebaseConfigured={firebaseConfigured}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        onTopUp={handleTopUp}
      />

      {/* Hidden HTML5 Audio Element */}
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const realDur = e.currentTarget.duration;
          if (Number.isFinite(realDur) && realDur > 0) {
            setDuration(realDur);
            if (currentSongId) {
              setSongs((prev) =>
                prev.map((s) =>
                  s.id === currentSongId ? { ...s, duration: realDur } : s
                )
              );
            }
          }
        }}
        onEnded={handleNext}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      <main
        className={`mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-4 sm:px-6 lg:flex-row lg:items-start ${
          currentSong ? "pb-32" : "pb-12"
        }`}
      >
        {/* Panel Kiri: Create Studio */}
        <CreateStudioPanel
          buildAuthHeaders={buildAuthHeaders}
          isGenerating={isGenerating}
          points={user.points}
          onGenerateSong={handleGenerateSong}
        />

        {/* Area Tengah/Kanan: Koleksi Lagu & Antrean */}
        <section className="flex min-w-0 flex-1 flex-col gap-4">
          {banner && (
            <div
              className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm ${
                banner.type === "error"
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                  : banner.type === "success"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : "border-purple-500/40 bg-purple-500/10 text-purple-200"
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="text-xs opacity-70 hover:opacity-100"
              >
                Tutup
              </button>
            </div>
          )}

          {/* Header Koleksi & Filter Tabs */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-zinc-800/80 bg-[#18181b]/70 p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <ListMusic className="h-5 w-5 text-amber-400" />
              <div>
                <h1 className="text-base font-bold text-zinc-100">
                  Koleksi Lagu & Antrean
                </h1>
                <p className="text-xs text-zinc-400">
                  {filteredSongs.length} trek tersedia di studio
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {FILTER_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    activeFilter === tab.id
                      ? "bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow"
                      : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={fetchSongs}
                title="Segarkan daftar lagu"
                className="ml-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Daftar Lagu */}
          {loadingSongs ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 animate-pulse rounded-2xl border border-zinc-800/60 bg-[#18181b]/70"
                />
              ))}
            </div>
          ) : filteredSongs.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-[#18181b]/40 px-6 py-16 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-900 text-pink-400">
                <Disc3 className="h-7 w-7" />
              </div>
              <h3 className="text-sm font-semibold text-zinc-200">
                Belum ada lagu di kategori ini
              </h3>
              <p className="mt-1 max-w-sm text-xs text-zinc-500">
                Gunakan panel Create Studio di sebelah kiri untuk menciptakan
                lagu AI pertamamu dengan lirik dan aransemen instan.
              </p>
              <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-purple-500/30 bg-purple-500/10 px-3 py-1 text-xs text-purple-300">
                <Sparkles className="h-3.5 w-3.5" />
                Gratis 50 poin untuk akun baru & Guest Demo
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSongs.map((song) => (
                <SongCard
                  key={song.id}
                  song={song}
                  isCurrentTrack={currentSongId === song.id}
                  isPlaying={currentSongId === song.id && isPlaying}
                  isFavorited={song.favoritedBy.includes(user.uid)}
                  onPlayToggle={playSong}
                  onOpenLyrics={setLyricsSong}
                  onExtend={handleExtendSong}
                  isExtending={extendingSongId === song.id}
                  canChooseBest={
                    song.status === "completed" &&
                    getVersionSiblings(song).some((s) => s.status === "completed")
                  }
                  onChooseBest={handleChooseBest}
                  onToggleFavorite={handleToggleFavorite}
                  onDelete={handleDeleteSong}
                  onDownload={handleDownload}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Modal Lihat Lirik */}
      <LyricsModal song={lyricsSong} onClose={() => setLyricsSong(null)} />

      {/* Bottom Persistent Audio Player */}
      <BottomAudioPlayer
        song={currentSong}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        isMuted={isMuted}
        onPlayPause={() => currentSong && playSong(currentSong)}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
        onOpenLyrics={setLyricsSong}
        onDownload={handleDownload}
        onShare={handleShareSong}
      />
    </div>
  );
}
