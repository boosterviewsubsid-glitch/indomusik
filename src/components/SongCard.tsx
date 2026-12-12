"use client";

import { useState } from "react";
import {
  AlertCircle,
  Clock,
  Crown,
  Disc3,
  Download,
  FastForward,
  FileText,
  Heart,
  Loader2,
  Pause,
  Play,
  Trash2,
  Trophy,
} from "lucide-react";
import type { Song } from "@/types/music";

interface SongCardProps {
  song: Song;
  isCurrentTrack: boolean;
  isPlaying: boolean;
  isFavorited: boolean;
  onPlayToggle: (song: Song) => void;
  onOpenLyrics: (song: Song) => void;
  onExtend: (song: Song) => void;
  isExtending?: boolean;
  canChooseBest?: boolean;
  onChooseBest?: (song: Song) => void;
  onToggleFavorite: (songId: string) => void;
  onDelete: (songId: string) => void;
  onDownload: (song: Song) => void;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "--:--";
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export function SongCard({
  song,
  isCurrentTrack,
  isPlaying,
  isFavorited,
  onPlayToggle,
  onOpenLyrics,
  onExtend,
  isExtending,
  canChooseBest,
  onChooseBest,
  onToggleFavorite,
  onDelete,
  onDownload,
}: SongCardProps) {
  const [detectedDuration, setDetectedDuration] = useState<number | null>(null);
  const isProcessing = song.status === "processing";
  const isFailed = song.status === "failed";
  const isReady = song.status === "completed" && Boolean(song.audioUrl);
  const resolvedDuration = detectedDuration ?? (song.duration > 0 ? song.duration : 0);

  return (
    <div
      className={`group relative flex flex-col gap-4 rounded-2xl border p-4 transition-all sm:flex-row sm:items-center ${
        isCurrentTrack
          ? "border-pink-500/50 bg-[#18181b] shadow-lg shadow-pink-500/10"
          : "border-zinc-800/80 bg-[#18181b]/90 hover:border-zinc-700 hover:bg-[#18181b]"
      }`}
    >
      {/* Pembaca metadata durasi asli file MP3/WAV */}
      {isReady && song.audioUrl && (
        <audio
          preload="metadata"
          src={song.audioUrl}
          onLoadedMetadata={(e) => {
            const realDur = e.currentTarget.duration;
            if (Number.isFinite(realDur) && realDur > 0) {
              setDetectedDuration(realDur);
            }
          }}
          className="hidden"
        />
      )}
      {/* Thumbnail Cover Visual Otomatis */}
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl shadow-md">
        <div
          className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${song.coverGradient}`}
        >
          <Disc3
            className={`h-9 w-9 text-white/85 ${
              isCurrentTrack && isPlaying ? "animate-spin" : ""
            }`}
            style={{ animationDuration: "4s" }}
          />
        </div>

        {/* Overlay Play / Processing */}
        {isProcessing ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/65 backdrop-blur-[2px]">
            <div className="flex h-5 items-end gap-0.5">
              <span className="animate-eq-1 h-4 w-1 rounded-full bg-pink-400" />
              <span className="animate-eq-2 h-4 w-1 rounded-full bg-purple-400" />
              <span className="animate-eq-3 h-4 w-1 rounded-full bg-amber-400" />
              <span className="animate-eq-4 h-4 w-1 rounded-full bg-pink-300" />
            </div>
            <span className="text-[9px] font-semibold uppercase tracking-wider text-zinc-200">
              AI Proses
            </span>
          </div>
        ) : isReady ? (
          <button
            type="button"
            onClick={() => onPlayToggle(song)}
            aria-label={
              isCurrentTrack && isPlaying ? "Jeda lagu" : "Putar lagu"
            }
            className={`absolute inset-0 flex items-center justify-center bg-black/45 transition-opacity ${
              isCurrentTrack
                ? "opacity-100"
                : "opacity-0 group-hover:opacity-100"
            }`}
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-zinc-950 shadow-lg transition hover:scale-105">
              {isCurrentTrack && isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              )}
            </div>
          </button>
        ) : null}
      </div>

      {/* Info Lagu */}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="truncate text-sm font-semibold text-zinc-100 sm:text-base">
            {song.title}
          </h3>
          {song.quality === "pro" && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
              <Crown className="h-2.5 w-2.5" />
              Pro Studio
            </span>
          )}
          {song.versionLabel && (
            <span className="rounded-full border border-pink-500/30 bg-pink-500/15 px-2 py-0.5 text-[10px] font-semibold text-pink-300">
              {song.versionLabel}
            </span>
          )}
          {song.parentSongTitle && (
            <span className="inline-flex items-center gap-1 rounded-full border border-purple-500/30 bg-purple-500/15 px-2 py-0.5 text-[10px] font-medium text-purple-300">
              <FastForward className="h-2.5 w-2.5" />
              Lanjutan
            </span>
          )}
          {song.instrumental && (
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
              Instrumental
            </span>
          )}
          {isProcessing && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              {song.targetDuration === "extended_5m"
                ? (song.extendedStage ?? 1) >= 2
                  ? `Auto-extend bagian ${song.extendedStage} (menuju ≥ 5 menit)...`
                  : "Meracik bagian 1 (Full Extended 5–6 menit)..."
                : "Sedang meracik melodi & vokal AI..."}
            </span>
          )}
          {isFailed && (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-300">
              <AlertCircle className="h-2.5 w-2.5" />
              Gagal (Poin Dikembalikan)
            </span>
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap gap-1">
          {song.style
            .split(",")
            .map((t) => t.trim())
            .filter((t) => t && t.length <= 28)
            .slice(0, 5)
            .map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-zinc-800/80 px-2 py-0.5 text-[10px] text-zinc-300"
              >
                {tag}
              </span>
            ))}
        </div>
        {isFailed && song.errorMessage && (
          <p className="mt-1 line-clamp-2 text-[11px] text-rose-400">
            {song.errorMessage}
          </p>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {isProcessing ? (
              <span className="text-amber-300/90">Durasi otomatis...</span>
            ) : isReady && resolvedDuration > 0 ? (
              <span className="font-mono text-zinc-300">
                {formatDuration(resolvedDuration)}
              </span>
            ) : (
              <span>--:--</span>
            )}
          </span>
          <span>•</span>
          <span className="truncate">{song.userName || "Kreator"}</span>
        </div>
      </div>

      {/* Aksi Lagu */}
      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
        {isReady && (
          <button
            type="button"
            onClick={() => onPlayToggle(song)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              isCurrentTrack && isPlaying
                ? "bg-pink-500/20 text-pink-300 border border-pink-500/40"
                : "bg-zinc-800 text-zinc-100 hover:bg-zinc-700"
            }`}
          >
            {isCurrentTrack && isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                <span>Jeda</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>Putar</span>
              </>
            )}
          </button>
        )}

        {isReady && canChooseBest && onChooseBest && (
          <button
            type="button"
            onClick={() => onChooseBest(song)}
            title="Pilih sebagai versi terbaik"
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20"
          >
            <Trophy className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Pilih Terbaik</span>
          </button>
        )}

        {isReady && resolvedDuration < 300 && (
          <button
            type="button"
            disabled={isExtending}
            onClick={() => onExtend(song)}
            title="Extend otomatis hingga 5–6 menit tanpa input manual"
            className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs font-medium text-purple-200 transition hover:border-purple-400/60 hover:bg-purple-500/20 disabled:cursor-wait disabled:opacity-60"
          >
            {isExtending ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span className="hidden sm:inline">Auto-Extend...</span>
              </>
            ) : (
              <>
                <FastForward className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Extend Otomatis</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenLyrics(song)}
          title="Lihat Lirik"
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
        >
          <FileText className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Lirik</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleFavorite(song.id)}
          title={isFavorited ? "Hapus dari Favorit" : "Tambah ke Favorit"}
          className={`rounded-xl border p-2 transition ${
            isFavorited
              ? "border-pink-500/40 bg-pink-500/15 text-pink-400"
              : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-pink-300"
          }`}
        >
          <Heart className={`h-4 w-4 ${isFavorited ? "fill-current" : ""}`} />
        </button>

        <button
          type="button"
          disabled={!isReady}
          onClick={() => onDownload(song)}
          title="Download MP3"
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-amber-500/40 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden md:inline">MP3</span>
        </button>

        <button
          type="button"
          onClick={() => onDelete(song.id)}
          title="Hapus Lagu"
          aria-label="Hapus Lagu"
          className="rounded-xl border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-rose-500/40 hover:text-rose-400"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
