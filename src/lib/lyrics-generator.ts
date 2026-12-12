import { GoogleGenerativeAI } from "@google/generative-ai";
import type { LyricsGenerationResult } from "@/types/music";

interface GenerateLyricsInput {
  prompt: string;
  style?: string;
  instrumental?: boolean;
}

const FALLBACK_TEMPLATES: Array<{
  keywords: string[];
  stylePrompt: string;
  titlePrefix: string;
  verses: [string, string];
  chorus: string;
  bridge: string;
}> = [
  {
    keywords: ["hujan", "rindu", "sedih", "malam", "kenangan", "galau", "senja"],
    stylePrompt:
      "Indonesian sad pop ballad, warm acoustic piano, lush strings, emotional male vocal, slow 72 BPM, studio reverb",
    titlePrefix: "Jejak Rindu di",
    verses: [
      "Langit kelabu menyimpan ribuan cerita\nRintik hujan mengetuk jendela kamarku\nSemua bayanganmu kembali menyapa\nDi dalam sunyi yang memeluk waktuku",
      "Kucoba melangkah menjauh dari bayangmu\nNamun setiap sudut kota masih menyebut namamu\nBiarlah melodi ini menjadi saksi bisu\nBetapa dalamnya rasa yang pernah ada untukmu",
    ],
    chorus:
      "Andai waktu bisa kuputar kembali\nTakkan kubiarkan senyummu pergi\nMeski kini kita berbeda arah dan mimpi\nNamamu tetap abadi di dalam hati",
    bridge:
      "Biarkan angin malam membawa doa ini\nSemoga bahagiamu selalu terjaga di sana",
  },
  {
    keywords: ["koplo", "dangdut", "goyang", "pesta", "joget", "malam minggu", "pantura"],
    stylePrompt:
      "Energetic Indonesian Dangdut Koplo, punchy kendang percussion, groovy electric bass, bright brass, upbeat 136 BPM, festive vocal",
    titlePrefix: "Irama Goyang",
    verses: [
      "Lepaskan penat setelah seminggu bekerja\nSaatnya berkumpul bersama kawan semua\nDengar alunan kendang mulai berbunyi\nBikin kaki tak tahan untuk menari",
      "Lampu warna-warni menerangi panggung malam\nSemua tersenyum tak ada lagi yang muram\nIkuti ketukan bass yang menghentak dada\nKita rayakan hidup dengan penuh tawa",
    ],
    chorus:
      "Ayo goyang bersama sampai pagi menjelang\nLupakan masalah biar hati jadi tenang\nTepuk tangan ikuti irama koplo kita\nMalam ini milik kita semua!",
    bridge:
      "Dari Sabang sampai Merauke bersatu dalam nada\nSatu irama, satu rasa, kita gembira!",
  },
  {
    keywords: ["lofi", "santai", "kopi", "belajar", "fokus", "chill", "tenang"],
    stylePrompt:
      "Lo-fi chill beats, warm Rhodes electric piano, soft vinyl crackle, mellow boom bap drums, relaxed 80 BPM, instrumental mood",
    titlePrefix: "Secangkir Kopi &",
    verses: [
      "Pagi yang tenang di balik jendela kaca\nAroma kopi hangat menyapa ruang jiwa\nTak ada terburu-buru mengejar dunia\nCukup bernapas dan menikmati suasana",
      "Lembaran catatan terbuka di atas meja\nDentingan piano pelan menenangkan kepala\nSetiap detik mengalir lembut tanpa beban\nMenyambut hari esok yang penuh impian",
    ],
    chorus:
      "Mengalir pelan bagai awan di langit biru\nTenangkan pikiran, temukan damai di hatimu\nDalam irama santai kita terus melaju\nMenyambut hari esok yang penuh restu",
    bridge:
      "Tutup mata sejenak, rasakan hening yang indah\nSemua akan baik-baik saja pada waktunya",
  },
  {
    keywords: ["rock", "semangat", "api", "juang", "mimpi", "bebas", "energi"],
    stylePrompt:
      "Modern alternative rock, crunchy distorted electric guitars, driving live drums, anthemic male vocal, energetic 128 BPM",
    titlePrefix: "Menembus Batas",
    verses: [
      "Jalan terjal takkan pernah menghentikan langkah\nBadai datang hanya membuat kita makin gagah\nNyalakan api di dalam dada yang membara\nSaatnya dunia mendengar suara kita",
      "Bukan tentang seberapa sering kita terjatuh\nTapi bagaimana kita bangkit dan tetap utuh\nPegang erat mimpi yang selalu kau perjuangkan\nHari ini adalah awal kemenangan",
    ],
    chorus:
      "Kita berlari menembus batas langit tinggi!\nTakkan menyerah walau rintangan menghalangi\nSuarakan nada kebebasan dari dalam hati\nKita bersinar terang hari ini!",
    bridge:
      "Dengar detak jantung yang tak pernah padam\nKita lahir untuk menaklukkan malam!",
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
        "Modern Indonesian Pop, acoustic guitar, warm synth pad, clean drums, expressive vocal, 105 BPM",
      titlePrefix: "Melodi Tentang",
      verses: [
        `Di bawah langit Nusantara yang luas membentang\nKuukir cerita tentang ${input.prompt.slice(0, 45) || "perjalanan kita"}\nSetiap nada membawa harapan yang baru\nMenyinari hari-hari yang terus melaju`,
        "Langkah demi langkah kita lalui bersama\nMenyimpan tawa di sela cerita duka\nMusik menjadi bahasa paling jujur di dunia\nMenyatukan hati dalam satu irama",
      ],
      chorus:
        "Bernyanyilah bersama mengikuti alunan nada\nBiarkan melodi ini menyentuh relung jiwa\nTakkan pudar kenangan yang telah tercipta\nIndo Musik menemani setiap kisah kita",
      bridge:
        "Pejamkan mata dan rasakan getaran harmoni\nSemua rasa indah berkumpul di sini",
    };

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
    250
  );

  if (input.instrumental) {
    return {
      title: `${title} (Instrumental)`,
      stylePrompt: finalStylePrompt,
      lyrics: "",
      source: "fallback",
    };
  }

  const lyrics = `[Verse 1]
${matched.verses[0]}

[Chorus]
${matched.chorus}

[Verse 2]
${matched.verses[1]}

[Bridge]
${matched.bridge}

[Chorus]
${matched.chorus}

[Outro]
Mengalun lembut hingga ujung malam...
${title}`;

  return {
    title,
    stylePrompt: finalStylePrompt,
    lyrics,
    source: "fallback",
  };
}

/**
 * Menghasilkan judul lagu, stylePrompt (Bahasa Inggris <= 250 karakter untuk MiniMax Music 2.0),
 * dan lirik terstruktur menggunakan Gemini 2.5 Flash dengan fallback lokal cerdas.
 */
export async function generateLyricsAndMetadata(
  input: GenerateLyricsInput
): Promise<LyricsGenerationResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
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

    const systemInstruction = input.instrumental
      ? `You are a professional music producer. Based on the user's song idea, output a valid JSON object with exact keys:
- "title": Creative Indonesian song title (max 5 words).
- "stylePrompt": Concise description in ENGLISH of genre, instruments, tempo (BPM), and mood, strictly under 250 characters (optimal for MiniMax Music 2.0). Do NOT mention vocals since this is instrumental.
- "lyrics": empty string "".
User idea: "${promptText}"
Preferred style (optional): "${input.style || "any"}"`
      : `You are a professional Indonesian songwriter and music producer. Based on the user's song idea, output a valid JSON object with exact keys:
- "title": Creative Indonesian song title (max 5 words).
- "stylePrompt": Concise description in ENGLISH of genre, instruments, tempo (BPM), and vocal type (e.g., "Indonesian pop ballad, acoustic guitar, warm piano, emotional female vocal, 85 BPM"), strictly under 250 characters so it is optimal for MiniMax Music 2.0.
- "lyrics": Full Indonesian song lyrics neatly structured with section tags [Verse 1], [Chorus], [Verse 2], [Bridge], [Outro].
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

    return {
      title: parsed.title.trim(),
      stylePrompt: parsed.stylePrompt.trim().slice(0, 250),
      lyrics: input.instrumental ? "" : (parsed.lyrics || "").trim(),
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
