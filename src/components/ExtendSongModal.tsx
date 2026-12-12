"use client";

import { useState } from "react";
import {
  Crown,
  Disc3,
  FastForward,
  Link2,
  Loader2,
  MicOff,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { QUALITY_CONFIG, type Song } from "@/types/music";
import { formatDuration } from "@/components/SongCard";
import type { CreateSongPayload } from "@/components/CreateStudioPanel";

interface ExtendSongModalProps {
  parentSong: Song;
  points: number;
  isGenerating: boolean;
  onClose: () => void;
  onSubmitExtend: (payload: CreateSongPayload) => Promise<void>;
}

function stripExtendedPrefix(title: string): string {
  return title
    .replace(/^\[Part \d+ \/ Extended\]\s*/i, "")
    .replace(/\s*\(Lanjutan.*\)$/i, "")
    .trim();
}

function buildContinuationLyricsDraft(song: Song): string {
  if (song.instrumental) {
    return `[Instrumental Break]

[Development - Rising Melody]

[Solo Section - Expressive Lead]

[Climax Theme - Full Band]

[Extended Outro - Long Fade Out]`;
  }

  return `[Instrumental Break]

[Verse 2]
Tulis bait lanjutan cerita lagu di sini...

[Bridge]
Bangun emosi menuju puncak lagu...

[Chorus]
Ulangi bagian reff dengan energi penuh...

[Outro - Long Fade Out]
Melodi perlahan memudar...`;
}

export function ExtendSongModal({
  parentSong,
  points,
  isGenerating,
  onClose,
  onSubmitExtend,
}: ExtendSongModalProps) {
  const [baseTitle, setBaseTitle] = useState(() =>
    stripExtendedPrefix(parentSong.title)
  );
  const [style, setStyle] = useState(() => parentSong.style);
  const [instrumental, setInstrumental] = useState(
    () => parentSong.instrumental
  );
  const [lyrics, setLyrics] = useState(() =>
    buildContinuationLyricsDraft(parentSong)
  );
  const [isGeneratingLyrics, setIsGeneratingLyrics] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const extendCost = QUALITY_CONFIG.pro.costPoints;

  const handleAutoContinueLyrics = async () => {
    setLocalError(null);
    setIsGeneratingLyrics(true);
    try {
      const res = await fetch("/api/lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: `Lanjutkan melodi dan cerita dari lagu "${parentSong.title}"`,
          style: style.trim(),
          instrumental,
          targetDuration: "standard",
          extendFrom: {
            title: parentSong.title,
            style: parentSong.style,
            lyrics: parentSong.lyrics,
          },
        }),
      });

      const data = (await res.json()) as {
        lyrics?: string;
        stylePrompt?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Gagal membuat lirik lanjutan.");
      }

      if (typeof data.lyrics === "string" && data.lyrics.trim()) {
        setLyrics(data.lyrics);
      }
      if (data.stylePrompt && !style.trim()) {
        setStyle(data.stylePrompt);
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Gagal membuat lirik lanjutan."
      );
    } finally {
      setIsGeneratingLyrics(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!instrumental && !lyrics.trim()) {
      setLocalError(
        "Isi lirik lanjutan atau klik 'AI Lanjutkan Lirik', atau aktifkan mode Instrumental."
      );
      return;
    }

    if (points < extendCost) {
      setLocalError(
        `Saldo poin Anda (${points}) tidak mencukupi. Dibutuhkan ${extendCost} poin untuk melanjutkan lagu.`
      );
      return;
    }

    await onSubmitExtend({
      mode: "custom",
      quality: "pro",
      targetDuration: "extended_5m",
      vocalGender: instrumental ? "auto" : parentSong.vocalGender || "auto",
      prompt: `Lanjutan dari ${parentSong.title}`,
      title: baseTitle.trim() || stripExtendedPrefix(parentSong.title),
      lyrics: lyrics.trim(),
      style: style.trim() || parentSong.style,
      instrumental,
      excludeStyles: parentSong.excludeStyles || "",
      weirdness: parentSong.weirdness ?? 50,
      styleInfluence: parentSong.styleInfluence ?? 50,
      versions: 1,
      parentSongId: parentSong.id,
      parentSongTitle: parentSong.title,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#18181b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Modal */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 via-pink-600 to-amber-500 text-white">
              <FastForward className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-100">
                Lanjutkan Lagu (Extend)
              </h2>
              <p className="text-xs text-zinc-400">
                Melanjutkan melodi, tempo, &amp; warna vokal dari lagu induk
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal extend"
            className="rounded-xl border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
          {/* Kartu Lagu Induk + Referensi Audio */}
          <div className="rounded-xl border border-purple-500/30 bg-[#09090b] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-purple-300">
                <Link2 className="h-3.5 w-3.5" />
                Lagu Induk (Referensi Audio)
              </span>
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  <Crown className="h-2.5 w-2.5" />
                  {QUALITY_CONFIG.pro.modelId}
                </span>
                {parentSong.duration > 0 && (
                  <span className="font-mono text-[11px] text-zinc-400">
                    {formatDuration(parentSong.duration)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${parentSong.coverGradient}`}
              >
                <Disc3 className="h-6 w-6 text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-zinc-100">
                  {parentSong.title}
                </p>
                <p className="truncate text-xs text-zinc-400">
                  {parentSong.style}
                </p>
              </div>
            </div>

            {parentSong.audioUrl && (
              <audio
                controls
                preload="metadata"
                src={parentSong.audioUrl}
                className="mt-3 h-9 w-full accent-pink-500"
              />
            )}
          </div>

          {/* Judul Hasil Extend */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Judul Lagu Lanjutan (akan ditandai{" "}
              <span className="text-amber-300">[Part 2 / Extended]</span>)
            </label>
            <input
              type="text"
              value={baseTitle}
              onChange={(e) => setBaseTitle(e.target.value)}
              placeholder="Judul lagu..."
              className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none"
            />
          </div>

          {/* Style */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Sound / Gaya Musik (dipertahankan dari lagu induk)
            </label>
            <input
              type="text"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-pink-500/60 focus:outline-none"
            />
          </div>

          {/* Sakelar Instrumental */}
          <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-[#09090b]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <MicOff className="h-4 w-4 text-zinc-400" />
              <div>
                <p className="text-xs font-medium text-zinc-200">
                  Lanjutan Instrumental
                </p>
                <p className="text-[11px] text-zinc-500">
                  Tanpa vokal, teruskan aransemen &amp; solo musik
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={instrumental}
              onClick={() => setInstrumental((v) => !v)}
              className={`relative h-6 w-11 rounded-full transition-colors ${
                instrumental
                  ? "bg-gradient-to-r from-purple-500 to-pink-500"
                  : "bg-zinc-700"
              }`}
            >
              <span
                className={`block h-4 w-4 translate-y-1 rounded-full bg-white transition-transform ${
                  instrumental ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          {/* Lirik Lanjutan */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-zinc-300">
                Lirik Lanjutan ([Verse 2] / [Bridge] / [Outro])
              </label>
              <button
                type="button"
                disabled={isGeneratingLyrics}
                onClick={handleAutoContinueLyrics}
                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2.5 py-1 text-[11px] font-semibold text-purple-300 transition hover:bg-purple-500/25 disabled:opacity-50"
              >
                {isGeneratingLyrics ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Wand2 className="h-3 w-3" />
                )}
                AI Lanjutkan Lirik
              </button>
            </div>
            <textarea
              rows={8}
              maxLength={3500}
              value={lyrics}
              onChange={(e) => setLyrics(e.target.value)}
              placeholder={`[Verse 2]\n...\n\n[Bridge]\n...\n\n[Outro - Long Fade Out]`}
              className="w-full resize-y rounded-xl border border-zinc-800 bg-[#09090b] p-3 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none"
            />
          </div>

          {localError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {localError}
            </div>
          )}

          {/* Tombol Aksi */}
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-300 transition hover:text-white"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isGenerating}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-amber-500 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-pink-500/20 transition hover:brightness-110 disabled:opacity-60"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Memproses Lanjutan...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>
                    Buat [Part 2 / Extended] ({extendCost} Poin)
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
