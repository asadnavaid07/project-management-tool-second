"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  MessageSquarePlus,
  Lightbulb,
  MessageSquareText,
  AlertCircle,
  HeartHandshake,
  Search,
  RefreshCw,
  Send,
  Trash2,
  CheckCircle2,
  Clock,
  ShieldCheck,
  EyeOff,
  X,
  Reply,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { API_BASE } from "@/lib/api";

interface SuggestionItem {
  id: string;
  type: string;
  category: string;
  title: string;
  message: string;
  is_anonymous: boolean;
  status: string;
  admin_response?: string;
  responded_by_name?: string | null;
  responded_at?: string | null;
  author_id?: string | null;
  author_name: string;
  author_role?: string;
  is_mine?: boolean;
  created_at: string;
}

const TYPES = ["Suggestion", "Remark", "Issue", "Appreciation"];
const CATEGORIES = [
  "General",
  "Workplace",
  "Process",
  "Portal / IT",
  "Management",
  "Other",
];
const STATUSES = ["Open", "Under Review", "Implemented", "Acknowledged"];

function getAuthHeaders(): HeadersInit {
  if (typeof window === "undefined") return {};
  const token = localStorage.getItem("token") || localStorage.getItem("accessToken") || "";
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function TypeBadge({ type }: { type: string }) {
  switch (type) {
    case "Suggestion":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
          <Lightbulb size={11} /> Suggestion
        </span>
      );
    case "Remark":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
          <MessageSquareText size={11} /> Remark
        </span>
      );
    case "Issue":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
          <AlertCircle size={11} /> Issue
        </span>
      );
    case "Appreciation":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <HeartHandshake size={11} /> Appreciation
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
          {type}
        </span>
      );
  }
}

function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "Implemented":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 size={11} /> Implemented
        </span>
      );
    case "Acknowledged":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
          <CheckCircle2 size={11} /> Acknowledged
        </span>
      );
    case "Under Review":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
          <Clock size={11} /> Under Review
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
          <Clock size={11} /> Open
        </span>
      );
  }
}

export default function SuggestionsPage() {
  const { user } = useAuth();
  const roleLower = (user?.role || "").toLowerCase();
  const isAdminOrChairman =
    roleLower.includes("admin") || roleLower.includes("chairman");

  const [items, setItems] = useState<SuggestionItem[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    suggestions: 0,
    remarks: 0,
    resolved: 0,
  });
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");

  // New Post Form
  const [showComposer, setShowComposer] = useState(false);
  const [formType, setFormType] = useState("Suggestion");
  const [formCategory, setFormCategory] = useState("General");
  const [formTitle, setFormTitle] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [formAnonymous, setFormAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [toast, setToast] = useState("");

  // Admin Response Modal
  const [respondingItem, setRespondingItem] = useState<SuggestionItem | null>(null);
  const [respStatus, setRespStatus] = useState("Under Review");
  const [respText, setRespText] = useState("");
  const [respBusy, setRespBusy] = useState(false);

  const fetchSuggestions = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (typeFilter !== "All") qs.set("type", typeFilter);
      if (statusFilter !== "All") qs.set("status", statusFilter);
      if (search.trim()) qs.set("search", search.trim());

      const res = await fetch(`${API_BASE}/suggestions?${qs.toString()}`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        setItems(data.suggestions || []);
        if (data.summary) setSummary(data.summary);
      }
    } catch (err) {
      console.error("Failed to fetch suggestions:", err);
    } finally {
      setLoading(false);
    }
  }, [typeFilter, statusFilter, search]);

  useEffect(() => {
    if (user) {
      fetchSuggestions();
    }
  }, [user, fetchSuggestions]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (formTitle.trim().length < 3) {
      setFormError("Please enter a short title (at least 3 characters).");
      return;
    }
    if (formMessage.trim().length < 5) {
      setFormError("Please write your suggestion or remark details.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/suggestions`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          type: formType,
          category: formCategory,
          title: formTitle.trim(),
          message: formMessage.trim(),
          is_anonymous: formAnonymous,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to post.");
      }

      setFormTitle("");
      setFormMessage("");
      setFormAnonymous(false);
      setShowComposer(false);
      setToast(`${formType} posted successfully!`);
      setTimeout(() => setToast(""), 4000);
      await fetchSuggestions();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to submit.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminRespond = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!respondingItem) return;
    setRespBusy(true);
    try {
      const res = await fetch(`${API_BASE}/suggestions/${respondingItem.id}/status`, {
        method: "PATCH",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          status: respStatus,
          admin_response: respText.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to update.");
      }
      setRespondingItem(null);
      setRespText("");
      setToast("Response saved and status updated.");
      setTimeout(() => setToast(""), 4000);
      await fetchSuggestions();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to update.");
    } finally {
      setRespBusy(false);
    }
  };

  const handleDelete = async (item: SuggestionItem) => {
    if (!window.confirm(`Delete "${item.title}"?`)) return;
    try {
      const res = await fetch(`${API_BASE}/suggestions/${item.id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to delete.");
      }
      setToast("Entry deleted.");
      setTimeout(() => setToast(""), 3000);
      await fetchSuggestions();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete.");
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1300px] mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-2.5 py-1 rounded-md">
            <MessageSquarePlus size={12} /> Open Team Feedback
          </span>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1.5">
            Remarks &amp; Suggestions
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Share ideas, remarks, process improvements, or feedback openly with the team and management.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormError("");
            setShowComposer((prev) => !prev);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs sm:text-sm font-extrabold shadow-md shadow-indigo-500/20 transition-all cursor-pointer shrink-0"
        >
          {showComposer ? <X size={16} /> : <MessageSquarePlus size={16} />}
          {showComposer ? "Close Form" : "Post Remark / Suggestion"}
        </button>
      </div>

      {/* Toast */}
      {toast && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
            <span>{toast}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast("")}
            className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">Total Posts</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{summary.total}</p>
        </div>
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-indigo-700">Suggestions</p>
          <p className="text-2xl font-black text-indigo-900 mt-1">{summary.suggestions}</p>
        </div>
        <div className="bg-sky-50/70 border border-sky-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-sky-700">Remarks</p>
          <p className="text-2xl font-black text-sky-900 mt-1">{summary.remarks}</p>
        </div>
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-emerald-700">
            Implemented / Acknowledged
          </p>
          <p className="text-2xl font-black text-emerald-900 mt-1">{summary.resolved}</p>
        </div>
      </div>

      {/* Composer Card */}
      {showComposer && (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-3xl border border-indigo-200 shadow-lg p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                New Remark or Suggestion
              </h2>
              <p className="text-xs text-slate-500">
                Everyone in the portal can contribute ideas to help improve Al Rahim Group.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowComposer(false)}
              className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {formError}
            </div>
          )}

          {/* Type & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Type</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setFormType(t)}
                    className={`px-2.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      formType === t
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Category</label>
              <select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className="w-full px-3.5 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Subject / Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="e.g., Add weekly summary export or improve meeting room booking"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
            />
          </div>

          {/* Message */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Details <span className="text-rose-500">*</span>
            </label>
            <textarea
              required
              rows={4}
              value={formMessage}
              onChange={(e) => setFormMessage(e.target.value)}
              placeholder="Describe your suggestion, remark, or feedback clearly..."
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 resize-y"
            />
          </div>

          {/* Anonymous Toggle & Submit */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formAnonymous}
                onChange={(e) => setFormAnonymous(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <EyeOff size={14} className="text-slate-400" />
              <span>Post anonymously (hide my name from other members)</span>
            </label>

            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={() => setShowComposer(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm disabled:opacity-60 cursor-pointer"
              >
                <Send size={14} />
                {submitting ? "Posting..." : "Submit Post"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search suggestions, remarks, categories, authors..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none cursor-pointer"
          >
            <option value="All">All Types</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none cursor-pointer"
          >
            <option value="All">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={fetchSuggestions}
            className="p-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer"
            title="Refresh"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Feed */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-400">
          Loading remarks &amp; suggestions...
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
            <MessageSquarePlus size={22} />
          </div>
          <p className="text-sm font-bold text-slate-800">No remarks or suggestions yet</p>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Be the first to share a suggestion, remark, or improvement idea with the team.
          </p>
          <button
            type="button"
            onClick={() => setShowComposer(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
          >
            <MessageSquarePlus size={14} /> Post Now
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const canDelete = Boolean(item.is_mine || isAdminOrChairman);
            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3 hover:border-slate-300 transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <TypeBadge type={item.type} />
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                      {item.category}
                    </span>
                    <StatusBadge status={item.status} />
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isAdminOrChairman && (
                      <button
                        type="button"
                        onClick={() => {
                          setRespondingItem(item);
                          setRespStatus(item.status || "Under Review");
                          setRespText(item.admin_response || "");
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer"
                      >
                        <Reply size={12} /> Respond
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="p-1.5 rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="text-base font-extrabold text-slate-900">{item.title}</h3>
                  <p className="text-sm text-slate-600 mt-1 whitespace-pre-wrap leading-relaxed">
                    {item.message}
                  </p>
                </div>

                {/* Official Management Response */}
                {item.admin_response && (
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-extrabold text-emerald-800 inline-flex items-center gap-1">
                        <ShieldCheck size={13} /> Management Response
                        {item.responded_by_name ? ` • ${item.responded_by_name}` : ""}
                      </span>
                      {item.responded_at && (
                        <span className="text-emerald-700/70 text-[10px]">
                          {new Date(item.responded_at).toLocaleString()}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-emerald-950 whitespace-pre-wrap">
                      {item.admin_response}
                    </p>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-600">
                    Posted by {item.author_name}
                    {item.author_role ? ` • ${item.author_role}` : ""}
                  </span>
                  <span>{new Date(item.created_at).toLocaleString()}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Admin Response Modal */}
      {isAdminOrChairman && respondingItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAdminRespond}
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-950 to-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <ShieldCheck size={17} className="text-emerald-400" />
                  Management Response
                </h3>
                <p className="text-[11px] text-indigo-200 truncate max-w-sm mt-0.5">
                  {respondingItem.title}
                </p>
              </div>
              <button
                type="button"
                disabled={respBusy}
                onClick={() => setRespondingItem(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Status</label>
                <select
                  value={respStatus}
                  onChange={(e) => setRespStatus(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Official Remark / Reply
                </label>
                <textarea
                  rows={4}
                  value={respText}
                  onChange={(e) => setRespText(e.target.value)}
                  placeholder="Write an official response or action plan..."
                  className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 resize-y"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={respBusy}
                onClick={() => setRespondingItem(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={respBusy}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-60 cursor-pointer"
              >
                {respBusy ? "Saving..." : "Save Response"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
