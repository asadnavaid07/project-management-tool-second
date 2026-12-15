"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Volume2, VolumeX, Play, Square, MapPin, Clock, X } from "lucide-react";

type PrayerName = "Fajr" | "Dhuhr" | "Asr" | "Maghrib" | "Isha";

interface PrayerTimings {
  Fajr: string;
  Dhuhr: string;
  Asr: string;
  Maghrib: string;
  Isha: string;
}

interface CityOption {
  label: string;
  city: string;
  country: string;
}

const CITIES: CityOption[] = [
  { label: "Karachi, PK", city: "Karachi", country: "Pakistan" },
  { label: "Lahore, PK", city: "Lahore", country: "Pakistan" },
  { label: "Islamabad, PK", city: "Islamabad", country: "Pakistan" },
  { label: "Rawalpindi, PK", city: "Rawalpindi", country: "Pakistan" },
  { label: "Faisalabad, PK", city: "Faisalabad", country: "Pakistan" },
  { label: "Multan, PK", city: "Multan", country: "Pakistan" },
  { label: "Peshawar, PK", city: "Peshawar", country: "Pakistan" },
  { label: "Quetta, PK", city: "Quetta", country: "Pakistan" },
  { label: "Dubai, UAE", city: "Dubai", country: "United Arab Emirates" },
  { label: "Riyadh, KSA", city: "Riyadh", country: "Saudi Arabia" },
  { label: "London, UK", city: "London", country: "United Kingdom" },
];

const PRAYER_NAMES: PrayerName[] = ["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"];

function cleanTimeStr(raw?: string): string {
  if (!raw) return "";
  // Aladhan sometimes returns "05:12 (PKT)" -> strip timezone suffix
  return raw.split(" ")[0].trim().slice(0, 5);
}

function format12Hour(hhmm: string): string {
  if (!hhmm || !hhmm.includes(":")) return hhmm;
  const [hStr, mStr] = hhmm.split(":");
  let h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, "0")} ${ampm}`;
}

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function getCurrentHHMM(): { hhmm: string; totalMins: number } {
  const now = new Date();
  const h = now.getHours();
  const m = now.getMinutes();
  return {
    hhmm: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
    totalMins: h * 60 + m,
  };
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export default function AzanWidget() {
  const [open, setOpen] = useState(false);
  const [azanEnabled, setAzanEnabled] = useState(true);
  const [selectedCity, setSelectedCity] = useState<CityOption>(CITIES[0]);
  const [timings, setTimings] = useState<PrayerTimings | null>(null);
  const [hijriDate, setHijriDate] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [activePrayerBanner, setActivePrayerBanner] = useState<{
    name: string;
    time: string;
    isTest?: boolean;
  } | null>(null);
  const [nextPrayer, setNextPrayer] = useState<{
    name: PrayerName;
    time: string;
    countdown: string;
  } | null>(null);
  const [audioBlockedNote, setAudioBlockedNote] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);

  // Load saved preferences
  useEffect(() => {
    try {
      const savedEnabled = localStorage.getItem("azan_auto_enabled");
      if (savedEnabled !== null) setAzanEnabled(savedEnabled === "true");

      const savedCity = localStorage.getItem("azan_city");
      if (savedCity) {
        const found = CITIES.find((c) => c.city === savedCity);
        if (found) setSelectedCity(found);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Initialize audio element & unlock browser autoplay on first user interaction
  useEffect(() => {
    if (typeof window === "undefined") return;
    const audio = new Audio("/audio/azan.mp3");
    audio.preload = "auto";
    audio.onended = () => {
      setIsPlaying(false);
    };
    audio.onerror = () => {
      setIsPlaying(false);
    };
    audioRef.current = audio;

    const unlockAudio = () => {
      if (audioUnlockedRef.current || !audioRef.current) return;
      const a = audioRef.current;
      a.muted = true;
      a.play()
        .then(() => {
          a.pause();
          a.currentTime = 0;
          a.muted = false;
          audioUnlockedRef.current = true;
          setAudioBlockedNote(false);
        })
        .catch(() => {
          a.muted = false;
        });
    };

    document.addEventListener("click", unlockAudio, { once: true });
    document.addEventListener("keydown", unlockAudio, { once: true });

    return () => {
      document.removeEventListener("click", unlockAudio);
      document.removeEventListener("keydown", unlockAudio);
      audio.pause();
      audioRef.current = null;
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Fetch daily prayer times (cached per date & city)
  const fetchPrayerTimes = useCallback(async (cityOpt: CityOption) => {
    const todayKey = getTodayKey();
    const cacheKey = `azan_timings_${todayKey}_${cityOpt.city}`;

    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.timings) {
          setTimings(parsed.timings);
          setHijriDate(parsed.hijriDate || "");
          return;
        }
      }
    } catch {
      // Ignore cache error
    }

    try {
      // Method 1 = University of Islamic Sciences, Karachi; School 1 = Hanafi
      const url = `https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(
        cityOpt.city
      )}&country=${encodeURIComponent(cityOpt.country)}&method=1&school=1`;
      const res = await fetch(url);
      if (!res.ok) return;
      const json = await res.json();
      const t = json?.data?.timings;
      if (!t) return;

      const cleaned: PrayerTimings = {
        Fajr: cleanTimeStr(t.Fajr),
        Dhuhr: cleanTimeStr(t.Dhuhr),
        Asr: cleanTimeStr(t.Asr),
        Maghrib: cleanTimeStr(t.Maghrib),
        Isha: cleanTimeStr(t.Isha),
      };

      const hijri = json?.data?.date?.hijri;
      const hijriStr = hijri ? `${hijri.day} ${hijri.month?.en || ""} ${hijri.year} AH` : "";

      setTimings(cleaned);
      setHijriDate(hijriStr);

      try {
        localStorage.setItem(cacheKey, JSON.stringify({ timings: cleaned, hijriDate: hijriStr }));
      } catch {
        // Ignore storage quota error
      }
    } catch {
      // Silently ignore offline/network errors
    }
  }, []);

  useEffect(() => {
    fetchPrayerTimes(selectedCity);
  }, [selectedCity, fetchPrayerTimes]);

  const stopAzan = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    setActivePrayerBanner(null);
  }, []);

  const playAzan = useCallback(
    async (prayerLabel: string, timeDisplay: string, isTest = false) => {
      setActivePrayerBanner({ name: prayerLabel, time: timeDisplay, isTest });

      // Send native desktop notification for real prayer times
      if (
        !isTest &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        try {
          new Notification(`${prayerLabel} Prayer Time`, {
            body: `It is time for ${prayerLabel} prayer in ${selectedCity.city} (${timeDisplay}).`,
          });
        } catch {
          // Ignore
        }
      }

      if (!audioRef.current) return;
      try {
        audioRef.current.muted = false;
        audioRef.current.currentTime = 0;
        await audioRef.current.play();
        setIsPlaying(true);
        setAudioBlockedNote(false);
      } catch {
        setIsPlaying(false);
        setAudioBlockedNote(true);
      }
    },
    [selectedCity.city]
  );

  // Compute next prayer + check every 5 seconds if a prayer time has arrived
  useEffect(() => {
    if (!timings) return;

    const tick = () => {
      const { hhmm, totalMins } = getCurrentHHMM();
      const todayKey = getTodayKey();

      // 1. Determine upcoming prayer
      let upcoming: { name: PrayerName; time: string; countdown: string } | null = null;
      for (const name of PRAYER_NAMES) {
        const pTime = timings[name];
        const pMins = parseMinutes(pTime);
        if (pMins > totalMins) {
          const diff = pMins - totalMins;
          const hrs = Math.floor(diff / 60);
          const mins = diff % 60;
          upcoming = {
            name,
            time: format12Hour(pTime),
            countdown: hrs > 0 ? `in ${hrs}h ${mins}m` : `in ${mins}m`,
          };
          break;
        }
      }
      if (!upcoming) {
        upcoming = {
          name: "Fajr",
          time: format12Hour(timings.Fajr),
          countdown: "Tomorrow",
        };
      }
      setNextPrayer(upcoming);

      // 2. Auto-trigger Azan on exact prayer minute (once per prayer per day)
      if (!azanEnabled) return;
      for (const name of PRAYER_NAMES) {
        const pTime = timings[name];
        if (pTime && pTime === hhmm) {
          const playedKey = `azan_played_${todayKey}_${name}`;
          if (!localStorage.getItem(playedKey)) {
            localStorage.setItem(playedKey, "1");
            playAzan(name, format12Hour(pTime), false);
          }
        }
      }
    };

    tick();
    const interval = setInterval(tick, 5000);
    return () => clearInterval(interval);
  }, [timings, azanEnabled, playAzan]);

  const toggleAzanEnabled = () => {
    setAzanEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("azan_auto_enabled", String(next));
      } catch {
        // Ignore
      }
      if (!next && isPlaying) stopAzan();
      return next;
    });
  };

  const handleCityChange = (cityName: string) => {
    const found = CITIES.find((c) => c.city === cityName);
    if (!found) return;
    setSelectedCity(found);
    try {
      localStorage.setItem("azan_city", found.city);
    } catch {
      // Ignore
    }
  };

  return (
    <>
      <div ref={dropdownRef} className="relative">
        {/* TopBar Compact Pill */}
        {isPlaying ? (
          <button
            type="button"
            onClick={stopAzan}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-sm transition-all cursor-pointer animate-pulse"
            title="Click to Stop Azan"
          >
            <Volume2 size={13} />
            <span className="hidden md:inline">Azan Playing</span>
            <Square size={10} className="fill-current ml-0.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
              open
                ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                : azanEnabled
                ? "bg-slate-50 border-slate-200 text-slate-700 hover:bg-emerald-50/70 hover:border-emerald-200 hover:text-emerald-800"
                : "bg-slate-50 border-slate-200 text-slate-400 hover:bg-slate-100"
            }`}
            title="Prayer Times & Auto-Azan"
          >
            {azanEnabled ? (
              <Volume2 size={13} className="text-emerald-600" />
            ) : (
              <VolumeX size={13} className="text-slate-400" />
            )}
            <span className="hidden md:inline">
              {nextPrayer ? `${nextPrayer.name} ${nextPrayer.time}` : "Prayer Times"}
            </span>
          </button>
        )}

        {/* Prayer Times Dropdown */}
        {open && (
          <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 mt-2 sm:w-80 bg-white rounded-2xl shadow-2xl border border-slate-200/90 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-4 py-3 bg-gradient-to-r from-emerald-50 to-teal-50/50 border-b border-slate-100 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Clock size={13} className="text-emerald-600" /> Prayer Times &amp; Auto-Azan
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {hijriDate || `${selectedCity.city} • Hanafi`}
                </p>
              </div>
              <button
                type="button"
                onClick={toggleAzanEnabled}
                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border transition-colors cursor-pointer ${
                  azanEnabled
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-slate-100 text-slate-500 border-slate-200"
                }`}
              >
                {azanEnabled ? "Auto ON" : "Auto OFF"}
              </button>
            </div>

            <div className="p-3.5 space-y-3">
              {/* City Selector */}
              <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-100 rounded-xl px-3 py-1.5">
                <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                  <MapPin size={12} className="text-emerald-600" /> City
                </span>
                <select
                  value={selectedCity.city}
                  onChange={(e) => handleCityChange(e.target.value)}
                  className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
                >
                  {CITIES.map((c) => (
                    <option key={c.city} value={c.city}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* 5 Prayer Times List */}
              {timings ? (
                <div className="space-y-1">
                  {PRAYER_NAMES.map((name) => {
                    const isNext = nextPrayer?.name === name && nextPrayer?.countdown !== "Tomorrow";
                    return (
                      <div
                        key={name}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors ${
                          isNext
                            ? "bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold"
                            : "hover:bg-slate-50 text-slate-700"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isNext ? "bg-emerald-500 animate-pulse" : "bg-slate-300"
                            }`}
                          />
                          <span>{name}</span>
                          {isNext && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                              Next • {nextPrayer.countdown}
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold">{format12Hour(timings[name])}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-400 text-center py-4">Loading prayer times...</p>
              )}

              {/* Test / Stop Azan Controls */}
              <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
                {isPlaying ? (
                  <button
                    type="button"
                    onClick={stopAzan}
                    className="flex-1 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Square size={12} className="fill-current" /> Stop Azan
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => playAzan("Azan Preview", "Manual Test", true)}
                    className="flex-1 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play size={12} className="fill-current" /> Test Azan Sound
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Floating Azan Prayer Time Banner */}
      {activePrayerBanner && (
        <div className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:right-auto sm:left-5 z-50 bg-gradient-to-r from-emerald-900 to-teal-900 text-white rounded-2xl shadow-2xl border border-emerald-500/40 p-4 sm:max-w-sm animate-in slide-in-from-bottom-4 fade-in duration-200">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center flex-shrink-0">
                <Volume2 size={18} className={`text-emerald-300 ${isPlaying ? "animate-pulse" : ""}`} />
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                  {activePrayerBanner.isTest ? "Azan Audio Test" : "Prayer Time"}
                </p>
                <h4 className="text-sm font-bold text-white mt-0.5">
                  {activePrayerBanner.isTest
                    ? "Makkah Azan Playing"
                    : `${activePrayerBanner.name} Azan`}
                </h4>
                <p className="text-xs text-emerald-100/80 mt-0.5">
                  {selectedCity.city} • {activePrayerBanner.time}
                </p>
                {audioBlockedNote && (
                  <button
                    type="button"
                    onClick={() =>
                      playAzan(activePrayerBanner.name, activePrayerBanner.time, activePrayerBanner.isTest)
                    }
                    className="mt-2 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-emerald-950 text-[11px] font-extrabold cursor-pointer"
                  >
                    Click to Play Azan Audio
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={stopAzan}
              className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-white/10 cursor-pointer"
              title="Stop & Dismiss"
            >
              <X size={15} />
            </button>
          </div>

          {isPlaying && (
            <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between">
              <span className="text-[11px] text-emerald-200/90">Azan playing automatically...</span>
              <button
                type="button"
                onClick={stopAzan}
                className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Square size={10} className="fill-current" /> Stop
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
