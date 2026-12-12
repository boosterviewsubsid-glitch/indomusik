"use client";

import { useState } from "react";
import {
  Disc3,
  Loader2,
  MicOff,
  Sliders,
  Sparkles,
  Wand2,
} from "lucide-react";
import { GENERATION_COST_POINTS, MUSIC_STYLE_TAGS } from "@/types/music";

export interface CreateSongPayload {
  mode: "simple" | "custom";
  prompt: string;
  title: string;
  lyrics: string;
  style: string;
  instrumental: boolean;
}

interface CreateStudioPanelProps {
  isGenerating: boolean;
  points: number;
  onGenerateSong: (payload: CreateSongPayload) => Promise<void>;
}

export function CreateStudioPanel({
  isGenerating,
  points,
  onGenerateSong,
}: CreateStudioPanelProps) {
  const [mode, setMode] = useState<"simple" | "custom">("simple");
  const [prompt, setPrompt] = useState("");
  const [title, setTitle] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [style, setStyle] = useState("");
  const [instrumental, setInstrumental] = useState(false);
  const [isGeneratingLyrics, setIsGeneratingLyrics] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleAutoLyrics = async () => {
    setLocalError(null);
    setIsGeneratingLyrics(true);
    try {
      const seedPrompt =
        prompt.trim() ||
        title.trim() ||
        style.trim() ||
        "Lagu pop Indonesia yang menyentuh hati tentang senja dan harapan";

      const res = await fetch("/api/lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: seedPrompt,
          style: style.trim(),
          instrumental,
        }),
      });

      const data = (await res.json()) as {
        title?: string;
        stylePrompt?: string;
        style_of_music?: string;
        lyrics?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Gagal membuat lirik otomatis.");
      }

      const resolvedStyle = data.stylePrompt || data.style_of_music;
      if (data.title && !title.trim()) setTitle(data.title);
      if (resolvedStyle && !style.trim()) setStyle(resolvedStyle);
      if (typeof data.lyrics === "string" && !instrumental) {
        setLyrics(data.lyrics);
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Gagal membuat lirik otomatis."
      );
    } finally {
      setIsGeneratingLyrics(false);
    }
  };

  const handleStyleTagClick = (tag: string) => {
    const current = style
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (current.includes(tag)) {
      setStyle(current.filter((item) => item !== tag).join(", "));
    } else {
      setStyle([...current, tag].join(", "));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (mode === "simple" && !prompt.trim()) {
      setLocalError("Tuliskan deskripsi ide lagu Anda terlebih dahulu.");
      return;
    }

    if (mode === "custom" && !instrumental && !lyrics.trim()) {
      setLocalError(
        "Isi kolom lirik atau klik 'Buat Lirik Otomatis (AI)', atau aktifkan Instrumental."
      );
      return;
    }

    if (points < GENERATION_COST_POINTS) {
      setLocalError(
        `Saldo poin Anda (${points}) tidak cukup. Gunakan tombol Top Up di atas.`
      );
      return;
    }

    await onGenerateSong({
      mode,
      prompt: prompt.trim(),
      title: title.trim(),
      lyrics: lyrics.trim(),
      style: style.trim(),
      instrumental,
    });
  };

  return (
    <aside className="w-full shrink-0 lg:w-[400px] xl:w-[430px]">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-zinc-800/90 bg-[#18181b] p-5 shadow-2xl"
      >
        {/* Header & Mode Toggle */}
        <div className="mb-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-pink-400" />
            <h2 className="text-base font-semibold text-zinc-100">
              Create Studio
            </h2>
          </div>

          <div className="flex rounded-xl border border-zinc-800 bg-[#09090b] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("simple");
                setLocalError(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === "simple"
                  ? "bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Simple Mode
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("custom");
                setLocalError(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === "custom"
                  ? "bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Custom Mode
            </button>
          </div>
        </div>

        {/* Simple Mode */}
        {mode === "simple" ? (
          <div className="space-y-4">
            <div>
              <label className="mb-2 block text-xs font-medium text-zinc-300">
                Deskripsi Ide Lagu
              </label>
              <textarea
                rows={5}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Contoh: Lagu pop akustik tentang senja di Jakarta setelah hujan, bernuansa hangat dan penuh harapan..."
                className="w-full resize-none rounded-xl border border-zinc-800 bg-[#09090b] p-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
              />
            </div>

            {/* Sakelar Instrumental */}
            <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-[#09090b]/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <MicOff className="h-4 w-4 text-zinc-400" />
                <div>
                  <p className="text-xs font-medium text-zinc-200">
                    Instrumental
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Tanpa vokal, hanya musik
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
          </div>
        ) : (
          /* Custom Mode */
          <div className="space-y-4">
            {/* Sakelar Instrumental */}
            <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-[#09090b]/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <MicOff className="h-4 w-4 text-zinc-400" />
                <div>
                  <p className="text-xs font-medium text-zinc-200">
                    Instrumental
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Sembunyikan lirik & buat musik murni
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

            {/* Kolom Lirik (Disembunyikan jika Instrumental aktif) */}
            {!instrumental && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-zinc-300">
                    Lirik Lagu
                  </label>
                  <button
                    type="button"
                    disabled={isGeneratingLyrics}
                    onClick={handleAutoLyrics}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2.5 py-1 text-[11px] font-semibold text-purple-300 transition hover:bg-purple-500/25 disabled:opacity-50"
                  >
                    {isGeneratingLyrics ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Wand2 className="h-3 w-3" />
                    )}
                    Buat Lirik Otomatis (AI)
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={lyrics}
                  onChange={(e) => setLyrics(e.target.value)}
                  placeholder={`[Verse 1]\nTulis lirik Anda di sini...\n\n[Chorus]\nAtau klik "Buat Lirik Otomatis (AI)" di atas`}
                  className="w-full resize-y rounded-xl border border-zinc-800 bg-[#09090b] p-3 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
                />
              </div>
            )}

            {/* Style of Music + Tag Cepat */}
            <div>
              <label className="mb-2 block text-xs font-medium text-zinc-300">
                Style of Music
              </label>
              <input
                type="text"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                placeholder="Contoh: Pop Indonesia, Akustik Hangat, 105 BPM"
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {MUSIC_STYLE_TAGS.map((tag) => {
                  const active = style
                    .split(",")
                    .map((s) => s.trim())
                    .includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleStyleTagClick(tag)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                        active
                          ? "border-pink-500/60 bg-pink-500/20 text-pink-200"
                          : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Judul Lagu */}
            <div>
              <label className="mb-2 block text-xs font-medium text-zinc-300">
                Judul Lagu
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Masukkan judul lagu..."
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
              />
            </div>
          </div>
        )}

        {localError && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
            {localError}
          </div>
        )}

        {/* Tombol Submit */}
        <button
          type="submit"
          disabled={isGenerating}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-amber-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-pink-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isGenerating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Memproses Studio AI...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>Buat Lagu ({GENERATION_COST_POINTS} Poin)</span>
            </>
          )}
        </button>

        <p className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
          <Disc3 className="h-3 w-3" />
          Audio tersimpan otomatis & siap diputar atau diunduh
        </p>
      </form>
    </aside>
  );
}
