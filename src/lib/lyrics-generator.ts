import { GoogleGenerativeAI } from "@google/generative-ai";
import type { LyricsGenerationResult, TargetDuration } from "@/types/music";
import { ensureSongStructure } from "@/lib/lyrics-structure";

interface GenerateLyricsInput {
  prompt: string;
  style?: string;
  instrumental?: boolean;
  targetDuration?: TargetDuration;
  extendFrom?: {
    title: string;
    style: string;
    lyrics: string;
  };
}

const EXTENDED_INSTRUMENTAL_STRUCTURE = `[Intro - Extended Atmospheric Build-up]

[Main Theme A - Memorable Melody]

[Development - Evolving Arrangement]

[Main Theme A - Fuller Instrumentation]

[Bridge - Emotional Shift]

[Solo Section - Expressive Lead Instrument]

[Climax Theme - Full Band Peak]

[Main Theme A - Final Restatement]

[Extended Outro - Long Fade Out]`;

function buildExtendedFallbackLyrics(
  tpl: {
    intro: string;
    verse1: string;
    preChorus: string;
    chorus: string;
    verse2: string;
    bridge: string;
    outro: string;
  },
  title: string
): string {
  const verse3 = `${tpl.verse2.split("\n").slice(0, 2).join("\n")}\n${tpl.verse1.split("\n").slice(2).join("\n")}`;
  return `[Intro - Extended Instrumental Build-up]
${tpl.intro}

[Verse 1 - Warm Vocals]
${tpl.verse1}

[Pre-Chorus - Rising Tension]
${tpl.preChorus}

[Chorus - Powerful, Full Band]
${tpl.chorus}

[Instrumental Interlude - Melodic Hook]

[Verse 2 - Dynamic Groove]
${tpl.verse2}

[Pre-Chorus - Rising Tension]
${tpl.preChorus}

[Chorus - Powerful, Full Band]
${tpl.chorus}

[Bridge - Emotional Shift]
${tpl.bridge}

[Extended Guitar/Synth Solo]

[Verse 3 - Stripped Back, Intimate]
${verse3}

[Chorus - Climactic Full Band]
${tpl.chorus}

[Chorus - Outro Repeat]
${tpl.chorus.split("\n").slice(0, 2).join("\n")}
${title}

[Outro - Long Fade Out]
${tpl.outro}`.slice(0, 3400);
}

const FALLBACK_TEMPLATES: Array<{
  keywords: string[];
  stylePrompt: string;
  titlePrefix: string;
  intro: string;
  verse1: string;
  preChorus: string;
  chorus: string;
  verse2: string;
  bridge: string;
  outro: string;
}> = [
  {
    keywords: ["hujan", "rindu", "sedih", "malam", "kenangan", "galau", "senja"],
    stylePrompt:
      "Indonesian Acoustic Pop Ballad, melancholic and intimate, 72 BPM, warm grand piano, lush cinematic strings, soft fingerpicked guitar, emotional breathy male vocals, studio hall reverb",
    titlePrefix: "Jejak Rindu di",
    intro: "(Alunan piano lembut dan gesekan biola menyayat hati)",
    verse1:
      "Langit kelabu menyimpan ribuan cerita\nRintik hujan mengetuk jendela kamarku\nSemua bayanganmu kembali menyapa\nDi dalam sunyi yang memeluk waktuku",
    preChorus:
      "Dan setiap detik terasa semakin pelan\nMengingat janji yang pernah kita ucapkan",
    chorus:
      "Andai waktu bisa kuputar kembali\nTakkan kubiarkan senyummu pergi\nMeski kini kita berbeda arah dan mimpi\nNamamu tetap abadi di dalam hati",
    verse2:
      "Kucoba melangkah menjauh dari bayangmu\nNamun setiap sudut kota masih menyebut namamu\nBiarlah melodi ini menjadi saksi bisu\nBetapa dalamnya rasa yang pernah ada untukmu",
    bridge:
      "Biarkan angin malam membawa doa ini\nSemoga bahagiamu selalu terjaga di sana",
    outro: "Hingga hujan reda... namamu tetap ada...",
  },
  {
    keywords: ["koplo", "dangdut", "goyang", "pesta", "joget", "malam minggu", "pantura"],
    stylePrompt:
      "Modern Indonesian Dangdut Koplo, festive and high-energy, 136 BPM, punchy kendang ketipung, driving electric bass, bright brass stabs, electric guitar riffs, powerful cheerful vocals",
    titlePrefix: "Irama Goyang",
    intro: "(Tabuhan kendang pembuka dan hentakan bass yang membakar semangat)",
    verse1:
      "Lepaskan penat setelah seminggu bekerja\nSaatnya berkumpul bersama kawan semua\nDengar alunan kendang mulai berbunyi\nBikin kaki tak tahan untuk menari",
    preChorus:
      "Angkat tanganmu ke udara sekarang\nIkuti irama sampai hati terasa lapang!",
    chorus:
      "Ayo goyang bersama sampai pagi menjelang\nLupakan masalah biar hati jadi tenang\nTepuk tangan ikuti irama koplo kita\nMalam ini milik kita semua!",
    verse2:
      "Lampu warna-warni menerangi panggung malam\nSemua tersenyum tak ada lagi yang muram\nIkuti ketukan bass yang menghentak dada\nKita rayakan hidup dengan penuh tawa",
    bridge:
      "Dari Sabang sampai Merauke bersatu dalam nada\nSatu irama, satu rasa, kita gembira!",
    outro: "Terus bergoyang hingga fajar menyapa!",
  },
  {
    keywords: ["lofi", "santai", "kopi", "belajar", "fokus", "chill", "tenang"],
    stylePrompt:
      "Indonesian Lo-Fi Chillhop & Neo-Soul, cozy and nostalgic, 80 BPM, warm Rhodes electric piano, subtle vinyl crackle, mellow boom-bap drums, deep round bass, soft airy vocals",
    titlePrefix: "Secangkir Kopi &",
    intro: "(Suara rintik hujan halus dan akor Rhodes yang hangat)",
    verse1:
      "Pagi yang tenang di balik jendela kaca\nAroma kopi hangat menyapa ruang jiwa\nTak ada terburu-buru mengejar dunia\nCukup bernapas dan menikmati suasana",
    preChorus:
      "Waktu berjalan lembut tanpa perlu tergesa\nMenemukan damai dalam jeda yang sederhana",
    chorus:
      "Mengalir pelan bagai awan di langit biru\nTenangkan pikiran, temukan damai di hatimu\nDalam irama santai kita terus melaju\nMenyambut hari esok yang penuh restu",
    verse2:
      "Lembaran catatan terbuka di atas meja\nDentingan piano pelan menenangkan kepala\nSetiap detik mengalir lembut tanpa beban\nMenemani langkah menuju impian",
    bridge:
      "Tutup mata sejenak, rasakan hening yang indah\nSemua akan baik-baik saja pada waktunya",
    outro: "(Rhodes perlahan memudar bersama suara hujan...)",
  },
  {
    keywords: ["rock", "semangat", "api", "juang", "mimpi", "bebas", "energi"],
    stylePrompt:
      "Modern Indonesian Alternative Rock, anthemic and uplifting, 128 BPM, crunchy overdriven electric guitars, driving live acoustic drums, tight bassline, powerful gritty male vocals",
    titlePrefix: "Menembus Batas",
    intro: "(Riff gitar elektrik distorsi dan gebukan drum yang bertenaga)",
    verse1:
      "Jalan terjal takkan pernah menghentikan langkah\nBadai datang hanya membuat kita makin gagah\nNyalakan api di dalam dada yang membara\nSaatnya dunia mendengar suara kita",
    preChorus:
      "Jangan pernah menoleh ke belakang lagi\nSaatnya kita terbang tinggi menantang hari!",
    chorus:
      "Kita berlari menembus batas langit tinggi!\nTakkan menyerah walau rintangan menghalangi\nSuarakan nada kebebasan dari dalam hati\nKita bersinar terang hari ini!",
    verse2:
      "Bukan tentang seberapa sering kita terjatuh\nTapi bagaimana kita bangkit dan tetap utuh\nPegang erat mimpi yang selalu kau perjuangkan\nHari ini adalah awal kemenangan",
    bridge:
      "Dengar detak jantung yang tak pernah padam\nKita lahir untuk menaklukkan malam!",
    outro: "Kita bersinar... takkan pernah padam!",
  },
];

function buildSmartFallback(input: GenerateLyricsInput): LyricsGenerationResult {
  const promptLower = input.prompt.toLowerCase();
  const matched =
    FALLBACK_TEMPLATES.find((tpl) =>
      tpl.keywords.some((kw) => promptLower.includes(kw))
    ) || {
      stylePrompt:
        input.style?.trim() ||
        "Modern Indonesian Pop R&B, warm and uplifting, 102 BPM, clean acoustic guitar, lush synth pads, crisp groove drums, expressive crystal-clear vocals, polished studio mix",
      titlePrefix: "Melodi Tentang",
      intro: "(Alunan gitar akustik dan synth pad yang hangat)",
      verse1: `Di bawah langit Nusantara yang luas membentang\nKuukir cerita tentang ${input.prompt.slice(0, 45) || "perjalanan kita"}\nSetiap nada membawa harapan yang baru\nMenyinari hari-hari yang terus melaju`,
      preChorus:
        "Perlahan rasa ini tumbuh semakin nyata\nMenghidupkan setiap mimpi di dalam dada",
      chorus:
        "Bernyanyilah bersama mengikuti alunan nada\nBiarkan melodi ini menyentuh relung jiwa\nTakkan pudar kenangan yang telah tercipta\nIndo Musik menemani setiap kisah kita",
      verse2:
        "Langkah demi langkah kita lalui bersama\nMenyimpan tawa di sela cerita duka\nMusik menjadi bahasa paling jujur di dunia\nMenyatukan hati dalam satu irama",
      bridge:
        "Pejamkan mata dan rasakan getaran harmoni\nSemua rasa indah berkumpul di sini",
      outro: "Mengalun indah hingga akhir hari...",
    };

  if (input.extendFrom) {
    const baseTitle = input.extendFrom.title.replace(/\s*\(Lanjutan.*\)$/i, "");
    const title = `${baseTitle} (Lanjutan)`;
    const finalStylePrompt = (
      input.style?.trim() ||
      input.extendFrom.style ||
      matched.stylePrompt
    ).slice(0, 280);

    if (input.instrumental) {
      return {
        title: `${title} - Instrumental`,
        stylePrompt: finalStylePrompt,
        lyrics: "",
        source: "fallback",
      };
    }

    const lyrics = `[Instrumental Break - Smooth Transition]

[Verse 2 - Warm Vocals]
${matched.verse2}

[Pre-Chorus - Rising Tension]
${matched.preChorus}

[Chorus - Powerful, Full Band]
${matched.chorus}

[Bridge - Emotional Climax]
${matched.bridge}

[Outro - Fade Out]
${matched.outro}`;

    return {
      title,
      stylePrompt: finalStylePrompt,
      lyrics,
      source: "fallback",
    };
  }

  const cleanTopic = input.prompt
    .replace(/[^\w\s]/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");

  const title = cleanTopic
    ? `${matched.titlePrefix} ${cleanTopic}`
    : "Harmoni Nusantara";

  const finalStylePrompt = (input.style?.trim() || matched.stylePrompt).slice(
    0,
    280
  );

  if (input.instrumental) {
    return {
      title: `${title} (Instrumental)`,
      stylePrompt: finalStylePrompt,
      lyrics:
        input.targetDuration === "extended_5m"
          ? EXTENDED_INSTRUMENTAL_STRUCTURE
          : "",
      source: "fallback",
    };
  }

  if (input.targetDuration === "extended_5m") {
    return {
      title,
      stylePrompt: finalStylePrompt,
      lyrics: buildExtendedFallbackLyrics(matched, title),
      source: "fallback",
    };
  }

  const lyrics = `[Intro - Melodic Piano]
${matched.intro}

[Verse 1 - Warm Vocals]
${matched.verse1}

[Pre-Chorus - Rising Tension]
${matched.preChorus}

[Chorus - Powerful, Full Band]
${matched.chorus}

[Instrumental Break]

[Verse 2 - Dynamic Groove]
${matched.verse2}

[Bridge - Emotional Climax]
${matched.bridge}

[Chorus - Grand Finale]
${matched.chorus}

[Outro - Fade Out]
${matched.outro}`;

  return {
    title,
    stylePrompt: finalStylePrompt,
    lyrics,
    source: "fallback",
  };
}

/**
 * Menghasilkan judul lagu, stylePrompt (Bahasa Inggris kaya detail produksi <= 280 karakter),
 * dan lirik bermetatags musikal profesional menggunakan Gemini 2.5 Flash dengan fallback lokal.
 */
export async function generateLyricsAndMetadata(
  input: GenerateLyricsInput
): Promise<LyricsGenerationResult> {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const promptText =
    input.prompt?.trim() || "Lagu pop Indonesia tentang harapan dan cinta";

  if (!apiKey) {
    return buildSmartFallback({ ...input, prompt: promptText });
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.85,
      },
    });

    const extendContext = input.extendFrom
      ? `\nYou are EXTENDING an existing song titled "${input.extendFrom.title}" (style: "${input.extendFrom.style}").
Previous lyrics context:\n"""\n${input.extendFrom.lyrics.slice(0, 800)}\n"""\nGenerate a seamless continuation starting with [Instrumental Break] or [Verse 2 - ...], progressing through [Bridge - ...] and [Chorus - ...], and ending with [Outro - Fade Out]. Keep the title as "${input.extendFrom.title.replace(/\s*\(Lanjutan.*\)$/i, "")} (Lanjutan)".`
      : "";

    const isExtended = input.targetDuration === "extended_5m";
    const lengthGuide = isExtended
      ? `\nTARGET LENGTH: an epic full-length song of about 5 minutes. Write roughly 40-48 lyric lines (2,500-3,400 characters in total, NEVER above 3,400) using EXACTLY this section order, each tag on its own line:
[Intro - Extended Instrumental Build-up]
[Verse 1]
[Pre-Chorus]
[Chorus]
[Instrumental Interlude]
[Verse 2]
[Pre-Chorus]
[Chorus]
[Bridge - Emotional Shift]
[Extended Guitar/Synth Solo]
[Verse 3]
[Chorus - Climactic Full Band]
[Chorus - Outro Repeat]
[Outro - Long Fade Out]
You may append short musical descriptors after each tag name (e.g. "[Verse 1 - Warm Vocals]"). Instrumental sections contain no lyric text.`
      : input.targetDuration === "short"
      ? "\nTARGET LENGTH: a concise song of about 1-2 minutes (roughly 14-20 lyric lines: one or two verses and a chorus)."
      : "\nTARGET LENGTH: a standard song of about 3 minutes (roughly 26-32 lyric lines).";

    const instrumentalGuide = isExtended
      ? `\nTARGET LENGTH: a full instrumental composition of 4-5 minutes. Instead of an empty string, "lyrics" MUST contain ONLY this structural tag list (one tag per line, optional short descriptor after a dash, no lyric text): [Intro], [Main Theme A], [Development], [Main Theme A], [Bridge], [Solo Section], [Climax Theme], [Main Theme A], [Extended Outro].`
      : "";

    const systemInstruction = input.instrumental
      ? `You are a Grammy-level music producer. Based on the user's idea, output a valid JSON object with exact keys:
- "title": Creative Indonesian song title (max 5 words).
- "stylePrompt": Rich production description strictly in ENGLISH covering: genre, sub-genre, BPM/tempo, primary instruments, arrangement texture, and mood/atmosphere (strictly under 280 characters, optimal for MiniMax Music). Do NOT mention vocals because this is instrumental.
- "lyrics": ${isExtended ? "instrumental structure tags only (see below)" : 'empty string ""'}.${instrumentalGuide}${extendContext}
User idea: "${promptText}"
Preferred style (optional): "${input.style || "any"}"`
      : `You are a Grammy-level Indonesian songwriter and music producer (an expert music prompt engineer). Based on the user's idea, output a valid JSON object with exact keys:
- "title": Creative Indonesian song title (max 5 words).
- "stylePrompt": Rich production description strictly in ENGLISH covering: genre, sub-genre, BPM/tempo, key instruments, vocal character (gender, tone, delivery), and mood/atmosphere (e.g., "Indonesian Acoustic Pop Ballad, warm and nostalgic, 82 BPM, fingerpicked acoustic guitar, grand piano, lush strings, expressive silky male vocals, polished studio mix"), strictly under 280 characters.
- "lyrics": Full Indonesian song lyrics with professional musical metatags on every section, such as:
  [Intro - Melodic Piano]
  [Verse 1 - Warm Vocals]
  [Pre-Chorus - Rising Tension]
  [Chorus - Powerful, Full Band]
  [Instrumental Break]
  [Verse 2 - Dynamic Groove]
  [Bridge - Emotional Climax]
  [Outro - Fade Out]
  Place each metatag on its own line. ALWAYS begin with an [Intro ...] tag and ALWAYS finish with an [Outro ...] tag, following a professional full-song structure; every sung section needs a descriptive tag.${lengthGuide}${extendContext}
User idea: "${promptText}"
Preferred style (optional): "${input.style || "any"}"`;

    const result = await model.generateContent(systemInstruction);
    const rawText = result.response.text();
    const parsed = JSON.parse(rawText) as {
      title?: string;
      stylePrompt?: string;
      lyrics?: string;
    };

    if (!parsed.title || !parsed.stylePrompt) {
      return buildSmartFallback({ ...input, prompt: promptText });
    }

    const maxLyrics = isExtended ? 3500 : 3000;
    const finalLyricsText = input.instrumental
      ? isExtended
        ? (parsed.lyrics || EXTENDED_INSTRUMENTAL_STRUCTURE).trim().slice(0, maxLyrics)
        : ""
        : ensureSongStructure((parsed.lyrics || "").trim()).slice(0, maxLyrics);

    return {
      title: parsed.title.trim(),
      stylePrompt: parsed.stylePrompt.trim().slice(0, 280),
      lyrics: finalLyricsText,
      source: "gemini",
    };
  } catch (error) {
    console.warn(
      "[Lyrics Generator] Gagal memanggil Gemini 2.5 Flash, menggunakan fallback lokal:",
      error instanceof Error ? error.message : error
    );
    return buildSmartFallback({ ...input, prompt: promptText });
  }
}
