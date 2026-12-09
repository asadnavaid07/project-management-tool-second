"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Megaphone,
  ChevronLeft,
  ChevronRight,
  Pin,
  AlertTriangle,
  Sparkles,
  ArrowRight,
  Clock,
} from "lucide-react";
import { API_BASE, getAuthHeaders } from "@/lib/api";

export interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  priority: "Normal" | "Important" | "Urgent";
  category: string;
  is_pinned: boolean;
  is_active: boolean;
  expires_at?: string | null;
  created_by?: string;
  created_by_name?: string;
  created_at: string;
}

export default function AnnouncementSlider() {
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const fetchAnnouncements = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/announcements`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Array.isArray(data.announcements)) {
        setAnnouncements(data.announcements);
        setCurrentIndex(0);
      }
    } catch {
      // Silently ignore network errors
    }
  }, []);

  useEffect(() => {
    fetchAnnouncements();
  }, [fetchAnnouncements]);

  // Auto-advance slider every 6 seconds when multiple announcements exist
  useEffect(() => {
    if (announcements.length <= 1 || paused) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % announcements.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [announcements.length, paused]);

  if (announcements.length === 0) return null;

  const active = announcements[currentIndex] || announcements[0];
  const total = announcements.length;

  const prevSlide = () => setCurrentIndex((prev) => (prev - 1 + total) % total);
  const nextSlide = () => setCurrentIndex((prev) => (prev + 1) % total);

  const theme =
    active.priority === "Urgent"
      ? {
          container:
            "bg-gradient-to-r from-rose-600 via-red-600 to-rose-700 border-rose-400/40 text-white",
          badge: "bg-white/20 text-white border-white/30",
          iconBg: "bg-white/20 text-white",
          subText: "text-rose-100",
          dotActive: "bg-white w-6",
          dotIdle: "bg-white/40 hover:bg-white/70 w-2",
        }
      : active.priority === "Important"
      ? {
          container:
            "bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 border-amber-300/50 text-white",
          badge: "bg-white/20 text-white border-white/30",
          iconBg: "bg-white/20 text-white",
          subText: "text-amber-50",
          dotActive: "bg-white w-6",
          dotIdle: "bg-white/40 hover:bg-white/70 w-2",
        }
      : {
          container:
            "bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-700 border-indigo-400/40 text-white",
          badge: "bg-white/15 text-white border-white/25",
          iconBg: "bg-white/15 text-white",
          subText: "text-indigo-100",
          dotActive: "bg-white w-6",
          dotIdle: "bg-white/40 hover:bg-white/70 w-2",
        };

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`relative rounded-2xl border shadow-lg overflow-hidden transition-all duration-500 ${theme.container}`}
    >
      {/* Subtle decorative glow */}
      <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 blur-2xl pointer-events-none" />

      <div className="relative z-10 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Left: Icon + Announcement Content */}
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 shadow-xs ${theme.iconBg}`}
          >
            {active.priority === "Urgent" ? (
              <AlertTriangle size={19} />
            ) : active.priority === "Important" ? (
              <Sparkles size={19} />
            ) : (
              <Megaphone size={19} />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${theme.badge}`}
              >
                {active.priority} Announcement
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/15 text-white/90">
                {active.category || "General"}
              </span>
              {active.is_pinned && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20 text-white">
                  <Pin size={10} /> Pinned
                </span>
              )}
              <span className={`text-[11px] flex items-center gap-1 ml-auto sm:ml-0 ${theme.subText}`}>
                <Clock size={11} />
                {new Date(active.created_at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
                {active.created_by_name ? ` • By ${active.created_by_name}` : ""}
              </span>
            </div>

            <h3 className="text-sm sm:text-base font-extrabold text-white leading-snug">
              {active.title}
            </h3>
            <p className={`text-xs sm:text-[13px] mt-1 leading-relaxed line-clamp-2 ${theme.subText}`}>
              {active.message}
            </p>
          </div>
        </div>

        {/* Right: Slider Controls + View All */}
        <div className="flex items-center justify-between md:justify-end gap-2.5 flex-shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-white/15">
          {total > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={prevSlide}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Previous announcement"
                title="Previous"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-[11px] font-bold text-white/90 px-1.5 tabular-nums">
                {currentIndex + 1} / {total}
              </span>
              <button
                type="button"
                onClick={nextSlide}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Next announcement"
                title="Next"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}

          <Link
            href="/announcements"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-extrabold shadow-xs transition-colors whitespace-nowrap"
          >
            All Announcements <ArrowRight size={12} />
          </Link>
        </div>
      </div>

      {/* Bottom Slide Indicator Dots */}
      {total > 1 && (
        <div className="relative z-10 px-5 pb-3 flex items-center justify-center gap-1.5">
          {announcements.map((a, idx) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                idx === currentIndex ? theme.dotActive : theme.dotIdle
              }`}
              aria-label={`Go to announcement ${idx + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
