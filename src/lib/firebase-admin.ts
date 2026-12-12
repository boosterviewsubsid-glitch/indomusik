import {
  initializeApp,
  getApps,
  getApp,
  cert,
  applicationDefault,
  type App,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage, type Storage } from "firebase-admin/storage";

let adminApp: App | null = null;
let initAttempted = false;

function getProjectId(): string | undefined {
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  );
}

function getStorageBucket(): string | undefined {
  return (
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    (getProjectId() ? `${getProjectId()}.firebasestorage.app` : undefined)
  );
}

/**
 * Inisialisasi Firebase Admin SDK:
 * 1. Menggunakan Google Application Default Credentials (ADC) secara otomatis di Firebase App Hosting.
 * 2. Mendukung FIREBASE_SERVICE_ACCOUNT_KEY (opsional) untuk pengembangan lokal.
 * 3. Fallback aman tanpa crash jika dijalankan lokal tanpa kredensial Firebase.
 */
function ensureAdminApp(): App | null {
  if (adminApp) return adminApp;
  if (getApps().length > 0) {
    adminApp = getApp();
    return adminApp;
  }
  if (initAttempted) return null;
  initAttempted = true;

  const projectId = getProjectId();
  const storageBucket = getStorageBucket();
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

  try {
    if (serviceAccountJson) {
      const parsed = JSON.parse(serviceAccountJson);
      adminApp = initializeApp({
        credential: cert(parsed),
        projectId: parsed.project_id || projectId,
        storageBucket,
      });
      return adminApp;
    }

    // Di Firebase App Hosting / GCP, ADC tersedia otomatis (K_SERVICE / GOOGLE_APPLICATION_CREDENTIALS)
    const hasAdcHint = Boolean(
      process.env.K_SERVICE ||
        process.env.GOOGLE_APPLICATION_CREDENTIALS ||
        process.env.FIREBASE_CONFIG
    );

    if (hasAdcHint || projectId) {
      adminApp = initializeApp({
        credential: applicationDefault(),
        ...(projectId ? { projectId } : {}),
        ...(storageBucket ? { storageBucket } : {}),
      });
      return adminApp;
    }

    return null;
  } catch (error) {
    console.warn(
      "[Firebase Admin] Berjalan dalam mode fallback lokal (kredensial ADC tidak tersedia):",
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

export function isFirebaseAdminConfigured(): boolean {
  return ensureAdminApp() !== null;
}

export function getAdminAuth(): Auth | null {
  const app = ensureAdminApp();
  if (!app) return null;
  try {
    return getAuth(app);
  } catch {
    return null;
  }
}

export function getAdminDb(): Firestore | null {
  const app = ensureAdminApp();
  if (!app) return null;
  try {
    return getFirestore(app);
  } catch {
    return null;
  }
}

export function getAdminStorage(): Storage | null {
  const app = ensureAdminApp();
  if (!app) return null;
  try {
    return getStorage(app);
  } catch {
    return null;
  }
}
