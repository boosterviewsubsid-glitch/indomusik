"use client";

import { useMemo } from "react";
import {
  Disc3,
  Download,
  FileText,
  Pause,
  Play,
  Share2,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { Song } from "@/types/music";
import { formatDuration } from "@/components/SongCard";

interface BottomAudioPlayerProps {
  song: Song | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onOpenLyrics: (song: Song) => void;
  onDownload: (song: Song) => void;
  onShare: (song: Song) => void;
}

export function BottomAudioPlayer({
  song,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  onPlayPause,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onOpenLyrics,
  onDownload,
  onShare,
}: BottomAudioPlayerProps) {
  const safeDuration = useMemo(
    () => (duration > 0 ? duration : song?.duration && song.duration > 0 ? song.duration : 0),
    [duration, song?.duration]
  );

  if (!song) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-zinc-800/90 bg-[#09090b]/95 px-4 py-3 shadow-2xl backdrop-blur-xl sm:px-6">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-5">
        {/* Kiri: Thumbnail & Info Lagu */}
        <div className="flex min-w-0 items-center justify-between gap-3 md:w-64">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${song.coverGradient} shadow`}
            >
              <Disc3
                className={`h-6 w-6 text-white ${isPlaying ? "animate-spin" : ""}`}
                style={{ animationDuration: "4s" }}
              />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-zinc-100">
                {song.title}
              </p>
              <p className="truncate text-xs text-zinc-400">{song.style}</p>
            </div>
          </div>

          {/* Aksi cepat di layar mobile */}
          <div className="flex items-center gap-1 md:hidden">
            <button
              type="button"
              onClick={() => onOpenLyrics(song)}
              title="Lihat Lirik Cepat"
              className="rounded-lg border border-zinc-800 bg-[#18181b] p-2 text-zinc-300 hover:text-white"
            >
              <FileText className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onShare(song)}
              title="Salin Link Lagu"
              className="rounded-lg border border-zinc-800 bg-[#18181b] p-2 text-zinc-300 hover:text-white"
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDownload(song)}
              title="Download MP3"
              className="rounded-lg border border-zinc-800 bg-[#18181b] p-2 text-zinc-300 hover:text-amber-300"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Tengah: Kontrol Pemutaran & Seek Bar Slider Interaktif */}
        <div className="flex flex-1 flex-col items-center gap-1.5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onPrev}
              aria-label="Lagu sebelumnya"
              className="rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
            >
              <SkipBack className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onPlayPause}
              aria-label={isPlaying ? "Jeda" : "Putar"}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-r from-purple-500 via-pink-500 to-amber-500 text-white shadow-lg shadow-pink-500/20 transition hover:scale-105"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Lagu berikutnya"
              className="rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>

          <div className="flex w-full max-w-xl items-center gap-2.5">
            <span className="w-11 text-right font-mono text-[11px] text-zinc-400">
              {formatDuration(currentTime)}
            </span>

            <input
              type="range"
              min={0}
              max={safeDuration > 0 ? safeDuration : 1}
              step={0.1}
              disabled={safeDuration <= 0}
              value={safeDuration > 0 ? Math.min(currentTime, safeDuration) : 0}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Seek bar pemutaran lagu"
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-800 accent-pink-500 disabled:cursor-default"
            />

            <span className="w-11 font-mono text-[11px] text-zinc-400">
              {safeDuration > 0 ? formatDuration(safeDuration) : "--:--"}
            </span>
          </div>
        </div>

        {/* Kanan: Volume, Lirik Cepat, Share & Download */}
        <div className="hidden items-center justify-end gap-2 md:flex">
          <div className="mr-1 flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? "Bunyikan suara" : "Bisukan suara"}
              className="text-zinc-400 transition hover:text-white"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Kontrol volume"
              className="h-1.5 w-20 cursor-pointer accent-pink-500"
            />
          </div>

          <button
            type="button"
            onClick={() => onOpenLyrics(song)}
            title="Popup Lirik Cepat"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-[#18181b] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-purple-500/50 hover:text-purple-300"
          >
            <FileText className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Lirik</span>
          </button>

          <button
            type="button"
            onClick={() => onShare(song)}
            title="Salin Link Lagu (Share)"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-[#18181b] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-pink-500/50 hover:text-pink-300"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Bagikan</span>
          </button>

          <button
            type="button"
            onClick={() => onDownload(song)}
            title="Download MP3"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-[#18181b] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-amber-500/50 hover:text-amber-300"
          >
            <Download className="h-3.5 w-3.5" />
            <span>MP3</span>
          </button>
        </div>
      </div>
    </div>
  );
}
