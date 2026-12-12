"use client";

import { Disc3, Music, X } from "lucide-react";
import type { Song } from "@/types/music";

interface LyricsModalProps {
  song: Song | null;
  onClose: () => void;
}

export function LyricsModal({ song, onClose }: LyricsModalProps) {
  if (!song) return null;

  const lines = (song.lyrics || "").split("\n");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#18181b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 p-4 sm:p-5">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${song.coverGradient}`}
            >
              <Disc3 className="h-6 w-6 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-base font-bold text-zinc-100">
                {song.title}
              </h3>
              <p className="truncate text-xs text-zinc-400">{song.style}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:text-white"
            aria-label="Tutup modal lirik"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body Lirik */}
        <div className="overflow-y-auto p-5 sm:p-6">
          {song.instrumental || !song.lyrics.trim() ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-400">
                <Music className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-zinc-200">
                Trek Instrumental
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Lagu ini dibuat tanpa vokal dan lirik.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5 text-sm leading-relaxed text-zinc-200">
              {lines.map((line, index) => {
                const trimmed = line.trim();
                const isTag = /^\[.*\]$/.test(trimmed);
                if (!trimmed) {
                  return <div key={index} className="h-3" />;
                }
                if (isTag) {
                  return (
                    <p
                      key={index}
                      className="pt-2 text-xs font-bold uppercase tracking-wider text-pink-400"
                    >
                      {trimmed}
                    </p>
                  );
                }
                return (
                  <p key={index} className="text-zinc-200">
                    {line}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
