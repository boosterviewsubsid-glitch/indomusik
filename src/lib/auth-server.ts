import { NextRequest } from "next/server";
import { getAdminAuth } from "@/lib/firebase-admin";

export interface AuthenticatedUser {
  uid: string;
  email: string | null;
  displayName: string;
  isGuest: boolean;
}

/**
 * Memverifikasi token Firebase Auth dari header Authorization,
 * atau mengembalikan sesi Guest Demo jika pengunjung belum login.
 */
export async function resolveRequestUser(
  request: NextRequest
): Promise<AuthenticatedUser> {
  const authHeader = request.headers.get("authorization");
  const guestIdHeader = request.headers.get("x-guest-id");

  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && token !== "guest-demo") {
      const adminAuth = getAdminAuth();
      if (adminAuth) {
        try {
          const decoded = await adminAuth.verifyIdToken(token);
          return {
            uid: decoded.uid,
            email: decoded.email || null,
            displayName: decoded.name || decoded.email?.split("@")[0] || "Kreator",
            isGuest: false,
          };
        } catch (error) {
          console.warn(
            "[Auth Server] Verifikasi ID token gagal:",
            error instanceof Error ? error.message : error
          );
          throw new Error("UNAUTHORIZED_TOKEN");
        }
      }
    }
  }

  const safeGuestId =
    guestIdHeader && /^guest-[a-zA-Z0-9_-]{3,40}$/.test(guestIdHeader)
      ? guestIdHeader
      : "guest-demo";

  return {
    uid: safeGuestId,
    email: null,
    displayName: "Tamu Demo",
    isGuest: true,
  };
}
