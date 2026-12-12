# Indo Musik — AI Music Generator Studio

Aplikasi web **AI Music Generator** full-stack (seperti Suno AI) yang dibangun dengan **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Lucide React**, **Google Gemini**, dan **Firebase SDK (Client & Admin)** serta siap di-deploy ke **Firebase App Hosting**.

## Fitur Utama

- **Create Studio (Simple & Custom Mode):**
  - *Simple Mode*: Tulis ide lagu, pilih sakelar Instrumental, dan buat lagu dalam 1 klik.
  - *Custom Mode*: Tulis lirik sendiri atau klik **Buat Lirik Otomatis (AI)**, pilih tag gaya musik cepat (`Pop Indonesia`, `Dangdut Koplo`, `Lo-Fi Chill`, `Rock Alternatif`, `Jazz Akustik`, `EDM`, `Ballad Sedih`), dan atur judul lagu.
- **Autentikasi & Saldo Poin Real-Time:**
  - Login dengan **Google Sign-In (Firebase Auth)** atau langsung coba dengan **Guest Demo**.
  - Akun baru otomatis mendapatkan **50 Poin gratis**, pemotongan 10 poin dilakukan secara atomik (`runTransaction`), serta fitur simulasi Top-Up poin.
- **Mode Simulasi Otomatis:**
  - Jika `GEMINI_API_KEY` atau `FAL_KEY` belum diisi, aplikasi tetap berjalan lancar menggunakan generator lirik lokal cerdas dan simulasi audio asinkron 8 detik.
- **Bottom Persistent Audio Player:**
  - Pemutar audio melayang dengan visualisasi waveform interaktif, Play/Pause, Next/Prev, kontrol volume, modal Lihat Lirik, dan Download audio.

---

## Panduan Secret & Environment Variables (Firebase App Hosting)

File `apphosting.yaml` sudah memetakan seluruh variabel berikut. Sebelum deploy ke **Firebase App Hosting**, pastikan Anda membuat Secret di Cloud Secret Manager melalui Firebase CLI atau Google Cloud Console:

| Nama Secret / Variabel | Keterangan | Wajib? |
| --- | --- | --- |
| `GEMINI_API_KEY` | API Key Google Gemini untuk generate lirik & style otomatis (`@google/generative-ai`) | Opsional (ada fallback lokal) |
| `FAL_KEY` | API Key fal.ai untuk model MiniMax Music (`fal-ai/minimax-music/v2` & `minimax/music-3`) | Opsional (ada simulasi 8 detik) |
| `NEXT_PUBLIC_APP_URL` | URL publik aplikasi Firebase App Hosting Anda (untuk menerima webhook `/api/music/webhook`) | Wajib untuk webhook produksi |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase Web API Key | Wajib untuk Auth & Firestore client |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Firebase Auth Domain (`<project-id>.firebaseapp.com`) | Wajib untuk Auth client |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Firebase Project ID | Wajib untuk Firestore & Storage |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Firebase Storage Bucket (`<project-id>.firebasestorage.app`) | Wajib untuk simpan audio permanen |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Firebase Messaging Sender ID | Wajib untuk config client |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase Web App ID | Wajib untuk config client |

### Contoh Perintah Membuat Secret via Firebase CLI

```bash
firebase apphosting:secrets:set GEMINI_API_KEY
firebase apphosting:secrets:set FAL_KEY
firebase apphosting:secrets:set NEXT_PUBLIC_APP_URL
firebase apphosting:secrets:set NEXT_PUBLIC_FIREBASE_API_KEY
firebase apphosting:secrets:set NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
firebase apphosting:secrets:set NEXT_PUBLIC_FIREBASE_PROJECT_ID
firebase apphosting:secrets:set NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
firebase apphosting:secrets:set NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
firebase apphosting:secrets:set NEXT_PUBLIC_FIREBASE_APP_ID
```

> **Catatan ADC:** Saat berjalan di server Firebase App Hosting, `firebase-admin` otomatis menggunakan **Google Application Default Credentials (ADC)** tanpa perlu file JSON service account.

---

## Menjalankan Secara Lokal

1. Salin `.env.example` menjadi `.env.local` dan isi variabel yang diperlukan:
   ```bash
   cp .env.example .env.local
   ```
2. Install dependensi dan jalankan server pengembangan:
   ```bash
   npm install
   npm run dev
   ```
3. Buka [http://localhost:3000](http://localhost:3000) di browser.
