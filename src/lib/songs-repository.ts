import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import {
  getDemoStore,
  getDemoUserPoints,
  setDemoUserPoints,
} from "@/lib/demo-store";
import { INITIAL_FREE_POINTS, type Song } from "@/types/music";

const USERS_COLLECTION = "users";
const SONGS_COLLECTION = "songs";
const META_COLLECTION = "_meta";

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export function buildDemoAudioUrl(style: string, seedSource: string): string {
  let seedNum = 1;
  for (let i = 0; i < seedSource.length; i++) {
    seedNum = (seedNum + seedSource.charCodeAt(i)) % 97;
  }
  return `/api/demo-audio?style=${encodeURIComponent(style || "pop")}&seed=${seedNum}`;
}

export async function getUserPoints(uid: string): Promise<number> {
  const db = getAdminDb();
  if (!db) {
    return getDemoUserPoints(uid);
  }

  try {
    const userRef = db.collection(USERS_COLLECTION).doc(uid);
    const snap = await userRef.get();
    if (!snap.exists) {
      await userRef.set({
        points: INITIAL_FREE_POINTS,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return INITIAL_FREE_POINTS;
    }
    const data = snap.data();
    return typeof data?.points === "number" ? data.points : INITIAL_FREE_POINTS;
  } catch (error) {
    console.warn("[Repo] Firestore getUserPoints fallback ke demo-store:", error);
    return getDemoUserPoints(uid);
  }
}

export async function topUpUserPoints(
  uid: string,
  amount: number
): Promise<number> {
  const db = getAdminDb();
  if (!db) {
    const current = getDemoUserPoints(uid);
    return setDemoUserPoints(uid, current + amount);
  }

  try {
    const userRef = db.collection(USERS_COLLECTION).doc(uid);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const currentPoints = snap.exists
        ? typeof snap.data()?.points === "number"
          ? snap.data()!.points
          : INITIAL_FREE_POINTS
        : INITIAL_FREE_POINTS;
      const nextPoints = currentPoints + amount;
      tx.set(
        userRef,
        {
          points: nextPoints,
          updatedAt: new Date().toISOString(),
          ...(snap.exists ? {} : { createdAt: new Date().toISOString() }),
        },
        { merge: true }
      );
      return nextPoints;
    });
  } catch (error) {
    console.warn("[Repo] Firestore topUpUserPoints fallback ke demo-store:", error);
    const current = getDemoUserPoints(uid);
    return setDemoUserPoints(uid, current + amount);
  }
}

export async function deductPointsAtomic(
  uid: string,
  cost: number
): Promise<number> {
  const db = getAdminDb();
  if (!db) {
    const current = getDemoUserPoints(uid);
    if (current < cost) {
      throw new Error("INSUFFICIENT_POINTS");
    }
    return setDemoUserPoints(uid, current - cost);
  }

  try {
    const userRef = db.collection(USERS_COLLECTION).doc(uid);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const currentPoints = snap.exists
        ? typeof snap.data()?.points === "number"
          ? snap.data()!.points
          : INITIAL_FREE_POINTS
        : INITIAL_FREE_POINTS;

      if (currentPoints < cost) {
        throw new Error("INSUFFICIENT_POINTS");
      }

      const nextPoints = currentPoints - cost;
      tx.set(
        userRef,
        {
          points: nextPoints,
          updatedAt: new Date().toISOString(),
          ...(snap.exists ? {} : { createdAt: new Date().toISOString() }),
        },
        { merge: true }
      );
      return nextPoints;
    });
  } catch (error) {
    if (error instanceof Error && error.message === "INSUFFICIENT_POINTS") {
      throw error;
    }
    console.warn("[Repo] Firestore deductPointsAtomic fallback ke demo-store:", error);
    const current = getDemoUserPoints(uid);
    if (current < cost) {
      throw new Error("INSUFFICIENT_POINTS");
    }
    return setDemoUserPoints(uid, current - cost);
  }
}

export async function refundPointsAtomic(
  uid: string,
  amount: number
): Promise<number> {
  return topUpUserPoints(uid, amount);
}

export async function createSongRecord(song: Song): Promise<Song> {
  const db = getAdminDb();
  if (!db) {
    const store = getDemoStore();
    store.songs.unshift(song);
    return song;
  }

  try {
    await db
      .collection(SONGS_COLLECTION)
      .doc(song.id)
      .set(stripUndefined(song));
    return song;
  } catch (error) {
    console.warn("[Repo] Firestore createSongRecord fallback ke demo-store:", error);
    const store = getDemoStore();
    store.songs.unshift(song);
    return song;
  }
}

export async function updateSongRecord(
  songId: string,
  patch: Partial<Song>
): Promise<void> {
  const updatedPatch = { ...patch, updatedAt: new Date().toISOString() };
  const db = getAdminDb();
  if (!db) {
    const store = getDemoStore();
    const idx = store.songs.findIndex((s) => s.id === songId);
    if (idx !== -1) {
      store.songs[idx] = { ...store.songs[idx], ...updatedPatch };
    }
    return;
  }

  try {
    await db
      .collection(SONGS_COLLECTION)
      .doc(songId)
      .set(stripUndefined(updatedPatch), { merge: true });
  } catch (error) {
    console.warn("[Repo] Firestore updateSongRecord fallback ke demo-store:", error);
    const store = getDemoStore();
    const idx = store.songs.findIndex((s) => s.id === songId);
    if (idx !== -1) {
      store.songs[idx] = { ...store.songs[idx], ...updatedPatch };
    }
  }
}

export async function getSongById(songId: string): Promise<Song | null> {
  const db = getAdminDb();
  if (!db) {
    const store = getDemoStore();
    return store.songs.find((s) => s.id === songId) || null;
  }

  try {
    const snap = await db.collection(SONGS_COLLECTION).doc(songId).get();
    if (!snap.exists) return null;
    return snap.data() as Song;
  } catch (error) {
    console.warn("[Repo] Firestore getSongById fallback ke demo-store:", error);
    const store = getDemoStore();
    return store.songs.find((s) => s.id === songId) || null;
  }
}

async function autoCompleteElapsedSimulatedSongs(songs: Song[]): Promise<Song[]> {
  const now = Date.now();
  const updated: Song[] = [];

  for (const song of songs) {
    if (
      song.status === "processing" &&
      !song.externalId &&
      now - new Date(song.createdAt).getTime() >= 8000
    ) {
      const completedPatch: Partial<Song> = {
        status: "completed",
        audioUrl: song.audioUrl || buildDemoAudioUrl(song.style, song.id),
        duration: song.duration || 18,
      };
      await updateSongRecord(song.id, completedPatch);
      updated.push({ ...song, ...completedPatch, updatedAt: new Date().toISOString() });
    } else {
      updated.push(song);
    }
  }

  return updated;
}

export async function listSongs(): Promise<Song[]> {
  const db = getAdminDb();
  if (!db) {
    const store = getDemoStore();
    const sorted = [...store.songs].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return autoCompleteElapsedSimulatedSongs(sorted);
  }

  try {
    const snapshot = await db
      .collection(SONGS_COLLECTION)
      .orderBy("createdAt", "desc")
      .limit(50)
      .get();

    const songs = snapshot.docs.map((doc) => doc.data() as Song);
    if (songs.length === 0) {
      const seedRef = db.collection(META_COLLECTION).doc("demo_seeded");
      const seedSnap = await seedRef.get();
      if (!seedSnap.exists) {
        // Seed demo songs into Firestore on first visit only
        const demoSongs = getDemoStore().songs;
        for (const s of demoSongs) {
          await db.collection(SONGS_COLLECTION).doc(s.id).set(stripUndefined(s));
        }
        await seedRef.set({ seededAt: new Date().toISOString() });
        return demoSongs;
      }
      return [];
    }
    return autoCompleteElapsedSimulatedSongs(songs);
  } catch (error) {
    console.warn("[Repo] Firestore listSongs fallback ke demo-store:", error);
    const store = getDemoStore();
    return autoCompleteElapsedSimulatedSongs(store.songs);
  }
}

export async function toggleFavoriteSong(
  songId: string,
  uid: string
): Promise<boolean> {
  const db = getAdminDb();
  if (!db) {
    const store = getDemoStore();
    const song = store.songs.find((s) => s.id === songId);
    if (!song) return false;
    const exists = song.favoritedBy.includes(uid);
    song.favoritedBy = exists
      ? song.favoritedBy.filter((id) => id !== uid)
      : [...song.favoritedBy, uid];
    return !exists;
  }

  try {
    const ref = db.collection(SONGS_COLLECTION).doc(songId);
    const snap = await ref.get();
    if (!snap.exists) return false;
    const data = snap.data() as Song;
    const favoritedBy = Array.isArray(data.favoritedBy) ? data.favoritedBy : [];
    const exists = favoritedBy.includes(uid);

    await ref.update({
      favoritedBy: exists
        ? FieldValue.arrayRemove(uid)
        : FieldValue.arrayUnion(uid),
      updatedAt: new Date().toISOString(),
    });
    return !exists;
  } catch (error) {
    console.warn("[Repo] Firestore toggleFavoriteSong fallback:", error);
    const store = getDemoStore();
    const song = store.songs.find((s) => s.id === songId);
    if (!song) return false;
    const exists = song.favoritedBy.includes(uid);
    song.favoritedBy = exists
      ? song.favoritedBy.filter((id) => id !== uid)
      : [...song.favoritedBy, uid];
    return !exists;
  }
}

export async function deleteSongRecord(
  songId: string,
  uid: string
): Promise<void> {
  const db = getAdminDb();
  if (!db) {
    const store = getDemoStore();
    const idx = store.songs.findIndex((s) => s.id === songId);
    if (idx === -1) throw new Error("NOT_FOUND");
    const target = store.songs[idx];
    if (target.userId !== uid && target.userId !== "guest-demo") {
      throw new Error("FORBIDDEN");
    }
    store.songs.splice(idx, 1);
    return;
  }

  try {
    const ref = db.collection(SONGS_COLLECTION).doc(songId);
    const snap = await ref.get();
    if (!snap.exists) throw new Error("NOT_FOUND");
    const data = snap.data() as Song;
    if (data.userId !== uid && data.userId !== "guest-demo") {
      throw new Error("FORBIDDEN");
    }
    await ref.delete();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "NOT_FOUND" || error.message === "FORBIDDEN")
    ) {
      throw error;
    }
    console.warn("[Repo] Firestore deleteSongRecord fallback:", error);
    const store = getDemoStore();
    store.songs = store.songs.filter((s) => s.id !== songId);
  }
}
