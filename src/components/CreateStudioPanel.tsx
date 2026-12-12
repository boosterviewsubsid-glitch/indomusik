"use client";

import { useRef, useState } from "react";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import {
  AudioLines,
  ChevronDown,
  Crown,
  Disc3,
  FastForward,
  Loader2,
  Mic,
  MicOff,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { storage } from "@/lib/firebase-client";
import {
  ensureSongStructure,
  upgradeLyricsToExtended5m,
} from "@/lib/lyrics-structure";
import {
  DURATION_CONFIG,
  MUSIC_STYLE_TAGS,
  QUALITY_CONFIG,
  VOCAL_GENDER_OPTIONS,
  type MusicQuality,
  type Song,
  type TargetDuration,
  type VocalGender,
} from "@/types/music";

export interface CreateSongPayload {
  mode: "simple" | "custom";
  quality: MusicQuality;
  targetDuration: TargetDuration;
  vocalGender?: VocalGender;
  referenceAudioUrl?: string;
  prompt: string;
  title: string;
  lyrics: string;
  style: string;
  instrumental: boolean;
  excludeStyles: string;
  weirdness: number;
  styleInfluence: number;
  versions: 1 | 2;
  parentSongId?: string;
  parentSongTitle?: string;
}

interface CreateStudioPanelProps {
  userId: string;
  buildAuthHeaders?: () => Record<string, string>;
  isGenerating: boolean;
  points: number;
  extendTarget: Song | null;
  onCancelExtend: () => void;
  onGenerateSong: (payload: CreateSongPayload) => Promise<void>;
}

function buildExtensionLyricsDraft(song: Song): string {
  if (song.instrumental) return "";
  const lines = (song.lyrics || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const tailSnippet = lines.slice(-3).join("\n");

  return `[Instrumental Break - Smooth Transition]
${tailSnippet ? `\n// Referensi bagian akhir sebelumnya:\n// ${tailSnippet.replace(/\n/g, "\n// ")}\n` : ""}
[Verse 2 - Warm Vocals]
Tulis lanjutan cerita lagu di sini...

[Bridge - Emotional Climax]
Atau klik "Buat Lirik Otomatis (AI)" untuk melanjutkan lirik otomatis

[Outro - Fade Out]
Melodi perlahan memudar...`;
}

export function CreateStudioPanel({
  userId,
  buildAuthHeaders,
  isGenerating,
  points,
  extendTarget,
  onCancelExtend,
  onGenerateSong,
}: CreateStudioPanelProps) {
  const [mode, setMode] = useState<"simple" | "custom">(
    extendTarget ? "custom" : "simple"
  );
  const [quality, setQuality] = useState<MusicQuality>(
    extendTarget?.quality || "standard"
  );
  const [prompt, setPrompt] = useState("");
  const [targetDuration, setTargetDuration] =
    useState<TargetDuration>("standard");
  const [title, setTitle] = useState(() => {
    if (!extendTarget) return "";
    const base = extendTarget.title.replace(/\s*\(Lanjutan.*\)$/i, "").trim();
    return `${base} (Lanjutan)`;
  });
  const [lyrics, setLyrics] = useState(() =>
    extendTarget ? buildExtensionLyricsDraft(extendTarget) : ""
  );
  const [style, setStyle] = useState(() => extendTarget?.style || "");
  const [instrumental, setInstrumental] = useState(
    () => extendTarget?.instrumental || false
  );
  const [isGeneratingLyrics, setIsGeneratingLyrics] = useState(false);
  const [vocalGender, setVocalGender] = useState<VocalGender>("auto");
  const [referenceAudioUrl, setReferenceAudioUrl] = useState<string>("");
  const [referenceFileName, setReferenceFileName] = useState<string>("");
  const [isUploadingReference, setIsUploadingReference] = useState(false);
  const referenceInputRef = useRef<HTMLInputElement | null>(null);
  const [excludeStyles, setExcludeStyles] = useState("");
  const [weirdness, setWeirdness] = useState(50);
  const [styleInfluence, setStyleInfluence] = useState(50);
  const [versions, setVersions] = useState<1 | 2>(1);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const isExtended = targetDuration === "extended_5m";
  // Full Extended otomatis memakai engine Pro Studio (minimax/music-3)
  const effectiveQuality: MusicQuality = isExtended ? "pro" : quality;
  const selectedQuality = QUALITY_CONFIG[effectiveQuality];
  const costPoints = selectedQuality.costPoints;
  const totalCost = costPoints * versions;
  const maxLyricsChars = DURATION_CONFIG[targetDuration].maxLyricsChars;

  const handleAutoLyrics = async () => {
    setLocalError(null);
    setIsGeneratingLyrics(true);
    try {
      const seedPrompt =
        prompt.trim() ||
        title.trim() ||
        style.trim() ||
        (extendTarget
          ? `Lanjutan emosional untuk lagu ${extendTarget.title}`
          : "Lagu pop Indonesia yang menyentuh hati tentang senja dan harapan");

      const res = await fetch("/api/lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: seedPrompt,
          style: style.trim(),
      excludeStyles: excludeStyles.trim(),
      weirdness,
      styleInfluence,
      versions,
          instrumental,
          targetDuration,
          ...(extendTarget
            ? {
                extendFrom: {
                  title: extendTarget.title,
                  style: extendTarget.style,
                  lyrics: extendTarget.lyrics,
                },
              }
            : {}),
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
      if (data.title && (!title.trim() || extendTarget)) {
        setTitle(data.title);
      }
      if (resolvedStyle && !style.trim()) {
        setStyle(resolvedStyle);
      }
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

  const handleReferenceUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalError(null);

    const isValidExt = /\.(mp3|wav)$/i.test(file.name);
    const isValidMime =
      file.type === "audio/mpeg" ||
      file.type === "audio/mp3" ||
      file.type === "audio/wav" ||
      file.type === "audio/x-wav" ||
      file.type === "audio/wave";

    if (!isValidExt && !isValidMime) {
      setLocalError("Format file harus MP3 atau WAV.");
      e.target.value = "";
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setLocalError("Ukuran file referensi audio maksimal 10MB.");
      e.target.value = "";
      return;
    }

    setIsUploadingReference(true);
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const safeUid = (userId || "guest-demo").replace(/[^a-zA-Z0-9_-]/g, "_");
      let uploadedUrl = "";

      if (storage) {
        try {
          const storageRef = ref(
            storage,
            `references/${safeUid}/${Date.now()}_${safeName}`
          );
          await uploadBytes(storageRef, file, {
            contentType: file.type || "audio/mpeg",
          });
          uploadedUrl = await getDownloadURL(storageRef);
        } catch {
          // Fallback ke server upload bila Firebase Storage client rules menolak akses guest
        }
      }

      if (!uploadedUrl) {
        const formData = new FormData();
        formData.append("file", file);
        const headers = buildAuthHeaders ? buildAuthHeaders() : {};
        delete headers["Content-Type"];

        const res = await fetch("/api/music/upload-reference", {
          method: "POST",
          headers,
          body: formData,
        });
        const data = (await res.json()) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          throw new Error(
            data.error || "Gagal mengunggah audio referensi ke Firebase Storage."
          );
        }
        uploadedUrl = data.url;
      }

      setReferenceAudioUrl(uploadedUrl);
      setReferenceFileName(file.name);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Gagal mengunggah audio referensi."
      );
    } finally {
      setIsUploadingReference(false);
      e.target.value = "";
    }
  };

  const handleRemoveReference = () => {
    setReferenceAudioUrl("");
    setReferenceFileName("");
    if (referenceInputRef.current) {
      referenceInputRef.current.value = "";
    }
  };

  const handleToggleInstrumental = () => {
    setInstrumental((prev) => {
      const next = !prev;
      if (next) {
        setLyrics("");
        setVocalGender("auto");
      }
      return next;
    });
  };

  const handleNormalizeLyricsStructure = () => {
    if (!lyrics.trim()) return;
    setLyrics(
      targetDuration === "extended_5m"
        ? upgradeLyricsToExtended5m(lyrics)
        : ensureSongStructure(lyrics)
    );
  };

  const handleSelectTargetDuration = (nextDuration: TargetDuration) => {
    setTargetDuration(nextDuration);
    if (nextDuration === "extended_5m" && !instrumental) {
      setLyrics((prev) => upgradeLyricsToExtended5m(prev));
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

    if (points < totalCost) {
      setLocalError(
        `Saldo poin Anda (${points}) tidak cukup untuk ${versions} versi mode ${selectedQuality.label} (${totalCost} poin). Gunakan tombol Top Up di atas.`
      );
      return;
    }

    const cleanedLyrics = lyrics
      .split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .join("\n")
      .trim();

    await onGenerateSong({
      mode,
      quality: effectiveQuality,
      targetDuration,
      vocalGender: instrumental ? "auto" : vocalGender,
      ...(referenceAudioUrl ? { referenceAudioUrl } : {}),
      prompt: prompt.trim(),
      title: title.trim(),
      lyrics: cleanedLyrics,
      style: style.trim(),
      excludeStyles: excludeStyles.trim(),
      weirdness,
      styleInfluence,
      versions,
      instrumental,
      ...(extendTarget
        ? {
            parentSongId: extendTarget.id,
            parentSongTitle: extendTarget.title,
          }
        : {}),
    });
  };

  return (
    <aside className="w-full shrink-0 lg:w-[400px] xl:w-[430px]">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-zinc-800/90 bg-[#18181b] p-5 shadow-2xl"
      >
        {/* Header & Mode Toggle */}
        <div className="mb-4 flex items-center justify-between gap-2">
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
                if (targetDuration === "extended_5m" && !instrumental && !lyrics.trim()) {
                  setLyrics(upgradeLyricsToExtended5m(""));
                }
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

        {/* Banner Lanjutkan Lagu (Extend Song) */}
        {extendTarget && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <FastForward className="h-4 w-4 shrink-0 text-amber-400" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                  Melanjutkan Lagu (Extend)
                </p>
                <p className="truncate text-xs text-zinc-200">
                  {extendTarget.title}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCancelExtend}
              title="Batalkan Extend"
              className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Pemilih Target Durasi */}
        <div className="mb-4">
          <label className="mb-2 block text-xs font-medium text-zinc-300">
            Target Durasi Lagu
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(DURATION_CONFIG) as TargetDuration[]).map((key) => {
              const cfg = DURATION_CONFIG[key];
              const isSelected = targetDuration === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectTargetDuration(key)}
                  className={`flex flex-col items-start rounded-xl border p-2 text-left transition ${
                    isSelected
                      ? key === "extended_5m"
                        ? "border-amber-500/70 bg-gradient-to-br from-amber-500/15 to-pink-500/10"
                        : "border-pink-500/70 bg-pink-500/10"
                      : "border-zinc-800 bg-[#09090b] hover:border-zinc-700"
                  }`}
                >
                  <span className="text-[11px] font-bold text-zinc-100">
                    {cfg.label}
                  </span>
                  <span className="mt-0.5 text-[10px] font-medium text-zinc-400">
                    ({cfg.hint})
                  </span>
                </button>
              );
            })}
          </div>
          {isExtended && (
            <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
              Full Extended memakai Google Lyria 3 Pro (2 tahap hingga 5–6 menit)
              dengan batas lirik {maxLyricsChars} karakter.
            </p>
          )}
        </div>

        {/* Pemilih Kualitas Model (Standard vs Pro Studio) */}
        <div className="mb-4">
          <label className="mb-2 block text-xs font-medium text-zinc-300">
            Kualitas Audio &amp; Engine AI
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(["standard", "pro"] as MusicQuality[]).map((key) => {
              const cfg = QUALITY_CONFIG[key];
                  const isSelected = effectiveQuality === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={isExtended && key === "standard"}
                  onClick={() => setQuality(key)}
                  className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    isSelected
                      ? key === "pro"
                        ? "border-amber-500/70 bg-gradient-to-br from-amber-500/15 to-pink-500/10"
                        : "border-pink-500/70 bg-pink-500/10"
                      : "border-zinc-800 bg-[#09090b] hover:border-zinc-700"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-100">
                      {key === "pro" ? (
                        <Crown className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <Zap className="h-3.5 w-3.5 text-pink-400" />
                      )}
                      {cfg.label}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        key === "pro"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-zinc-800 text-zinc-300"
                      }`}
                    >
                      {cfg.costPoints} Poin
                    </span>
                  </div>
                  <span className="mt-1 text-[10px] font-medium text-zinc-400">
                    {cfg.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sakelar Instrumental & Karakter Vokal */}
        <div className="mb-4 space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-[#09090b]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <MicOff className="h-4 w-4 text-zinc-400" />
              <div>
                <p className="text-xs font-medium text-zinc-200">Instrumental</p>
                <p className="text-[11px] text-zinc-500">
                  {mode === "custom"
                    ? "Sembunyikan lirik & buat musik murni"
                    : "Tanpa vokal, hanya musik"}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={instrumental}
              onClick={handleToggleInstrumental}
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

          {/* Pilihan Karakter Vokal (disembunyikan jika Instrumental aktif) */}
          {!instrumental && (
            <div>
              <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                <Mic className="h-3.5 w-3.5 text-pink-400" />
                Karakter Vokal
              </label>
              <div className="grid grid-cols-2 gap-2">
                {VOCAL_GENDER_OPTIONS.map((opt) => {
                  const isSelected = vocalGender === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setVocalGender(opt.id)}
                      className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition ${
                        isSelected
                          ? "border-pink-500/70 bg-pink-500/15 text-pink-100"
                          : "border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700"
                      }`}
                    >
                      <span className="text-xs font-semibold">{opt.label}</span>
                      <span className="text-[10px] text-zinc-400">
                        {opt.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Upload Referensi Suara / Vokal (Opsional) */}
          <div className="rounded-xl border border-zinc-800/80 bg-[#09090b]/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                <AudioLines className="h-3.5 w-3.5 text-purple-400" />
                Referensi Suara / Vokal (Opsional - MP3/WAV, maks 10MB)
              </label>
            </div>

            <input
              ref={referenceInputRef}
              type="file"
              accept=".mp3,.wav,audio/mpeg,audio/wav"
              onChange={handleReferenceUpload}
              className="hidden"
            />

            {!referenceAudioUrl ? (
              <button
                type="button"
                disabled={isUploadingReference}
                onClick={() => referenceInputRef.current?.click()}
                className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/50 px-3 py-2.5 text-xs font-medium text-zinc-300 transition hover:border-purple-500/60 hover:text-white disabled:opacity-60"
              >
                {isUploadingReference ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-purple-400" />
                    <span>Mengunggah ke Firebase Storage...</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5 text-purple-400" />
                    <span>Pilih File Audio Referensi (MP3 / WAV)</span>
                  </>
                )}
              </button>
            ) : (
              <div className="mt-2.5 space-y-2 rounded-xl border border-purple-500/30 bg-purple-500/10 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] font-medium text-purple-200">
                    {referenceFileName || "Audio referensi terunggah"}
                  </span>
                  <button
                    type="button"
                    onClick={handleRemoveReference}
                    title="Hapus referensi audio"
                    aria-label="Hapus referensi audio"
                    className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <audio
                  controls
                  preload="metadata"
                  src={referenceAudioUrl}
                  className="h-8 w-full accent-pink-500"
                />
              </div>
            )}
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
          </div>
        ) : (
          /* Custom Mode */
          <div className="space-y-4">
            {/* Kolom Lirik (Disembunyikan jika Instrumental aktif) */}
            {!instrumental && (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-zinc-300">
                    Lirik &amp; Metatags Struktur
                  </label>
                  <div className="flex items-center gap-1.5">
                    {lyrics.trim() && (
                      <button
                        type="button"
                        onClick={handleNormalizeLyricsStructure}
                        title="Rapikan & validasi tag [Intro], [Verse], [Pre-Chorus], [Chorus], [Instrumental Break], [Bridge], [Outro]"
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                      >
                        Rapikan Struktur
                      </button>
                    )}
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
                      {extendTarget
                        ? "AI Lanjutkan Lirik"
                        : "Buat Lirik Otomatis (AI)"}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={6}
                  maxLength={maxLyricsChars}
                  value={lyrics}
                  onChange={(e) => setLyrics(e.target.value)}
                  placeholder={`[Intro - Melodic Piano]\n\n[Verse 1 - Warm Vocals]\nTulis lirik Anda di sini...\n\n[Chorus - Powerful, Full Band]\nAtau klik "Buat Lirik Otomatis (AI)" di atas`}
                  className="w-full resize-y rounded-xl border border-zinc-800 bg-[#09090b] p-3 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
                />
              </div>
            )}

            {/* Sound / Gaya Musik + Tag Cepat */}
            <div>
              <label className="mb-2 block text-xs font-medium text-zinc-300">
                Sound / Gaya Musik
              </label>
              <input
                type="text"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                placeholder="Contoh: Indonesian acoustic pop ballad, warm piano, bamboo suling flute, emotional male tenor vocals, 82 BPM"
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

            {/* Exclude Styles */}
            <div>
              <label className="mb-2 block text-xs font-medium text-zinc-300">
                Exclude Styles
              </label>
              <input
                type="text"
                maxLength={80}
                value={excludeStyles}
                onChange={(e) => setExcludeStyles(e.target.value)}
                placeholder="Contoh: heavy metal, autotune, screaming vocals"
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
              />
            </div>

            {/* Advanced Options */}
            <div className="rounded-xl border border-zinc-800/80 bg-[#09090b]/60">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-zinc-300"
              >
                <span>Advanced Options</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${
                    showAdvanced ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showAdvanced && (
                <div className="space-y-3 border-t border-zinc-800/80 px-3.5 py-3">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Weirdness</span>
                      <span className="font-mono text-zinc-200">{weirdness}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={weirdness}
                      onChange={(e) => setWeirdness(Number(e.target.value))}
                      aria-label="Weirdness"
                      className="h-1.5 w-full cursor-pointer accent-pink-500"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Style Influence</span>
                      <span className="font-mono text-zinc-200">
                        {styleInfluence}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={styleInfluence}
                      onChange={(e) => setStyleInfluence(Number(e.target.value))}
                      aria-label="Style Influence"
                      className="h-1.5 w-full cursor-pointer accent-amber-500"
                    />
                  </div>
                </div>
              )}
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

        {/* Jumlah Versi (2 klip per generate) */}
        <div className="mt-5 grid grid-cols-2 gap-2">
          {([1, 2] as const).map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => setVersions(count)}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                versions === count
                  ? "border-pink-500/70 bg-pink-500/10 text-pink-200"
                  : "border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700"
              }`}
            >
              {count === 1 ? "1 Versi" : "2 Versi (A/B)"}
            </button>
          ))}
        </div>

        {/* Tombol Submit */}
        <button
          type="submit"
          disabled={isGenerating || isUploadingReference}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-amber-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-pink-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isGenerating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Memproses Studio AI...</span>
            </>
          ) : (
            <>
              {extendTarget ? (
                <FastForward className="h-4 w-4" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>
                {extendTarget
                  ? `Lanjutkan Lagu (${totalCost} Poin)`
                  : `Buat Lagu (${totalCost} Poin)`}
              </span>
            </>
          )}
        </button>

        <p className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
          <Disc3 className="h-3 w-3" />
          Engine: {selectedQuality.badge} • {selectedQuality.description}
        </p>
      </form>
    </aside>
  );
}
