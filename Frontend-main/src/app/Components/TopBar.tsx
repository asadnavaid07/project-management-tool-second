"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  Bell, Search, LogOut, ChevronDown, Layers, Check,
  Menu, CheckSquare, FolderKanban, AlertTriangle, Clock,
  CheckCheck, Trash2, X, Volume2, VolumeX, BellRing, MessageSquare
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useRouter, usePathname } from "next/navigation";
import { useProgram } from "@/context/ProgramContext";
import { API_BASE } from "@/lib/api";
import AzanWidget from "./AzanWidget";

interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  link?: string;
  entity_id?: string;
  is_read: boolean;
  created_at: string;
}

const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "Overview",
  "/programs": "Teams & Programs",
  "/projects": "Projects",
  "/tasks": "Tasks",
  "/reports": "Reports",
  "/schedule": "Schedule",
  "/performance": "Performance",
  "/announcements": "Announcements",
  "/vouchers": "Vouchers & E-Stamp",
  "/settings": "Settings",
};

function getPageTitle(pathname: string): string {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  if (pathname.startsWith("/projects/")) return "Project Details";
  return "Platform";
}

function getInitials(name?: string) {
  if (!name) return "U";
  return name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function formatTimeAgo(dateStr: string): string {
  if (!dateStr) return "";
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffSec = Math.max(0, Math.floor(diffMs / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Gentle two-tone pleasant chime (E5 -> B5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(659.25, now);
    gain1.gain.setValueAtTime(0.12, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.25);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(987.77, now + 0.12);
    gain2.gain.setValueAtTime(0.14, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.45);
  } catch {
    // Ignore audio context restriction if user hasn't interacted yet
  }
}

export default function TopBar() {
  const { user, logout } = useAuth();
  const { programs, selectedProgram, selectProgram } = useProgram();
  const router = useRouter();
  const pathname = usePathname();

  const [menuOpen, setMenuOpen] = useState(false);
  const [teamMenuOpen, setTeamMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [attendanceOpen, setAttendanceOpen] = useState(false);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [activeToasts, setActiveToasts] = useState<NotificationItem[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [desktopPerm, setDesktopPerm] = useState<NotificationPermission>("default");

  const [myAttendance, setMyAttendance] = useState<{
    today: any;
    records: any[];
    summary: { present: number; late: number; half_day: number; on_leave: number; total_marked: number };
    timezone: string;
  } | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const teamMenuRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const attendanceRef = useRef<HTMLDivElement>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef(false);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setDesktopPerm(Notification.permission);
    }
    const savedSound = localStorage.getItem("notif_sound_enabled");
    if (savedSound !== null) {
      setSoundEnabled(savedSound === "true");
    }
  }, []);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem("notif_sound_enabled", String(next));
      if (next) playNotificationChime();
      return next;
    });
  };

  const requestDesktopPermission = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setDesktopPerm(perm);
      if (perm === "granted") {
        new Notification("Desktop Alerts Enabled", {
          body: "You will now receive instant alerts for new tasks, projects, and deadlines.",
        });
      }
    } catch {
      // Ignore
    }
  };

  const getToken = () =>
    typeof window !== "undefined"
      ? localStorage.getItem("token") || localStorage.getItem("authToken") || ""
      : "";

  const fetchNotifications = useCallback(async () => {
    const token = getToken();
    if (!token || !user?.id) return;

    try {
      const res = await fetch(`${API_BASE}/notifications?limit=40`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.success || !Array.isArray(data.notifications)) return;

      const list: NotificationItem[] = data.notifications;
      setNotifications(list);
      setUnreadCount(
        typeof data.unreadCount === "number"
          ? data.unreadCount
          : list.filter((n) => !n.is_read).length
      );

      // Check for newly arrived unread notifications
      const newArrivals: NotificationItem[] = [];
      for (const item of list) {
        if (!seenIdsRef.current.has(item.id)) {
          seenIdsRef.current.add(item.id);
          if (initialLoadDoneRef.current && !item.is_read) {
            newArrivals.push(item);
          }
        }
      }

      if (!initialLoadDoneRef.current) {
        initialLoadDoneRef.current = true;
      }

      if (newArrivals.length > 0) {
        // Show floating toast banner(s)
        setActiveToasts((prev) => [...newArrivals.slice(0, 3), ...prev].slice(0, 4));

        // Play audio chime
        const soundPref = localStorage.getItem("notif_sound_enabled");
        if (soundPref === null || soundPref === "true") {
          playNotificationChime();
        }

        // Native Browser Desktop Notification
        if (
          typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          for (const item of newArrivals.slice(0, 2)) {
            try {
              const n = new Notification(item.title, {
                body: item.message,
                tag: item.id,
              });
              n.onclick = () => {
                window.focus();
                if (item.link) router.push(item.link);
              };
            } catch {
              // Ignore
            }
          }
        }
      }
    } catch {
      // Silently ignore network errors during background poll
    }
  }, [user?.id, router]);

  // Poll every 12 seconds + fetch on mount and window focus
  const fetchMyAttendance = useCallback(async () => {
    const token = getToken();
    if (!token || !user?.id) return;
    try {
      const res = await fetch(`${API_BASE}/attendance/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        setMyAttendance({
          today: data.today || null,
          records: data.records || [],
          summary: data.summary || { present: 0, late: 0, half_day: 0, on_leave: 0, total_marked: 0 },
          timezone: data.timezone || "Asia/Karachi",
        });
      }
    } catch {
      // Ignore
    }
  }, [user?.id]);

  const handleCheckOut = async () => {
    const token = getToken();
    if (!token) return;
    setCheckingOut(true);
    try {
      const res = await fetch(`${API_BASE}/attendance/check-out`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await fetchMyAttendance();
      }
    } catch {
      // Ignore
    } finally {
      setCheckingOut(false);
    }
  };

  useEffect(() => {
    if (!user?.id) return;
    fetchNotifications();
    fetchMyAttendance();
    const interval = setInterval(fetchNotifications, 12000);
    const onFocus = () => {
      fetchNotifications();
      fetchMyAttendance();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [user?.id, fetchNotifications, fetchMyAttendance]);

  // Auto-dismiss toasts after 6 seconds
  useEffect(() => {
    if (activeToasts.length === 0) return;
    const timer = setTimeout(() => {
      setActiveToasts((prev) => prev.slice(0, -1));
    }, 6000);
    return () => clearTimeout(timer);
  }, [activeToasts]);

  const markAsRead = async (notif: NotificationItem) => {
    const token = getToken();
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
    );
    if (!notif.is_read) {
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    try {
      await fetch(`${API_BASE}/notifications/${notif.id}/read`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Ignore
    }
    setNotifOpen(false);
    if (notif.link) {
      router.push(notif.link);
    }
  };

  const markAllRead = async () => {
    const token = getToken();
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
    try {
      await fetch(`${API_BASE}/notifications/read-all`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Ignore
    }
  };

  const clearAllNotifications = async () => {
    const token = getToken();
    setNotifications([]);
    setUnreadCount(0);
    try {
      await fetch(`${API_BASE}/notifications`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Ignore
    }
  };

  const deleteSingleNotification = async (e: React.MouseEvent, id: string, wasRead: boolean) => {
    e.stopPropagation();
    const token = getToken();
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (!wasRead) setUnreadCount((c) => Math.max(0, c - 1));
    try {
      await fetch(`${API_BASE}/notifications/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Ignore
    }
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (teamMenuRef.current && !teamMenuRef.current.contains(e.target as Node)) {
        setTeamMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (attendanceRef.current && !attendanceRef.current.contains(e.target as Node)) {
        setAttendanceOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleLogout = async () => {
    setMenuOpen(false);
    const token = getToken();
    if (token) {
      fetch(`${API_BASE}/attendance/check-out`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => null);
    }
    logout();
    router.replace("/login");
  };

  const initials = getInitials(user?.full_name || user?.name);
  const displayName = user?.full_name || user?.name || "User";
  const role = user?.role || "";

  const roleLower = (user?.role || "").toLowerCase();
  const isManager =
    roleLower.includes("manager") ||
    roleLower.includes("administrator") ||
    roleLower.includes("admin") ||
    roleLower.includes("lead");

  const rawTitle = getPageTitle(pathname);
  const title =
    pathname === "/dashboard"
      ? isManager
        ? "Program Dashboard"
        : "My Dashboard"
      : rawTitle;

  const getNotifIcon = (type: string) => {
    switch (type) {
      case "task_assigned":
        return (
          <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center flex-shrink-0">
            <CheckSquare size={15} />
          </div>
        );
      case "project_assigned":
        return (
          <div className="w-8 h-8 rounded-lg bg-violet-50 border border-violet-100 text-violet-600 flex items-center justify-center flex-shrink-0">
            <FolderKanban size={15} />
          </div>
        );
      case "task_completed":
      case "work_submitted":
        return (
          <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center flex-shrink-0">
            <Check size={15} />
          </div>
        );
      case "blocker_reported":
        return (
          <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center flex-shrink-0">
            <AlertTriangle size={15} />
          </div>
        );
      case "deadline_overdue":
        return (
          <div className="w-8 h-8 rounded-lg bg-red-50 border border-red-200 text-red-600 flex items-center justify-center flex-shrink-0">
            <Clock size={15} />
          </div>
        );
      case "deadline_today":
        return (
          <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center flex-shrink-0">
            <Clock size={15} />
          </div>
        );
      case "remarks_updated":
        return (
          <div className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200 text-sky-600 flex items-center justify-center flex-shrink-0">
            <MessageSquare size={15} />
          </div>
        );
      default:
        return (
          <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center flex-shrink-0">
            <Bell size={15} />
          </div>
        );
    }
  };

  return (
    <>
      <header className="h-14 bg-white border-b border-gray-100 flex items-center justify-between px-3 sm:px-6 gap-2 sm:gap-4 sticky top-0 z-20">
        {/* Left side: Mobile Toggle + Page Title & Global Program/Team Switcher */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("toggleSidebar"))}
            className="md:hidden p-1.5 -ml-1 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer flex-shrink-0"
            aria-label="Toggle Navigation"
          >
            <Menu size={19} />
          </button>

          <h1 className="text-[14px] sm:text-[15px] font-bold text-gray-900 truncate">{title}</h1>

          <div className="h-4 w-px bg-slate-200 hidden sm:block flex-shrink-0" />

          {/* Program Scope: Fixed assigned program for members, interactive scope selector for managers */}
          {!isManager ? (
            <div className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-indigo-200/80 bg-indigo-50/70 text-xs font-semibold text-indigo-900 shadow-xs min-w-0" title="Assigned Program">
              <div className="w-4 h-4 rounded bg-indigo-600 text-white flex items-center justify-center text-[9px] font-black flex-shrink-0">
                {selectedProgram?.code || (selectedProgram?.name ? selectedProgram.name.substring(0, 4).toUpperCase() : "QARC")}
              </div>
              <span className="truncate max-w-[140px] lg:max-w-[220px] font-semibold text-indigo-950">
                {selectedProgram ? selectedProgram.name : "QUANTUM AGENTIC RESEARCH CENTER"}
              </span>
            </div>
          ) : (
            <div ref={teamMenuRef} className="relative min-w-0">
              <button
                onClick={() => setTeamMenuOpen((o) => !o)}
                className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-xl border border-slate-200/90 bg-slate-50 hover:bg-slate-100 hover:border-slate-300 text-xs font-semibold text-slate-700 transition-all cursor-pointer max-w-[140px] sm:max-w-[210px]"
                title="Scope entire platform by Team / Program"
              >
                <div className="w-4 h-4 rounded bg-indigo-600 text-white flex items-center justify-center text-[9px] font-black flex-shrink-0">
                  {selectedProgram ? selectedProgram.code || selectedProgram.name[0] : "★"}
                </div>
                <span className="truncate">
                  {selectedProgram ? selectedProgram.name : "All Programs"}
                </span>
                <ChevronDown size={12} className="text-slate-400 flex-shrink-0" />
              </button>

              {teamMenuOpen && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto mt-1.5 sm:w-72 bg-white rounded-2xl shadow-xl border border-slate-200/90 py-2 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3.5 py-2 border-b border-slate-100">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Select Team / Program Scope
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Filters projects, tasks & metrics across all views
                    </p>
                  </div>

                  <div className="py-1 max-h-64 overflow-y-auto">
                    <button
                      onClick={() => {
                        selectProgram("all");
                        setTeamMenuOpen(false);
                        router.push("/dashboard");
                      }}
                      className="w-full text-left px-3.5 py-2 hover:bg-slate-50 flex items-center justify-between text-xs transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-5 h-5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center text-[10px] font-bold flex-shrink-0">
                          ★
                        </div>
                        <div className="min-w-0">
                          <p className={`font-semibold truncate ${!selectedProgram ? "text-indigo-600 font-bold" : "text-slate-800"}`}>
                            All Programs & Teams
                          </p>
                          <p className="text-[10px] text-slate-400 truncate">Entire organization</p>
                        </div>
                      </div>
                      {!selectedProgram && <Check size={14} className="text-indigo-600 flex-shrink-0" />}
                    </button>

                    {programs.map((p) => {
                      const isSelected = selectedProgram?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          onClick={() => {
                            selectProgram(p.id);
                            setTeamMenuOpen(false);
                            router.push("/dashboard");
                          }}
                          className="w-full text-left px-3.5 py-2 hover:bg-slate-50 flex items-center justify-between text-xs transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-5 h-5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center text-[9px] font-bold flex-shrink-0">
                              {p.code || p.name.substring(0, 2)}
                            </div>
                            <div className="min-w-0">
                              <p className={`font-semibold truncate ${isSelected ? "text-indigo-600 font-bold" : "text-slate-800"}`}>
                                {p.name}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">{p.domain}</p>
                            </div>
                          </div>
                          {isSelected && <Check size={14} className="text-indigo-600 flex-shrink-0" />}
                        </button>
                      );
                    })}
                  </div>

                  <div className="px-3.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                    <button
                      onClick={() => { setTeamMenuOpen(false); router.push("/programs"); }}
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                    >
                      <Layers size={12} /> Manage All Programs →
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right side */}
        <div className="flex items-center gap-3">
          {/* Search */}
          <div className="relative hidden lg:block">
            <Search
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
            />
            <input
              type="text"
              placeholder="Search across workspace..."
              className="w-48 xl:w-64 bg-gray-50 border border-gray-200 text-sm rounded-lg pl-8 pr-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400 focus:bg-white transition-all placeholder:text-gray-400"
            />
          </div>

          {/* Auto-Azan & Prayer Times Widget (only active while logged in) */}
          {user?.id && <AzanWidget />}

          {/* Attendance Status Pill & Quick History */}
          {myAttendance?.today && (
            <div ref={attendanceRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setAttendanceOpen((o) => !o);
                  if (!attendanceOpen) fetchMyAttendance();
                }}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                  myAttendance.today.status === "Late"
                    ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100/70"
                    : "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100/70"
                }`}
                title="Today's Attendance (click to view history or check out)"
              >
                <span
                  className={`w-2 h-2 rounded-full flex-shrink-0 ${
                    myAttendance.today.status === "Late" ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                />
                <Clock size={12} className="hidden sm:block" />
                <span className="hidden sm:inline">
                  In{" "}
                  {myAttendance.today.check_in_time
                    ? new Intl.DateTimeFormat("en-US", {
                        timeZone: myAttendance.timezone || "Asia/Karachi",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: true,
                      }).format(new Date(myAttendance.today.check_in_time))
                    : "Marked"}
                </span>
                <span className="sm:hidden">In</span>
              </button>

              {attendanceOpen && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 mt-2 sm:w-80 bg-white rounded-2xl shadow-2xl border border-slate-200/90 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-4 py-3 bg-gradient-to-r from-emerald-50/70 to-indigo-50/40 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-900">My Attendance</p>
                      <p className="text-[10px] text-slate-500">Auto-marked on first login each day</p>
                    </div>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                        myAttendance.today.status === "Late"
                          ? "bg-amber-50 text-amber-700 border-amber-200"
                          : "bg-emerald-50 text-emerald-700 border-emerald-200"
                      }`}
                    >
                      {myAttendance.today.status}
                    </span>
                  </div>

                  <div className="p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                        <p className="text-[10px] font-bold uppercase text-slate-400">Check-In</p>
                        <p className="text-xs font-extrabold text-slate-900 mt-0.5">
                          {myAttendance.today.check_in_time
                            ? new Intl.DateTimeFormat("en-US", {
                                timeZone: myAttendance.timezone || "Asia/Karachi",
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: true,
                              }).format(new Date(myAttendance.today.check_in_time))
                            : "—"}
                        </p>
                      </div>
                      <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                        <p className="text-[10px] font-bold uppercase text-slate-400">Check-Out</p>
                        <p className="text-xs font-extrabold text-slate-900 mt-0.5">
                          {myAttendance.today.check_out_time
                            ? new Intl.DateTimeFormat("en-US", {
                                timeZone: myAttendance.timezone || "Asia/Karachi",
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: true,
                              }).format(new Date(myAttendance.today.check_out_time))
                            : "Active"}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={checkingOut}
                      onClick={handleCheckOut}
                      className="w-full py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {checkingOut
                        ? "Recording Check-Out..."
                        : myAttendance.today.check_out_time
                        ? "Update Check-Out Time"
                        : "Mark Check-Out Now"}
                    </button>

                    <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                      <div className="bg-emerald-50/70 rounded-xl p-2">
                        <p className="text-[10px] font-bold text-emerald-700">Present</p>
                        <p className="text-sm font-black text-emerald-900">{myAttendance.summary.present + myAttendance.summary.late}</p>
                      </div>
                      <div className="bg-sky-50/70 rounded-xl p-2">
                        <p className="text-[10px] font-bold text-sky-700">Leave</p>
                        <p className="text-sm font-black text-sky-900">{myAttendance.summary.on_leave}</p>
                      </div>
                      <div className="bg-indigo-50/70 rounded-xl p-2">
                        <p className="text-[10px] font-bold text-indigo-700">Total Days</p>
                        <p className="text-sm font-black text-indigo-900">{myAttendance.summary.total_marked}</p>
                      </div>
                    </div>

                    {myAttendance.records.length > 0 && (
                      <div className="border-t border-slate-100 pt-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                          Recent Days (This Month)
                        </p>
                        <div className="max-h-36 overflow-y-auto space-y-1">
                          {myAttendance.records.slice(0, 7).map((r: any) => (
                            <div
                              key={r.id || r.date}
                              className="flex items-center justify-between text-[11px] py-1 px-2 rounded-lg hover:bg-slate-50"
                            >
                              <span className="font-semibold text-slate-700">{r.date}</span>
                              <span className="text-slate-500">
                                {r.check_in_time
                                  ? new Intl.DateTimeFormat("en-US", {
                                      timeZone: myAttendance.timezone || "Asia/Karachi",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                      hour12: true,
                                    }).format(new Date(r.check_in_time))
                                  : "—"}
                              </span>
                              <span
                                className={`font-bold ${
                                  r.status === "Present"
                                    ? "text-emerald-600"
                                    : r.status === "Late"
                                    ? "text-amber-600"
                                    : "text-sky-600"
                                }`}
                              >
                                {r.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Live Notification Center */}
          <div ref={notifRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((o) => !o);
                if (!notifOpen) fetchNotifications();
              }}
              className={`relative w-9 h-9 flex items-center justify-center rounded-xl transition-all cursor-pointer ${
                notifOpen
                  ? "bg-indigo-50 text-indigo-600 ring-2 ring-indigo-500/20"
                  : unreadCount > 0
                  ? "bg-rose-50/70 text-gray-700 hover:bg-rose-100/70"
                  : "hover:bg-gray-100 text-gray-500 hover:text-gray-800"
              }`}
              title="Notifications"
            >
              <Bell size={17} className={unreadCount > 0 ? "text-indigo-600 animate-pulse" : ""} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white text-[10px] font-extrabold rounded-full flex items-center justify-center ring-2 ring-white shadow-xs">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 mt-2 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200/90 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                {/* Header */}
                <div className="px-4 py-3 bg-gradient-to-r from-slate-50 to-indigo-50/30 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BellRing size={15} className="text-indigo-600" />
                    <span className="text-xs font-bold text-slate-900">Notifications</span>
                    {unreadCount > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                        {unreadCount} new
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleSound}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors cursor-pointer"
                      title={soundEnabled ? "Sound chime ON (click to mute)" : "Sound chime OFF (click to unmute)"}
                    >
                      {soundEnabled ? <Volume2 size={14} className="text-indigo-600" /> : <VolumeX size={14} />}
                    </button>

                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 px-2 py-1 rounded-lg hover:bg-indigo-50 flex items-center gap-1 transition-colors cursor-pointer"
                        title="Mark all as read"
                      >
                        <CheckCheck size={13} />
                        Read all
                      </button>
                    )}

                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={clearAllNotifications}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Clear all notifications"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Desktop Push Permission Banner */}
                {typeof window !== "undefined" && "Notification" in window && desktopPerm === "default" && (
                  <div className="px-4 py-2 bg-indigo-600 text-white flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium leading-tight">
                      Get instant desktop alerts even when tab is minimized
                    </p>
                    <button
                      type="button"
                      onClick={requestDesktopPermission}
                      className="px-2.5 py-1 bg-white text-indigo-700 rounded-lg text-[10px] font-extrabold whitespace-nowrap hover:bg-indigo-50 transition-colors cursor-pointer"
                    >
                      Enable Alerts
                    </button>
                  </div>
                )}

                {/* Notification List */}
                <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="py-12 px-6 text-center">
                      <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
                        <Bell size={20} />
                      </div>
                      <p className="text-xs font-bold text-slate-700">You&apos;re all caught up!</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        New task assignments, project updates, blockers, and deadline reminders will appear here automatically.
                      </p>
                    </div>
                  ) : (
                    notifications.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => markAsRead(item)}
                        className={`px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer group ${
                          !item.is_read
                            ? "bg-indigo-50/45 hover:bg-indigo-50/80"
                            : "bg-white hover:bg-slate-50"
                        }`}
                      >
                        {getNotifIcon(item.type)}

                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`text-xs leading-snug ${
                                !item.is_read
                                  ? "font-bold text-slate-900"
                                  : "font-semibold text-slate-700"
                              }`}
                            >
                              {item.title}
                            </p>
                            <span className="text-[10px] text-slate-400 whitespace-nowrap flex-shrink-0">
                              {formatTimeAgo(item.created_at)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed line-clamp-2">
                            {item.message}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 self-center">
                          {!item.is_read && (
                            <span className="w-2 h-2 rounded-full bg-indigo-600 flex-shrink-0" title="Unread" />
                          )}
                          <button
                            type="button"
                            onClick={(e) => deleteSingleNotification(e, item.id, item.is_read)}
                            className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
                            title="Dismiss"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Footer */}
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span>Live auto-refresh active</span>
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      router.push("/tasks");
                    }}
                    className="font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    View All Tasks →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="w-px h-5 bg-gray-200" />

          {/* Profile */}
          <div ref={menuRef} className="relative">
            <button
              onClick={() => setMenuOpen((o) => !o)}
              className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white text-[11px] font-bold flex-shrink-0">
                {initials}
              </div>
              <div className="hidden sm:block text-left">
                <p className="text-[13px] font-medium text-gray-800 leading-none">{displayName.split(" ")[0]}</p>
                <p className="text-[10px] text-gray-400 leading-none mt-0.5 truncate max-w-[80px]">{role}</p>
              </div>
              <ChevronDown size={13} className="text-gray-400 hidden sm:block" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-1.5 w-56 bg-white rounded-xl shadow-xl border border-gray-100 py-1.5 z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-50">
                  <p className="text-sm font-semibold text-gray-900">{displayName}</p>
                  <p className="text-xs text-gray-400 truncate mt-0.5">{user?.email}</p>
                  {role && (
                    <span
                      className={`inline-block mt-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        isManager
                          ? "bg-indigo-50 border-indigo-200 text-indigo-700"
                          : "bg-emerald-50 border-emerald-200 text-emerald-700"
                      }`}
                    >
                      {user?.role || (isManager ? "Project Manager" : "Team Member")}
                    </span>
                  )}
                </div>

                {/* Role-Separated Quick Navigation */}
                <div className="py-1">
                  {isManager ? (
                    <>
                      <button
                        onClick={() => { setMenuOpen(false); router.push("/programs"); }}
                        className="w-full text-left px-4 py-2 text-xs text-gray-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <Layers size={14} className="text-indigo-600" />
                        <span>Programs & Teams</span>
                      </button>
                      <button
                        onClick={() => { setMenuOpen(false); router.push("/tasks"); }}
                        className="w-full text-left px-4 py-2 text-xs text-gray-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <CheckSquare size={14} className="text-amber-600" />
                        <span>Pending Sign-Offs</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => { setMenuOpen(false); router.push("/tasks"); }}
                        className="w-full text-left px-4 py-2 text-xs text-gray-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <CheckSquare size={14} className="text-emerald-600" />
                        <span>My Assigned Tasks</span>
                      </button>
                      <button
                        onClick={() => { setMenuOpen(false); router.push("/projects"); }}
                        className="w-full text-left px-4 py-2 text-xs text-gray-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <FolderKanban size={14} className="text-indigo-600" />
                        <span>My Contributing Deliverables</span>
                      </button>
                    </>
                  )}
                </div>

                <div className="border-t border-gray-50 mt-1" />
                <button
                  onClick={handleLogout}
                  className="w-full text-left px-4 py-2.5 text-sm text-rose-600 hover:bg-rose-50 flex items-center gap-3 transition-colors cursor-pointer"
                >
                  <LogOut size={14} /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Live Floating Toast Popups */}
      {activeToasts.length > 0 && (
        <div className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-50 flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none">
          {activeToasts.map((toast) => (
            <div
              key={toast.id}
              onClick={() => {
                setActiveToasts((prev) => prev.filter((t) => t.id !== toast.id));
                markAsRead(toast);
              }}
              className="pointer-events-auto bg-white border border-indigo-200/90 shadow-2xl rounded-2xl p-3.5 flex items-start gap-3 cursor-pointer hover:border-indigo-400 transition-all animate-in slide-in-from-bottom-4 fade-in duration-200"
            >
              {getNotifIcon(toast.type)}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600">
                    New Alert
                  </span>
                  <span className="text-[10px] text-slate-400">Just now</span>
                </div>
                <p className="text-xs font-bold text-slate-900 mt-0.5 truncate">{toast.title}</p>
                <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{toast.message}</p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveToasts((prev) => prev.filter((t) => t.id !== toast.id));
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
