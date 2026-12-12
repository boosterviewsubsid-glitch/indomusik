"use client";

import { useState } from "react";
import {
  Coins,
  LogIn,
  LogOut,
  Music2,
  Plus,
  Sparkles,
  UserCheck,
} from "lucide-react";
import type { UserProfile } from "@/types/music";

interface HeaderProps {
  user: UserProfile;
  authLoading: boolean;
  topUpLoading: boolean;
  firebaseConfigured: boolean;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  onTopUp: (amount: number) => void;
}

export function Header({
  user,
  authLoading,
  topUpLoading,
  firebaseConfigured,
  onGoogleSignIn,
  onSignOut,
  onTopUp,
}: HeaderProps) {
  const [showTopUpMenu, setShowTopUpMenu] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#09090b]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Logo Indo Musik */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500 via-pink-500 to-amber-500 shadow-lg shadow-pink-500/20">
            <Music2 className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="bg-gradient-to-r from-purple-400 via-pink-400 to-amber-300 bg-clip-text text-lg font-bold tracking-tight text-transparent sm:text-xl">
                Indo Musik
              </span>
              <span className="hidden rounded-full border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-purple-300 sm:inline-flex items-center gap-1">
                <Sparkles className="h-2.5 w-2.5" />
                AI Studio
              </span>
            </div>
            <p className="hidden text-xs text-zinc-400 sm:block">
              Ciptakan lagu studio lengkap dalam hitungan detik
            </p>
          </div>
        </div>

        {/* Kanan: Saldo Poin & Auth */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Indikator Saldo Poin + Simulasi Top-Up */}
          <div className="relative flex items-center gap-1.5 rounded-full border border-zinc-800 bg-[#18181b] p-1 pl-3">
            <Coins className="h-4 w-4 text-amber-400" />
            <span className="text-xs font-semibold text-zinc-100 sm:text-sm">
              {user.points}
            </span>
            <span className="hidden text-xs text-zinc-400 sm:inline">Poin</span>
            <button
              type="button"
              disabled={topUpLoading}
              onClick={() => setShowTopUpMenu((prev) => !prev)}
              className="ml-1 flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-500 to-pink-500 px-2.5 py-1 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              title="Simulasi Top-Up Poin"
            >
              <Plus className="h-3 w-3" />
              <span className="hidden sm:inline">Top Up</span>
            </button>

            {showTopUpMenu && (
              <div className="absolute right-0 top-12 z-50 w-56 rounded-2xl border border-zinc-800 bg-[#18181b] p-3 shadow-2xl">
                <p className="mb-2 text-xs font-medium text-zinc-300">
                  Simulasi Top-Up Poin
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {[50, 100, 250].map((amount) => (
                    <button
                      key={amount}
                      type="button"
                      disabled={topUpLoading}
                      onClick={() => {
                        onTopUp(amount);
                        setShowTopUpMenu(false);
                      }}
                      className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-amber-500/50 hover:bg-zinc-800"
                    >
                      <span>+{amount} Poin Studio</span>
                      <span className="text-amber-400">Gratis</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Mode Guest Demo / Login Google */}
          {user.isGuest ? (
            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-300 md:inline-flex">
                <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                Guest Demo
              </span>
              <button
                type="button"
                disabled={authLoading}
                onClick={onGoogleSignIn}
                title={
                  firebaseConfigured
                    ? "Masuk dengan akun Google"
                    : "Mode Guest Demo aktif (Firebase Auth belum dikonfigurasi)"
                }
                className="flex items-center gap-2 rounded-full bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-50 sm:text-sm"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Masuk Google</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-2 rounded-full border border-zinc-800 bg-[#18181b] px-3 py-1.5 sm:flex">
                {user.photoURL ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.photoURL}
                    alt={user.displayName || "Profil"}
                    className="h-5 w-5 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-5 w-5 items-center justify-center rounded-full bg-purple-600 text-[10px] font-bold text-white">
                    {(user.displayName || "K").charAt(0).toUpperCase()}
                  </div>
                )}
                <span className="max-w-[120px] truncate text-xs font-medium text-zinc-200">
                  {user.displayName || user.email}
                </span>
              </div>
              <button
                type="button"
                disabled={authLoading}
                onClick={onSignOut}
                className="flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-600 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
