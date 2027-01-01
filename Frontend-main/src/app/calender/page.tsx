"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  CalendarDays,
  Clock,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  FileText,
  ExternalLink,
  CheckCircle2,
  MapPin,
  Users,
  Trash2,
  Edit3,
  LogOut,
  Lock,
  ArrowLeft,
  RefreshCw,
  KeyRound,
} from "lucide-react";
import { API_BASE } from "@/lib/api";

interface MeetingItem {
  id: string;
  title: string;
  meeting_date: string; // YYYY-MM-DD
  meeting_time: string; // HH:mm
  location_or_link?: string;
  attendees?: string;
  agenda?: string;
  status: "Scheduled" | "Completed" | "Cancelled" | string;
  notes_doc_link?: string;
  created_by_name?: string;
  created_at?: string;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatTime12h(hhmm?: string) {
  if (!hhmm) return "";
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function formatReadableDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function daysUntilDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const target = new Date(y, (m || 1) - 1, d || 1);
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - todayMidnight.getTime()) / 86400000);
}

function statusBadgeStyle(status: string) {
  switch (status) {
    case "Completed":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "Cancelled":
      return "bg-rose-50 text-rose-700 border-rose-200";
    default:
      return "bg-blue-50 text-blue-700 border-blue-200";
  }
}

export default function MeetingCalendarPage() {
  // Simple Auth State
  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [userName, setUserName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  // Calendar State (extracted from Master Schedule)
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);

  // Add / Edit Meeting Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDate, setFormDate] = useState("");
  const [formTime, setFormTime] = useState("10:00");
  const [formLocation, setFormLocation] = useState("");
  const [formAttendees, setFormAttendees] = useState("");
  const [formAgenda, setFormAgenda] = useState("");
  const [formStatus, setFormStatus] = useState("Scheduled");
  const [formNotesLink, setFormNotesLink] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [toast, setToast] = useState("");

  // Change Password Modal State
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState("");

  // Check existing dedicated calendar session on mount
  useEffect(() => {
    try {
      const savedToken = localStorage.getItem("calendar_token");
      const savedUser = localStorage.getItem("calendar_user");
      if (savedToken) {
        setToken(savedToken);
        if (savedUser) {
          setUserName(savedUser);
        }
      }
    } catch {
      // Ignore storage error
    } finally {
      setAuthChecked(true);
    }
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const fetchMeetings = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/meetings`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });
      if (res.status === 401) {
        localStorage.removeItem("calendar_token");
        localStorage.removeItem("calendar_user");
        setToken(null);
        setLoginError("Your session expired. Please sign in again.");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (data.success && Array.isArray(data.meetings)) {
        setMeetings(data.meetings);
      }
    } catch (err) {
      console.error("Failed to load meetings:", err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      fetchMeetings();
    }
  }, [token, fetchMeetings]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setLoginBusy(true);
    try {
      const res = await fetch(`${API_BASE}/meetings/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: email.trim(),
          password,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        throw new Error(data.message || "Invalid username or password.");
      }
      localStorage.setItem("calendar_token", data.token);
      const uname = data.account?.username || email.trim();
      localStorage.setItem("calendar_user", uname);
      setUserName(uname);
      setToken(data.token);
      setPassword("");
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setPwError("");
    if (newPassword.length < 6) {
      setPwError("New password must be at least 6 characters.");
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch(`${API_BASE}/meetings/auth/change-password`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to update password.");
      }
      setPwModalOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      showToast("Meeting Calendar password updated!");
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Failed to update password.");
    } finally {
      setPwBusy(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("calendar_token");
    localStorage.removeItem("calendar_user");
    setToken(null);
    setMeetings([]);
    setSelectedDateStr(null);
  };

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const openCreateModal = (defaultDate?: string) => {
    setEditingId(null);
    setFormTitle("");
    setFormDate(defaultDate || selectedDateStr || todayStr);
    setFormTime("10:00");
    setFormLocation("");
    setFormAttendees("");
    setFormAgenda("");
    setFormStatus("Scheduled");
    setFormNotesLink("");
    setFormError("");
    setModalOpen(true);
  };

  const openEditModal = (m: MeetingItem, presetStatus?: string) => {
    setEditingId(m.id);
    setFormTitle(m.title || "");
    setFormDate(m.meeting_date || todayStr);
    setFormTime(m.meeting_time || "10:00");
    setFormLocation(m.location_or_link || "");
    setFormAttendees(m.attendees || "");
    setFormAgenda(m.agenda || "");
    setFormStatus(presetStatus || m.status || "Scheduled");
    setFormNotesLink(m.notes_doc_link || "");
    setFormError("");
    setModalOpen(true);
  };

  const handleSaveMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setFormError("");
    if (!formTitle.trim()) {
      setFormError("Please enter a meeting title.");
      return;
    }
    if (!formDate) {
      setFormError("Please select a date.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: formTitle.trim(),
        meeting_date: formDate,
        meeting_time: formTime || "10:00",
        location_or_link: formLocation.trim(),
        attendees: formAttendees.trim(),
        agenda: formAgenda.trim(),
        status: formStatus,
        notes_doc_link: formNotesLink.trim(),
      };

      const url = editingId
        ? `${API_BASE}/meetings/${editingId}`
        : `${API_BASE}/meetings`;
      const method = editingId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to save meeting.");
      }

      setModalOpen(false);
      setSelectedDateStr(formDate);
      // Jump calendar view to saved meeting's month
      const [y, m] = formDate.split("-").map(Number);
      if (y && m) setCurrentDate(new Date(y, m - 1, 1));
      showToast(editingId ? "Meeting updated." : "Meeting scheduled!");
      await fetchMeetings();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save meeting.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMeeting = async (m: MeetingItem) => {
    if (!token) return;
    if (!window.confirm(`Delete meeting "${m.title}"?`)) return;
    try {
      const res = await fetch(`${API_BASE}/meetings/${m.id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to delete meeting.");
      }
      showToast("Meeting deleted.");
      await fetchMeetings();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete meeting.");
    }
  };

  // ── Loading auth check ──
  if (!authChecked) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#f8f8f7]">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin" />
      </div>
    );
  }

  // ── Simple Login Screen ──
  if (!token) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-slate-50 via-indigo-50/40 to-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.16)] overflow-hidden">
          <div className="bg-gradient-to-br from-[#0f172a] via-[#1e1b4b] to-[#0f172a] px-6 pt-8 pb-7 text-center text-white">
            <div className="w-14 h-14 rounded-2xl bg-white p-1.5 shadow-lg mx-auto mb-3 flex items-center justify-center">
              <img
                src="/arg-logo.jpg"
                alt="Al Rahim Group"
                className="w-full h-full object-contain rounded-xl"
              />
            </div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.24em] text-indigo-200/90">
              Al Rahim Group
            </p>
            <h1 className="text-xl font-black tracking-tight mt-1">
              Meeting Calendar
            </h1>
            <p className="text-xs text-slate-300 mt-1">
              Sign in with your dedicated Meeting Calendar credentials to manage meetings and notes.
            </p>
          </div>

          <form onSubmit={handleLogin} className="p-6 sm:p-7 space-y-4">
            {loginError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {loginError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Username / Email
              </label>
              <input
                type="text"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="meetings@alrahimgroup.com"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
              />
            </div>

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-md shadow-indigo-500/20 disabled:opacity-60 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Lock size={15} />
              {loginBusy ? "Signing in..." : "Open Meeting Calendar"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ── Calendar Calculations ──
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: firstDay + daysInMonth }, (_, i) =>
    i < firstDay ? null : i - firstDay + 1
  );

  const toDateStr = (day: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const isToday = (day: number) =>
    day === today.getDate() && month === today.getMonth() && year === today.getFullYear();

  const meetingsOnDateStr = (dateStr: string) =>
    meetings.filter((m) => m.meeting_date === dateStr);

  const selectedDayMeetings = selectedDateStr ? meetingsOnDateStr(selectedDateStr) : [];

  const upcomingMeetings = meetings
    .map((m) => ({ ...m, days: daysUntilDate(m.meeting_date) }))
    .filter((m) => m.days >= 0 && m.days <= 14)
    .sort((a, b) => a.days - b.days || a.meeting_time.localeCompare(b.meeting_time));

  const renderMeetingCard = (m: MeetingItem, compactDays?: number) => {
    const isCompleted = m.status === "Completed";
    const isCancelled = m.status === "Cancelled";
    return (
      <div
        key={m.id}
        className="px-5 py-4 hover:bg-gray-50/70 transition-colors space-y-2.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p
                className={`text-[13px] font-bold truncate ${
                  isCancelled ? "text-gray-400 line-through" : "text-gray-900"
                }`}
              >
                {m.title}
              </p>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${statusBadgeStyle(
                  m.status
                )}`}
              >
                {m.status}
              </span>
            </div>

            <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] text-gray-500">
              <span className="inline-flex items-center gap-1 font-medium text-indigo-600">
                <Clock size={11} /> {formatTime12h(m.meeting_time)}
              </span>
              {compactDays !== undefined && (
                <span
                  className={`font-bold ${
                    compactDays === 0
                      ? "text-rose-600"
                      : compactDays <= 2
                      ? "text-amber-600"
                      : "text-gray-500"
                  }`}
                >
                  {compactDays === 0 ? "Today" : `${compactDays}d`}
                </span>
              )}
              {m.location_or_link && (
                <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                  <MapPin size={11} className="text-gray-400 shrink-0" />
                  {m.location_or_link}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => openEditModal(m)}
              className="p-1.5 rounded-lg text-gray-400 hover:bg-indigo-50 hover:text-indigo-600 cursor-pointer"
              title="Edit meeting"
            >
              <Edit3 size={13} />
            </button>
            <button
              type="button"
              onClick={() => handleDeleteMeeting(m)}
              className="p-1.5 rounded-lg text-gray-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
              title="Delete meeting"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        {m.attendees && (
          <p className="text-[11px] text-gray-500 flex items-center gap-1.5">
            <Users size={11} className="text-gray-400 shrink-0" />
            <span className="truncate">{m.attendees}</span>
          </p>
        )}

        {m.agenda && (
          <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-wrap bg-slate-50 border border-slate-100 rounded-xl p-2.5">
            {m.agenda}
          </p>
        )}

        {/* Action Row: Meeting Notes Doc Link & Complete button */}
        <div className="flex items-center gap-2 flex-wrap pt-0.5">
          {m.notes_doc_link ? (
            <a
              href={m.notes_doc_link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold transition-colors"
            >
              <FileText size={12} /> Open Meeting Notes
              <ExternalLink size={11} />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => openEditModal(m, "Completed")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold transition-colors cursor-pointer"
            >
              <CheckCircle2 size={12} />
              {isCompleted ? "Attach Notes Doc Link" : "Complete & Add Notes"}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-[100dvh] bg-[#f8f8f7]">
      {/* Standalone Top Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white border border-gray-200 p-1 flex items-center justify-center shrink-0">
              <img
                src="/arg-logo.jpg"
                alt="Al Rahim Group"
                className="w-full h-full object-contain rounded-lg"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold text-gray-900 truncate">
                Meeting Calendar
              </h1>
              <p className="text-[11px] text-gray-500 truncate">
                {userName ? `Signed in as ${userName}` : "Scheduled meetings & meeting notes"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-xs transition-colors cursor-pointer"
            >
              <Plus size={14} /> <span className="hidden sm:inline">Schedule Meeting</span>
              <span className="sm:hidden">New</span>
            </button>
            <button
              type="button"
              onClick={fetchMeetings}
              className="p-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-600 cursor-pointer"
              title="Refresh meetings"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              onClick={() => {
                setPwError("");
                setCurrentPassword("");
                setNewPassword("");
                setPwModalOpen(true);
              }}
              className="p-2 rounded-xl border border-gray-200 hover:bg-indigo-50 hover:text-indigo-600 hover:border-indigo-200 text-gray-500 cursor-pointer"
              title="Change calendar password"
            >
              <KeyRound size={14} />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-xl border border-gray-200 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 text-gray-500 cursor-pointer"
              title="Sign out"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </header>

      <main className="p-4 sm:p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
        {toast && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs font-bold text-emerald-800 inline-flex items-center gap-2">
              <CheckCircle2 size={15} className="text-emerald-600" /> {toast}
            </span>
            <button
              type="button"
              onClick={() => setToast("")}
              className="text-emerald-600 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Calendar Grid (extracted from Master Schedule) */}
          <div className="xl:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-50">
              <h2 className="text-sm font-bold text-gray-900">
                {MONTHS[month]} {year}
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentDate(new Date(year, month - 1, 1))}
                  className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentDate(new Date());
                    setSelectedDateStr(todayStr);
                  }}
                  className="px-3 py-1 rounded-lg text-xs font-semibold text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentDate(new Date(year, month + 1, 1))}
                  className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>

            <div className="p-3 sm:p-4">
              <div className="grid grid-cols-7 mb-2">
                {DAYS.map((d) => (
                  <div
                    key={d}
                    className="text-center text-[10px] font-bold uppercase tracking-wider text-gray-400 py-1"
                  >
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {cells.map((day, i) => {
                  if (day === null) return <div key={`empty-${i}`} />;
                  const dateStr = toDateStr(day);
                  const dayMeetings = meetingsOnDateStr(dateStr);
                  const hasItems = dayMeetings.length > 0;
                  const todayCell = isToday(day);
                  const isSelected = selectedDateStr === dateStr;
                  return (
                    <button
                      type="button"
                      key={day}
                      onClick={() => setSelectedDateStr(isSelected ? null : dateStr)}
                      className={`min-h-[68px] sm:min-h-[82px] w-full text-left p-1.5 rounded-xl transition-all cursor-pointer flex flex-col justify-start focus:outline-none ${
                        todayCell
                          ? `bg-indigo-600 text-white ${
                              isSelected
                                ? "ring-2 ring-indigo-900 ring-offset-2"
                                : "hover:bg-indigo-700"
                            }`
                          : isSelected
                          ? "bg-indigo-100 ring-2 ring-indigo-500"
                          : hasItems
                          ? "bg-indigo-50 hover:bg-indigo-100"
                          : "hover:bg-gray-100/80"
                      }`}
                    >
                      <div className="flex items-center justify-between w-full mb-1">
                        <span
                          className={`text-[11px] font-bold leading-none ${
                            todayCell
                              ? "text-white"
                              : isSelected
                              ? "text-indigo-800"
                              : "text-gray-700"
                          }`}
                        >
                          {day}
                        </span>
                        {hasItems && (
                          <span
                            className={`text-[9px] font-bold px-1 rounded-full leading-tight ${
                              todayCell
                                ? "bg-white/25 text-white"
                                : "bg-indigo-600/10 text-indigo-700"
                            }`}
                          >
                            {dayMeetings.length}
                          </span>
                        )}
                      </div>

                      {dayMeetings.slice(0, 2).map((m) => {
                        const completed = m.status === "Completed";
                        const cancelled = m.status === "Cancelled";
                        return (
                          <div
                            key={m.id}
                            className={`w-full text-[9px] font-medium truncate px-1 py-0.5 rounded mb-0.5 flex items-center gap-0.5 ${
                              todayCell
                                ? "bg-white/20 text-white"
                                : completed
                                ? "bg-emerald-100 text-emerald-800"
                                : cancelled
                                ? "bg-gray-200 text-gray-500 line-through"
                                : "bg-blue-100 text-blue-700"
                            }`}
                          >
                            <span className="truncate">{m.title}</span>
                            {m.notes_doc_link && (
                              <FileText size={8} className="shrink-0 opacity-80" />
                            )}
                          </div>
                        );
                      })}
                      {dayMeetings.length > 2 && (
                        <div
                          className={`text-[9px] font-medium ${
                            todayCell ? "text-white/80" : "text-gray-500"
                          }`}
                        >
                          +{dayMeetings.length - 2} more
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Panel: Selected Date OR Next 14 Days */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
            {selectedDateStr ? (
              <>
                <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-gray-100 bg-indigo-50/40 shrink-0">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedDateStr(null)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 mb-0.5 cursor-pointer"
                    >
                      <ArrowLeft size={12} /> Next 14 Days
                    </button>
                    <h2 className="text-sm font-bold text-gray-900 truncate">
                      {formatReadableDate(selectedDateStr)}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCreateModal(selectedDateStr)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    <Plus size={12} /> Add
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
                  {selectedDayMeetings.length === 0 ? (
                    <div className="py-12 px-6 text-center text-gray-400 text-sm space-y-3">
                      <CalendarDays size={32} className="mx-auto text-gray-200" />
                      <p className="font-medium text-gray-600">
                        No meetings scheduled on this date
                      </p>
                      <button
                        type="button"
                        onClick={() => openCreateModal(selectedDateStr)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer"
                      >
                        <Plus size={13} /> Schedule Meeting Here
                      </button>
                    </div>
                  ) : (
                    selectedDayMeetings.map((m) => renderMeetingCard(m))
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 px-6 py-4 border-b border-gray-50 shrink-0">
                  <Clock size={15} className="text-indigo-500" />
                  <h2 className="text-sm font-bold text-gray-900">Next 14 Days</h2>
                  <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full ml-auto">
                    {upcomingMeetings.length}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
                  {upcomingMeetings.length === 0 ? (
                    <div className="py-12 px-6 text-center text-gray-400 text-sm space-y-3">
                      <CalendarDays size={32} className="mx-auto text-gray-200" />
                      <p>No upcoming meetings in the next 14 days.</p>
                      <button
                        type="button"
                        onClick={() => openCreateModal()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer"
                      >
                        <Plus size={13} /> Schedule First Meeting
                      </button>
                    </div>
                  ) : (
                    upcomingMeetings.map((m) => renderMeetingCard(m, m.days))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Add / Edit Meeting Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveMeeting}
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-950 to-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold">
                  {editingId ? "Edit Meeting & Notes" : "Schedule New Meeting"}
                </h3>
                <p className="text-[11px] text-indigo-200 mt-0.5">
                  Add meeting details now and attach the meeting notes doc link after completion.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Meeting Title <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g., Weekly Executive Sync"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Time <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  >
                    <option value="Scheduled">Scheduled</option>
                    <option value="Completed">Completed</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Location / Meeting Link
                  </label>
                  <input
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="Boardroom or Zoom/Meet URL"
                    className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Attendees
                </label>
                <input
                  value={formAttendees}
                  onChange={(e) => setFormAttendees(e.target.value)}
                  placeholder="e.g., Chairman, Finance Head, Operations"
                  className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Agenda / Summary
                </label>
                <textarea
                  rows={2}
                  value={formAgenda}
                  onChange={(e) => setFormAgenda(e.target.value)}
                  placeholder="Brief agenda or key discussion points..."
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 resize-y"
                />
              </div>

              {/* Meeting Notes Doc Link */}
              <div
                className={`p-3.5 rounded-2xl border ${
                  formStatus === "Completed"
                    ? "bg-emerald-50/70 border-emerald-200"
                    : "bg-slate-50 border-slate-200"
                }`}
              >
                <label className="block text-xs font-extrabold text-slate-800 mb-1.5 flex items-center gap-1.5">
                  <FileText
                    size={13}
                    className={
                      formStatus === "Completed"
                        ? "text-emerald-600"
                        : "text-indigo-600"
                    }
                  />
                  Meeting Notes Doc Link
                </label>
                <input
                  type="text"
                  value={formNotesLink}
                  onChange={(e) => setFormNotesLink(e.target.value)}
                  placeholder="https://docs.google.com/document/d/..."
                  className="w-full px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Paste a Google Docs, OneDrive, Notion, or PDF link after the meeting finishes.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm disabled:opacity-60 cursor-pointer"
              >
                {saving
                  ? "Saving..."
                  : editingId
                  ? "Save Changes"
                  : "Schedule Meeting"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Change Calendar Password Modal */}
      {pwModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleChangePassword}
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-950 to-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <KeyRound size={16} className="text-indigo-300" />
                  Change Calendar Password
                </h3>
                <p className="text-[11px] text-indigo-200 mt-0.5">
                  Updates the separate login password for /calender only.
                </p>
              </div>
              <button
                type="button"
                disabled={pwBusy}
                onClick={() => setPwModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {pwError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {pwError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  New Password (min 6 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={pwBusy}
                onClick={() => setPwModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pwBusy}
                className="px-5 py-2 rounded-xl text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm disabled:opacity-60 cursor-pointer"
              >
                {pwBusy ? "Updating..." : "Update Password"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
