"use client";

import { useRef, useState } from "react";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import {
  AudioLines,
  ChevronDown,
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

type DurationQualityPreset = "short_standard" | "standard_pro" | "extended_pro";

const DURATION_QUALITY_PRESETS: Array<{
  id: DurationQualityPreset;
  label: string;
  targetDuration: TargetDuration;
  quality: MusicQuality;
}> = [
  {
    id: "short_standard",
    label: "1-2 Mnt • Standard (10 Poin)",
    targetDuration: "short",
    quality: "standard",
  },
  {
    id: "standard_pro",
    label: "3 Mnt • Pro (25 Poin)",
    targetDuration: "standard",
    quality: "pro",
  },
  {
    id: "extended_pro",
    label: "5-6 Mnt • Extended (25 Poin)",
    targetDuration: "extended_5m",
    quality: "pro",
  },
];

const GENRE_STYLE_PRESETS: Record<string, string> = {
  "Pop Indonesia":
    "Modern Indonesian Pop, warm acoustic guitar, grand piano, melodic bass, crisp drums, expressive vocals, 102 BPM",
  "Dangdut Klasik":
    "Classic Indonesian Dangdut Melayu, tabla & tak-tung kendang, bamboo suling flute, mandolin, cengkok vocals, 118 BPM",
  "Dangdut Koplo":
    "Modern Indonesian Dangdut Koplo, syncopated kendang ketipung, bamboo suling flute, electric guitar, slap bass, 136 BPM",
  "Lo-Fi Chill":
    "Indonesian Lo-Fi Chillhop, warm Rhodes piano, subtle vinyl crackle, brushed boom-bap drums, soft intimate vocals, 80 BPM",
  "Rock Alternatif":
    "Modern Indonesian Alternative Rock, overdriven twin electric guitars, driving bass, live drums, gritty vocals, 128 BPM",
  "Jazz Akustik":
    "Indonesian Acoustic Lounge Jazz, upright double bass, grand piano, brushed snare, mellow saxophone, velvety vocals, 92 BPM",
  EDM: "Modern Electronic Dance Pop, wide supersaw synths, sidechained sub-bass, four-on-the-floor beat, soaring vocals, 126 BPM",
  "Ballad Sedih":
    "Indonesian Emotional Pop Ballad, concert grand piano, nylon guitar, lush string quartet, heartfelt chest vocals, 72 BPM",
};

function buildExtensionLyricsDraft(song: Song): string {
  if (song.instrumental) return "";
  return `[Instrumental Break]

[Verse 2]
Tulis lanjutan cerita lagu di sini...

[Bridge]
Bangun emosi menuju klimaks...

[Outro - Long Fade Out]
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
  const [presetId, setPresetId] = useState<DurationQualityPreset>(
    extendTarget?.quality === "pro" ? "standard_pro" : "short_standard"
  );
  const [prompt, setPrompt] = useState("");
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
  const [vocalGender, setVocalGender] = useState<VocalGender>("auto");
  const [referenceAudioUrl, setReferenceAudioUrl] = useState("");
  const [referenceFileName, setReferenceFileName] = useState("");
  const [isUploadingReference, setIsUploadingReference] = useState(false);
  const referenceInputRef = useRef<HTMLInputElement | null>(null);
  const [excludeStyles, setExcludeStyles] = useState("");
  const [weirdness, setWeirdness] = useState(50);
  const [styleInfluence, setStyleInfluence] = useState(50);
  const [versions, setVersions] = useState<1 | 2>(1);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isGeneratingLyrics, setIsGeneratingLyrics] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const activePreset =
    DURATION_QUALITY_PRESETS.find((p) => p.id === presetId) ||
    DURATION_QUALITY_PRESETS[0];
  const targetDuration = activePreset.targetDuration;
  const effectiveQuality = activePreset.quality;
  const selectedQuality = QUALITY_CONFIG[effectiveQuality];
  const totalCost = selectedQuality.costPoints * versions;
  const maxLyricsChars = DURATION_CONFIG[targetDuration].maxLyricsChars;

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

  const handleSelectPreset = (nextId: DurationQualityPreset) => {
    setPresetId(nextId);
    if (nextId === "extended_pro" && !instrumental) {
      setLyrics((prev) => upgradeLyricsToExtended5m(prev));
    }
  };

  const handleNormalizeLyricsStructure = () => {
    if (!lyrics.trim()) return;
    setLyrics(
      targetDuration === "extended_5m"
        ? upgradeLyricsToExtended5m(lyrics)
        : ensureSongStructure(lyrics)
    );
  };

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
          // Fallback ke server upload bila Storage client rules menolak akses guest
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

  const handleGenrePillClick = (tag: string) => {
    // Ganti langsung isi kolom dengan deskripsi genre tersebut (tidak menumpuk)
    setStyle(GENRE_STYLE_PRESETS[tag] || tag);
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
        "Isi kolom lirik atau klik 'Buat Lirik AI', atau aktifkan Instrumental."
      );
      return;
    }

    if (points < totalCost) {
      setLocalError(
        `Saldo poin Anda (${points}) tidak cukup (${totalCost} poin). Gunakan tombol Top Up di atas.`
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
    <aside className="w-full shrink-0 lg:sticky lg:top-20 lg:flex lg:h-[calc(100vh-80px)] lg:w-[390px] lg:flex-col xl:w-[420px]">
      <form
        onSubmit={handleSubmit}
        className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-800/90 bg-[#18181b] shadow-2xl"
      >
        {/* Header Bar: Mode Simple/Custom + Sakelar Instrumental Sejajar */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <Sliders className="h-3.5 w-3.5 text-pink-400" />
            <div className="flex rounded-lg border border-zinc-800 bg-[#09090b] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setMode("simple");
                  setLocalError(null);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  mode === "simple"
                    ? "bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Simple
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("custom");
                  setLocalError(null);
                  if (
                    targetDuration === "extended_5m" &&
                    !instrumental &&
                    !lyrics.trim()
                  ) {
                    setLyrics(upgradeLyricsToExtended5m(""));
                  }
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  mode === "custom"
                    ? "bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Custom
              </button>
            </div>
          </div>

          {/* Sakelar Kecil Instrumental */}
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300">
              <MicOff className="h-3 w-3 text-zinc-400" />
              Instrumental
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={instrumental}
              aria-label="Aktifkan mode Instrumental"
              onClick={handleToggleInstrumental}
              className={`relative h-5 w-9 rounded-full transition-colors ${
                instrumental
                  ? "bg-gradient-to-r from-purple-500 to-pink-500"
                  : "bg-zinc-700"
              }`}
            >
              <span
                className={`block h-3.5 w-3.5 translate-y-0.5 rounded-full bg-white transition-transform ${
                  instrumental ? "translate-x-5" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Area Input Tengah (Scrollable bila tinggi layar terbatas) */}
        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          {extendTarget && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <FastForward className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <p className="truncate text-xs font-medium text-amber-200">
                  Extend: {extendTarget.title}
                </p>
              </div>
              <button
                type="button"
                onClick={onCancelExtend}
                className="rounded p-0.5 text-zinc-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Mode Simple vs Custom */}
          {mode === "simple" ? (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Deskripsi Ide Lagu
              </label>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Contoh: Lagu pop akustik tentang senja di Jakarta setelah hujan, bernuansa hangat dan penuh harapan..."
                className="w-full resize-none rounded-xl border border-zinc-800 bg-[#09090b] p-2.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none"
              />
            </div>
          ) : (
            !instrumental && (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-zinc-300">
                    Lirik &amp; Metatags Struktur
                  </label>
                  <div className="flex items-center gap-1.5">
                    {lyrics.trim() && (
                      <button
                        type="button"
                        onClick={handleNormalizeLyricsStructure}
                        className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                      >
                        Rapikan
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isGeneratingLyrics}
                      onClick={handleAutoLyrics}
                      className="inline-flex items-center gap-1 rounded-md border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 text-[11px] font-semibold text-purple-300 transition hover:bg-purple-500/25 disabled:opacity-50"
                    >
                      {isGeneratingLyrics ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Wand2 className="h-3 w-3" />
                      )}
                      Buat Lirik AI
                    </button>
                  </div>
                </div>
                <textarea
                  rows={5}
                  maxLength={maxLyricsChars}
                  value={lyrics}
                  onChange={(e) => setLyrics(e.target.value)}
                  placeholder={`[Intro]\n\n[Verse 1]\nTulis lirik atau klik "Buat Lirik AI"\n\n[Chorus]\n...`}
                  className="w-full resize-y rounded-xl border border-zinc-800 bg-[#09090b] p-2.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none"
                />
              </div>
            )
          )}

          {/* Sound / Gaya Musik + Horizontal Scrollable Pills */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Sound / Gaya Musik
            </label>
            <input
              type="text"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              placeholder="Contoh: Dangdut Koplo, kendang, suling bambu, 136 BPM"
              className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none"
            />
            <div className="no-scrollbar mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5">
              {MUSIC_STYLE_TAGS.map((tag) => {
                const isActive =
                  style.toLowerCase().includes(tag.toLowerCase()) ||
                  style === GENRE_STYLE_PRESETS[tag];
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleGenrePillClick(tag)}
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                      isActive
                        ? "border-pink-500/70 bg-pink-500/20 text-pink-200"
                        : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pengaturan Cepat: Grid 2 Kolom Sejajar */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-zinc-400">
                <Mic className="h-3 w-3 text-pink-400" />
                Vokal
              </label>
              <select
                disabled={instrumental}
                value={instrumental ? "auto" : vocalGender}
                onChange={(e) => setVocalGender(e.target.value as VocalGender)}
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-2.5 py-2 text-xs font-medium text-zinc-100 focus:border-pink-500/60 focus:outline-none disabled:opacity-50"
              >
                <option value="auto">
                  {instrumental ? "Tanpa Vokal" : "Auto"}
                </option>
                <option value="male">Pria</option>
                <option value="female">Wanita</option>
                <option value="duet">Duet</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Durasi &amp; Kualitas
              </label>
              <select
                value={presetId}
                onChange={(e) =>
                  handleSelectPreset(e.target.value as DurationQualityPreset)
                }
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-2.5 py-2 text-xs font-medium text-zinc-100 focus:border-pink-500/60 focus:outline-none"
              >
                {DURATION_QUALITY_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Judul Lagu 1 Baris Ringkas */}
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              Judul Lagu
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Opsional (otomatis dibuat AI bila kosong)"
              className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none"
            />
          </div>

          {/* Accordion Opsi Lanjutan (Tertutup secara bawaan) */}
          <div className="rounded-xl border border-zinc-800/90 bg-[#09090b]/60">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
            >
              <div>
                <span className="text-xs font-semibold text-zinc-200">
                  Opsi Lanjutan (Opsional)
                </span>
                <p className="text-[10px] text-zinc-500">
                  Referensi Vokal, Exclude &amp; Versi
                </p>
              </div>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
                  showAdvanced ? "rotate-180" : ""
                }`}
              />
            </button>

            {showAdvanced && (
              <div className="space-y-3 border-t border-zinc-800/80 p-3">
                {/* Upload Referensi Suara / Vokal */}
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                    <AudioLines className="h-3.5 w-3.5 text-purple-400" />
                    Referensi Suara / Vokal (MP3/WAV, maks 10MB)
                  </label>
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
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/50 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-purple-500/60 hover:text-white disabled:opacity-60"
                    >
                      {isUploadingReference ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-purple-400" />
                          <span>Mengunggah...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="h-3.5 w-3.5 text-purple-400" />
                          <span>Pilih File Audio Referensi</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <div className="space-y-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-medium text-purple-200">
                          {referenceFileName || "Referensi terunggah"}
                        </span>
                        <button
                          type="button"
                          onClick={handleRemoveReference}
                          className="rounded p-1 text-zinc-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <audio
                        controls
                        preload="metadata"
                        src={referenceAudioUrl}
                        className="h-7 w-full accent-pink-500"
                      />
                    </div>
                  )}
                </div>

                {/* Exclude Styles */}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-300">
                    Exclude Styles
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={excludeStyles}
                    onChange={(e) => setExcludeStyles(e.target.value)}
                    placeholder="Contoh: heavy metal, autotune, screaming"
                    className="w-full rounded-xl border border-zinc-800 bg-[#18181b] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none"
                  />
                </div>

                {/* Sliders Weirdness & Style Influence */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="mb-1 flex justify-between text-[10px] text-zinc-400">
                      <span>Weirdness</span>
                      <span className="font-mono text-zinc-200">{weirdness}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={weirdness}
                      onChange={(e) => setWeirdness(Number(e.target.value))}
                      className="h-1.5 w-full cursor-pointer accent-pink-500"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[10px] text-zinc-400">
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
                      className="h-1.5 w-full cursor-pointer accent-amber-500"
                    />
                  </div>
                </div>

                {/* Pilihan 1 Versi vs 2 Versi (A/B) */}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-300">
                    Jumlah Versi
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {([1, 2] as const).map((count) => (
                      <button
                        key={count}
                        type="button"
                        onClick={() => setVersions(count)}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          versions === count
                            ? "border-pink-500/70 bg-pink-500/15 text-pink-200"
                            : "border-zinc-800 bg-[#18181b] text-zinc-400 hover:border-zinc-700"
                        }`}
                      >
                        {count === 1 ? "1 Versi" : "2 Versi (A/B)"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer: Error + Tombol Utama Buat Lagu */}
        <div className="shrink-0 border-t border-zinc-800/80 bg-[#18181b] p-3">
          {localError && (
            <div className="mb-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              {localError}
            </div>
          )}

          <button
            type="submit"
            disabled={isGenerating || isUploadingReference}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-amber-500 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-pink-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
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
        </div>
      </form>
    </aside>
  );
}
