"use client";

import React, { useEffect, useState } from "react";
import { Download, X, WifiOff, Share } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export default function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showBanner, setShowBanner] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // 1. Register Service Worker
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch((err) => console.warn("SW registration skipped:", err));
    }

    // 2. Online / Offline status listener
    setIsOffline(!navigator.onLine);
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    // 3. Skip install prompt if already running as installed PWA
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    const dismissedAt = Number(localStorage.getItem("pwa_install_dismissed_at") || "0");
    const recentlyDismissed = dismissedAt > 0 && Date.now() - dismissedAt < 7 * 24 * 60 * 60 * 1000;

    if (!isStandalone && !recentlyDismissed) {
      const ua = window.navigator.userAgent.toLowerCase();
      const iosDevice = /iphone|ipad|ipod/.test(ua);
      const isSafari = /safari/.test(ua) && !/crios|fxios|edgios/.test(ua);
      if (iosDevice && isSafari) {
        setIsIos(true);
        setShowBanner(true);
      }
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (!isStandalone && !recentlyDismissed) {
        setShowBanner(true);
      }
    };

    const handleAppInstalled = () => {
      setShowBanner(false);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setShowBanner(false);
      }
      setDeferredPrompt(null);
    } catch {
      setShowBanner(false);
    }
  };

  const handleDismiss = () => {
    setShowBanner(false);
    try {
      localStorage.setItem("pwa_install_dismissed_at", String(Date.now()));
    } catch {
      // Ignore
    }
  };

  return (
    <>
      {/* Offline Status Banner */}
      {isOffline && (
        <div className="fixed top-14 inset-x-0 z-50 bg-rose-600 text-white px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 shadow-md">
          <WifiOff size={14} />
          <span>You are currently offline. Live data will resume once reconnected.</span>
        </div>
      )}

      {/* Install PWA App Prompt */}
      {showBanner && (
        <div className="fixed bottom-20 md:bottom-5 left-3 right-3 md:left-auto md:right-5 md:max-w-sm z-40 bg-slate-900 text-white rounded-2xl shadow-2xl border border-indigo-500/30 p-3.5 flex items-center gap-3 animate-in slide-in-from-bottom-4 fade-in duration-200">
          <img
            src="/icons/icon-192x192.png"
            alt="ARG Portal"
            className="w-10 h-10 rounded-xl bg-white p-1 flex-shrink-0 object-contain"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-extrabold text-white leading-tight">Install ARG Portal App</p>
            {isIos ? (
              <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                Tap <Share size={11} className="inline mx-0.5 text-indigo-300" /> then{" "}
                <strong className="text-white">Add to Home Screen</strong>
              </p>
            ) : (
              <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                Get full-screen mobile app access &amp; faster launch
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {!isIos && deferredPrompt && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="px-3 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer shadow-xs"
              >
                <Download size={12} /> Install
              </button>
            )}
            <button
              type="button"
              onClick={handleDismiss}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Dismiss install prompt"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
