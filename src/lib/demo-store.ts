import { INITIAL_FREE_POINTS, type Song } from "@/types/music";

const COVER_PALETTES = [
  { gradient: "from-purple-600 via-fuchsia-600 to-pink-500", accent: "#ec4899" },
  { gradient: "from-amber-500 via-orange-600 to-rose-600", accent: "#f59e0b" },
  { gradient: "from-indigo-600 via-violet-600 to-purple-500", accent: "#8b5cf6" },
  { gradient: "from-emerald-500 via-teal-600 to-cyan-600", accent: "#14b8a6" },
  { gradient: "from-rose-600 via-pink-600 to-amber-500", accent: "#f43f5e" },
  { gradient: "from-blue-600 via-indigo-600 to-fuchsia-600", accent: "#6366f1" },
];

export function pickCoverPalette(seed?: string) {
  const str = seed || Math.random().toString(36);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return COVER_PALETTES[hash % COVER_PALETTES.length];
}

interface DemoStoreState {
  songs: Song[];
  pointsByUser: Record<string, number>;
}

const SEED_SONGS: Song[] = [
  {
    id: "demo-senja-jakarta",
    userId: "guest-demo",
    userName: "Indo Musik Studio",
    title: "Senja di Sudirman",
    prompt: "Lagu pop romantis tentang sore hari di Jakarta setelah hujan",
    lyrics: `[Verse 1]
Lampu kota mulai menyala di ujung jalan
Rintik hujan menyisakan bayangmu di kaca
Langkah kaki berpacu dengan waktu senja
Namun hatiku tertinggal di halte yang sama

[Chorus]
Oh senja di Sudirman, sampaikan rindu ini
Di antara riuh klakson dan langit jingga yang sunyi
Meski jarak memisahkan ruang dan hari
Namamu tetap menjadi melodi terindah di hati

[Verse 2]
Kopi hangat menemani malam yang perlahan turun
Semua kenangan berputar bagai piringan hitam
Tak perlu kata panjang untuk menjelaskan rasa
Cukup nada ini yang bicara semuanya

[Outro]
Senja di Sudirman... tetaplah bersinar
Untuk kita yang masih belajar menunggu`,
    style: "Pop Indonesia, Akustik Hangat, Vokal Pria Lembut",
    instrumental: false,
    status: "completed",
    audioUrl: "/api/demo-audio?style=pop&seed=1",
    coverGradient: "from-purple-600 via-fuchsia-600 to-pink-500",
    coverAccent: "#ec4899",
    duration: 18,
    favoritedBy: ["guest-demo"],
    createdAt: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
  },
  {
    id: "demo-koplo-malam",
    userId: "guest-demo",
    userName: "Indo Musik Studio",
    title: "Goyang Bintang Pantura",
    prompt: "Dangdut koplo enerjik untuk pesta malam",
    lyrics: `[Verse 1]
Malam minggu jangan cuma diam di rumah
Ajak semua kawan kita bergembira bersama
Kendang bertalu bikin hati ikut bergetar
Lupakan sejenak beban yang bikin gusar

[Chorus]
Ayo goyang bersama di bawah sinar bintang
Irama koplo bikin semua rasa hilang
Tepuk tangan mengikuti dentuman bass
Malam ini milik kita, bebas tanpa batas!

[Outro]
Tari terus sampai pagi menjelang
Indo Musik bikin suasana makin tenang dan senang`,
    style: "Dangdut Koplo, Kendang Enerjik, Bass Mantap",
    instrumental: false,
    status: "completed",
    audioUrl: "/api/demo-audio?style=koplo&seed=2",
    coverGradient: "from-amber-500 via-orange-600 to-rose-600",
    coverAccent: "#f59e0b",
    duration: 18,
    favoritedBy: [],
    createdAt: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
  },
  {
    id: "demo-lofi-hujan",
    userId: "guest-demo",
    userName: "Indo Musik Studio",
    title: "Hujan Tengah Malam (Lo-Fi)",
    prompt: "Instrumental lo-fi chill untuk belajar dan fokus malam hari",
    lyrics: "",
    style: "Lo-Fi Chill, Rhodes Piano, Vinyl Crackle",
    instrumental: true,
    status: "completed",
    audioUrl: "/api/demo-audio?style=lofi&seed=3",
    coverGradient: "from-indigo-600 via-violet-600 to-purple-500",
    coverAccent: "#8b5cf6",
    duration: 18,
    favoritedBy: ["guest-demo"],
    createdAt: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
  },
];

const globalForDemo = globalThis as unknown as { __indoMusikDemoStore?: DemoStoreState };

export function getDemoStore(): DemoStoreState {
  if (!globalForDemo.__indoMusikDemoStore) {
    globalForDemo.__indoMusikDemoStore = {
      songs: [...SEED_SONGS],
      pointsByUser: {
        "guest-demo": INITIAL_FREE_POINTS,
      },
    };
  }
  return globalForDemo.__indoMusikDemoStore;
}

export function getDemoUserPoints(userId: string): number {
  const store = getDemoStore();
  if (store.pointsByUser[userId] === undefined) {
    store.pointsByUser[userId] = INITIAL_FREE_POINTS;
  }
  return store.pointsByUser[userId];
}

export function setDemoUserPoints(userId: string, points: number): number {
  const store = getDemoStore();
  store.pointsByUser[userId] = Math.max(0, points);
  return store.pointsByUser[userId];
}
