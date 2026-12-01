"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  Calendar, Clock, CheckCircle2, AlertTriangle, UserX, Users,
  Download, RefreshCw, Search, Edit3, X, Check, CalendarDays
} from "lucide-react";
import { API_BASE, getAuthHeaders } from "@/lib/api";

interface DailyAttendanceRow {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  job_title?: string;
  attendance_id?: string | null;
  date: string;
  check_in_time?: string | null;
  check_out_time?: string | null;
  status: string;
  late_minutes: number;
  notes?: string;
  marked_by?: string;
  hours_worked?: number | null;
}

interface MonthlySummaryRow {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  job_title?: string;
  present_days: number;
  late_days: number;
  half_days: number;
  leave_days: number;
  total_attended: number;
  total_late_minutes: number;
  last_check_in?: string | null;
}

interface AttendanceSummary {
  totalMembers: number;
  presentCount: number;
  lateCount: number;
  halfDayCount: number;
  onLeaveCount: number;
  absentCount: number;
  attendedCount: number;
  attendanceRate: number;
}

function formatLocalTime(iso?: string | null, tz = "Asia/Karachi") {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
}

function getInitials(name?: string) {
  if (!name) return "U";
  return name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase();
}

export default function AttendancePanel() {
  const todayStr = useMemo(() => {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const g = (t: string) => parts.find((p) => p.type === t)?.value || "01";
    return `${g("year")}-${g("month")}-${g("day")}`;
  }, []);

  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [selectedMonth, setSelectedMonth] = useState(todayStr.slice(0, 7));
  const [viewMode, setViewMode] = useState<"daily" | "monthly">("daily");
  const [statusFilter, setStatusFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [timezone, setTimezone] = useState("Asia/Karachi");
  const [cutoffTime, setCutoffTime] = useState("09:30");

  const [summary, setSummary] = useState<AttendanceSummary>({
    totalMembers: 0,
    presentCount: 0,
    lateCount: 0,
    halfDayCount: 0,
    onLeaveCount: 0,
    absentCount: 0,
    attendedCount: 0,
    attendanceRate: 0,
  });
  const [dailyRecords, setDailyRecords] = useState<DailyAttendanceRow[]>([]);
  const [monthlySummary, setMonthlySummary] = useState<MonthlySummaryRow[]>([]);
  const [monthLogs, setMonthLogs] = useState<any[]>([]);

  // Manual Override Modal
  const [editingRow, setEditingRow] = useState<DailyAttendanceRow | null>(null);
  const [editStatus, setEditStatus] = useState("Present");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const fetchAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("date", selectedDate);
      params.set("month", viewMode === "monthly" ? selectedMonth : selectedDate.slice(0, 7));
      const res = await fetch(`${API_BASE}/attendance?${params.toString()}`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        setSummary(data.summary);
        setDailyRecords(data.dailyRecords || []);
        setMonthlySummary(data.monthlySummary || []);
        setMonthLogs(data.monthLogs || []);
        if (data.timezone) setTimezone(data.timezone);
        if (data.cutoffTime) setCutoffTime(data.cutoffTime);
      }
    } catch (err) {
      console.error("Failed to fetch attendance:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedMonth, viewMode]);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  const filteredDaily = useMemo(() => {
    return dailyRecords.filter((r) => {
      const matchesStatus = statusFilter === "All" || r.status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        r.full_name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        (r.role || "").toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [dailyRecords, statusFilter, search]);

  const filteredMonthly = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monthlySummary.filter(
      (r) =>
        !q ||
        r.full_name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        (r.role || "").toLowerCase().includes(q)
    );
  }, [monthlySummary, search]);

  const openEditModal = (row: DailyAttendanceRow) => {
    setEditingRow(row);
    setEditStatus(row.status || "Present");
    setEditNotes(row.notes || "");
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`${API_BASE}/attendance/manual`, {
        method: "PUT",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          userId: editingRow.user_id,
          date: selectedDate,
          status: editStatus,
          notes: editNotes,
        }),
      });
      if (res.ok) {
        setEditingRow(null);
        fetchAttendance();
      } else {
        const d = await res.json().catch(() => ({}));
        alert(d.message || "Failed to update attendance");
      }
    } catch (err: any) {
      alert(err.message || "Failed to update attendance");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleExportCsv = () => {
    let csvContent = "";
    let fileName = "";

    if (viewMode === "daily") {
      const headers = [
        "Date",
        "Employee Name",
        "Email",
        "Role",
        "Status",
        "First Login (Check-In)",
        "Check-Out",
        "Hours Worked",
        "Late Minutes",
        "Marked By",
        "Notes",
      ];
      const rows = filteredDaily.map((r) => [
        selectedDate,
        `"${(r.full_name || "").replace(/"/g, '""')}"`,
        r.email || "",
        `"${(r.role || "").replace(/"/g, '""')}"`,
        r.status,
        formatLocalTime(r.check_in_time, timezone),
        formatLocalTime(r.check_out_time, timezone),
        r.hours_worked != null ? `${r.hours_worked}` : "",
        r.late_minutes || 0,
        r.marked_by === "auto" ? "Auto (First Login)" : r.marked_by || "System",
        `"${(r.notes || "").replace(/"/g, '""')}"`,
      ]);
      csvContent = [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
      fileName = `attendance_${selectedDate}.csv`;
    } else {
      const headers = [
        "Month",
        "Employee Name",
        "Email",
        "Role",
        "Present Days",
        "Late Days",
        "Half Days",
        "On Leave",
        "Total Attended",
        "Total Late Minutes",
      ];
      const rows = filteredMonthly.map((r) => [
        selectedMonth,
        `"${(r.full_name || "").replace(/"/g, '""')}"`,
        r.email || "",
        `"${(r.role || "").replace(/"/g, '""')}"`,
        r.present_days,
        r.late_days,
        r.half_days,
        r.leave_days,
        r.total_attended,
        r.total_late_minutes,
      ]);
      csvContent = [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
      fileName = `attendance_monthly_${selectedMonth}.csv`;
    }

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getStatusBadge = (status: string, lateMins = 0) => {
    switch (status) {
      case "Present":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 size={11} /> Present
          </span>
        );
      case "Late":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
            <Clock size={11} /> Late{lateMins > 0 ? ` (+${lateMins}m)` : ""}
          </span>
        );
      case "Half Day":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-orange-50 text-orange-700 border border-orange-200">
            <AlertTriangle size={11} /> Half Day
          </span>
        );
      case "On Leave":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
            <Calendar size={11} /> On Leave
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
            <UserX size={11} /> Absent
          </span>
        );
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <CalendarDays size={16} className="text-indigo-600" /> Attendance Records &amp; Live Check-In Monitor
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically marked on first login each day ({timezone}, On-Time cutoff: <strong>{cutoffTime} AM</strong>).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode("daily")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === "daily" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Daily Roster
            </button>
            <button
              type="button"
              onClick={() => setViewMode("monthly")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === "monthly" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Monthly Summary
            </button>
          </div>

          {viewMode === "daily" ? (
            <input
              type="date"
              value={selectedDate}
              max={todayStr}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                setSelectedMonth(e.target.value.slice(0, 7));
              }}
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
            />
          ) : (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
            />
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            <Download size={13} /> Export CSV
          </button>

          <button
            type="button"
            onClick={fetchAttendance}
            className="p-2 text-slate-500 hover:text-slate-800 bg-slate-50 border border-slate-200 rounded-xl hover:bg-slate-100 cursor-pointer"
            title="Refresh Attendance"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Live Daily Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-slate-400">Total Active</span>
            <Users size={14} className="text-slate-500" />
          </div>
          <p className="text-xl font-black text-slate-900 mt-1">{summary.totalMembers}</p>
          <p className="text-[10px] text-slate-400">{selectedDate}</p>
        </div>

        <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-2xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-emerald-700">Present</span>
            <CheckCircle2 size={14} className="text-emerald-600" />
          </div>
          <p className="text-xl font-black text-emerald-900 mt-1">{summary.presentCount}</p>
          <p className="text-[10px] text-emerald-600 font-semibold">On time (≤ {cutoffTime})</p>
        </div>

        <div className="bg-amber-50/50 border border-amber-200/80 rounded-2xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-amber-700">Late</span>
            <Clock size={14} className="text-amber-600" />
          </div>
          <p className="text-xl font-black text-amber-900 mt-1">{summary.lateCount}</p>
          <p className="text-[10px] text-amber-600 font-semibold">After {cutoffTime} AM</p>
        </div>

        <div className="bg-rose-50/50 border border-rose-200/80 rounded-2xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-rose-700">Absent / Leave</span>
            <UserX size={14} className="text-rose-600" />
          </div>
          <p className="text-xl font-black text-rose-900 mt-1">
            {summary.absentCount} <span className="text-xs font-bold text-sky-700">/ {summary.onLeaveCount}L</span>
          </p>
          <p className="text-[10px] text-rose-600 font-semibold">Not checked in</p>
        </div>

        <div className="bg-indigo-50/60 border border-indigo-200/80 rounded-2xl p-3.5 shadow-xs col-span-2 md:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-indigo-700">Rate</span>
            <Calendar size={14} className="text-indigo-600" />
          </div>
          <p className="text-xl font-black text-indigo-900 mt-1">{summary.attendanceRate}%</p>
          <p className="text-[10px] text-indigo-600 font-semibold">
            {summary.attendedCount} of {summary.totalMembers} logged in
          </p>
        </div>
      </div>

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee by name, email, or role..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
          />
        </div>

        {viewMode === "daily" && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {["All", "Present", "Late", "Half Day", "On Leave", "Absent"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                  statusFilter === st
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* DAILY ROSTER TABLE */}
      {viewMode === "daily" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">First Login (Check-In)</th>
                  <th className="py-3 px-4">Check-Out</th>
                  <th className="py-3 px-4">Hours</th>
                  <th className="py-3 px-4">Source / Notes</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      Loading attendance records...
                    </td>
                  </tr>
                ) : filteredDaily.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      No matching attendance records found for {selectedDate}.
                    </td>
                  </tr>
                ) : (
                  filteredDaily.map((row) => (
                    <tr key={row.user_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white font-bold flex items-center justify-center text-[11px] flex-shrink-0">
                            {getInitials(row.full_name)}
                          </div>
                          <div>
                            <p className="font-bold text-slate-900">{row.full_name}</p>
                            <p className="text-[11px] text-slate-400">{row.role} • {row.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">{getStatusBadge(row.status, row.late_minutes)}</td>
                      <td className="py-3 px-4 font-semibold text-slate-800">
                        {formatLocalTime(row.check_in_time, timezone)}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {formatLocalTime(row.check_out_time, timezone)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-700">
                        {row.hours_worked != null ? `${row.hours_worked} hrs` : "—"}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[11px]">
                          <span className="text-slate-500 font-medium">
                            {row.marked_by === "auto"
                              ? "Auto (First Login)"
                              : row.marked_by === "system"
                              ? "No login recorded"
                              : `Edited by ${row.marked_by}`}
                          </span>
                          {row.notes && (
                            <p className="text-slate-700 mt-0.5 italic">&ldquo;{row.notes}&rdquo;</p>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-colors cursor-pointer"
                        >
                          <Edit3 size={12} /> Edit
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MONTHLY SUMMARY TABLE */}
      {viewMode === "monthly" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4 text-center">Present</th>
                  <th className="py-3 px-4 text-center">Late</th>
                  <th className="py-3 px-4 text-center">Half Day</th>
                  <th className="py-3 px-4 text-center">On Leave</th>
                  <th className="py-3 px-4 text-center">Total Attended</th>
                  <th className="py-3 px-4 text-center">Total Late Mins</th>
                  <th className="py-3 px-4">Last Check-In</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Loading monthly summary...
                    </td>
                  </tr>
                ) : filteredMonthly.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      No records for {selectedMonth}.
                    </td>
                  </tr>
                ) : (
                  filteredMonthly.map((row) => (
                    <tr key={row.user_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white font-bold flex items-center justify-center text-[11px] flex-shrink-0">
                            {getInitials(row.full_name)}
                          </div>
                          <div>
                            <p className="font-bold text-slate-900">{row.full_name}</p>
                            <p className="text-[11px] text-slate-400">{row.role}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center font-bold text-emerald-700">{row.present_days}</td>
                      <td className="py-3 px-4 text-center font-bold text-amber-700">{row.late_days}</td>
                      <td className="py-3 px-4 text-center font-bold text-orange-700">{row.half_days}</td>
                      <td className="py-3 px-4 text-center font-bold text-sky-700">{row.leave_days}</td>
                      <td className="py-3 px-4 text-center">
                        <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-extrabold">
                          {row.total_attended} days
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center text-slate-600">
                        {row.total_late_minutes > 0 ? `${row.total_late_minutes} min` : "0 min"}
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {row.last_check_in
                          ? `${new Date(row.last_check_in).toLocaleDateString()} • ${formatLocalTime(row.last_check_in, timezone)}`
                          : "Never"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {monthLogs.length > 0 && (
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500">
              Showing {filteredMonthly.length} employees ({monthLogs.length} total attendance logs in {selectedMonth}).
            </div>
          )}
        </div>
      )}

      {/* Manual Override Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Edit Attendance Record</h4>
                <p className="text-xs text-slate-500">
                  {editingRow.full_name} • {selectedDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveManual} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Attendance Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                >
                  <option value="Present">Present (On Time)</option>
                  <option value="Late">Late</option>
                  <option value="Half Day">Half Day</option>
                  <option value="On Leave">On Leave</option>
                  <option value="Absent">Absent</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Admin Note / Reason</label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="e.g., Approved medical leave, client visit, manual correction..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  <Check size={13} /> {savingEdit ? "Saving..." : "Save Attendance"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
