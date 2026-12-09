"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  Megaphone,
  Plus,
  Search,
  Pin,
  Edit3,
  Trash2,
  X,
  Check,
  AlertTriangle,
  Sparkles,
  Calendar,
  Eye,
  EyeOff,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { API_BASE, getAuthHeaders } from "@/lib/api";

interface AnnouncementItem {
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
  updated_at?: string;
}

const CATEGORIES = ["General", "HR", "Policy", "Event", "System", "Operations"];
const PRIORITIES: ("Normal" | "Important" | "Urgent")[] = ["Normal", "Important", "Urgent"];

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const roleLower = (user?.role || "").toLowerCase();
  const canManage =
    roleLower.includes("admin") ||
    roleLower.includes("manager") ||
    roleLower.includes("executive") ||
    roleLower.includes("lead");

  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState<"All" | "Active" | "Inactive">("All");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AnnouncementItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    title: "",
    message: "",
    priority: "Normal" as "Normal" | "Important" | "Urgent",
    category: "General",
    is_pinned: false,
    expires_at: "",
  });

  const fetchAnnouncements = useCallback(async () => {
    setLoading(true);
    try {
      const qs = canManage ? "?includeInactive=true" : "";
      const res = await fetch(`${API_BASE}/announcements${qs}`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Array.isArray(data.announcements)) {
        setAnnouncements(data.announcements);
      }
    } catch (err) {
      console.error("Failed to load announcements:", err);
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    fetchAnnouncements();
  }, [fetchAnnouncements]);

  const filtered = useMemo(() => {
    return announcements.filter((a) => {
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        a.title.toLowerCase().includes(q) ||
        a.message.toLowerCase().includes(q) ||
        (a.category || "").toLowerCase().includes(q) ||
        (a.created_by_name || "").toLowerCase().includes(q);

      const matchesPriority = priorityFilter === "All" || a.priority === priorityFilter;
      const matchesStatus =
        !canManage ||
        statusFilter === "All" ||
        (statusFilter === "Active" ? a.is_active : !a.is_active);

      return matchesSearch && matchesPriority && matchesStatus;
    });
  }, [announcements, search, priorityFilter, statusFilter, canManage]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormError("");
    setForm({
      title: "",
      message: "",
      priority: "Normal",
      category: "General",
      is_pinned: false,
      expires_at: "",
    });
    setModalOpen(true);
  };

  const openEditModal = (item: AnnouncementItem) => {
    setEditingItem(item);
    setFormError("");
    setForm({
      title: item.title,
      message: item.message,
      priority: item.priority || "Normal",
      category: item.category || "General",
      is_pinned: Boolean(item.is_pinned),
      expires_at: item.expires_at || "",
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.message.trim()) {
      setFormError("Title and message are required.");
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      const url = editingItem
        ? `${API_BASE}/announcements/${editingItem.id}`
        : `${API_BASE}/announcements`;
      const method = editingItem ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: getAuthHeaders(),
        body: JSON.stringify({
          title: form.title.trim(),
          message: form.message.trim(),
          priority: form.priority,
          category: form.category,
          is_pinned: form.is_pinned,
          expires_at: form.expires_at || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to save announcement.");
      }

      setModalOpen(false);
      fetchAnnouncements();
    } catch (err: any) {
      setFormError(err.message || "Failed to save announcement.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: AnnouncementItem) => {
    try {
      const res = await fetch(`${API_BASE}/announcements/${item.id}`, {
        method: "PATCH",
        headers: getAuthHeaders(),
        body: JSON.stringify({ is_active: !item.is_active }),
      });
      if (res.ok) fetchAnnouncements();
    } catch {
      // Ignore
    }
  };

  const handleTogglePin = async (item: AnnouncementItem) => {
    try {
      const res = await fetch(`${API_BASE}/announcements/${item.id}`, {
        method: "PATCH",
        headers: getAuthHeaders(),
        body: JSON.stringify({ is_pinned: !item.is_pinned }),
      });
      if (res.ok) fetchAnnouncements();
    } catch {
      // Ignore
    }
  };

  const handleDelete = async (item: AnnouncementItem) => {
    if (!confirm(`Delete announcement "${item.title}"?`)) return;
    try {
      const res = await fetch(`${API_BASE}/announcements/${item.id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      if (res.ok) fetchAnnouncements();
    } catch {
      // Ignore
    }
  };

  const priorityStyles = (p: string) => {
    switch (p) {
      case "Urgent":
        return {
          badge: "bg-rose-50 text-rose-700 border-rose-200",
          border: "border-l-4 border-l-rose-500",
          icon: <AlertTriangle size={16} className="text-rose-600" />,
          iconBg: "bg-rose-50 border-rose-100",
        };
      case "Important":
        return {
          badge: "bg-amber-50 text-amber-700 border-amber-200",
          border: "border-l-4 border-l-amber-500",
          icon: <Sparkles size={16} className="text-amber-600" />,
          iconBg: "bg-amber-50 border-amber-100",
        };
      default:
        return {
          badge: "bg-indigo-50 text-indigo-700 border-indigo-200",
          border: "border-l-4 border-l-indigo-500",
          icon: <Megaphone size={16} className="text-indigo-600" />,
          iconBg: "bg-indigo-50 border-indigo-100",
        };
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-md">
            <Megaphone size={12} /> Company Broadcasts
          </span>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1.5">
            Announcements
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Active announcements are automatically displayed in the Dashboard slider for all team members.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchAnnouncements}
            className="p-2.5 text-slate-500 hover:text-slate-800 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-xs cursor-pointer"
            title="Refresh"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-xl font-bold text-xs shadow-sm shadow-indigo-200 transition-colors cursor-pointer"
            >
              <Plus size={14} /> New Announcement
            </button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search announcements by title, message, or category..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {["All", ...PRIORITIES].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPriorityFilter(p)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                priorityFilter === p
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {p}
            </button>
          ))}

          {canManage && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-50 border border-slate-200 text-slate-700 outline-none cursor-pointer"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active (On Slider)</option>
              <option value="Inactive">Hidden</option>
            </select>
          )}
        </div>
      </div>

      {/* Announcements List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400 text-sm">
          Loading announcements...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-14 text-center">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-500 flex items-center justify-center mx-auto mb-3">
            <Megaphone size={22} />
          </div>
          <h3 className="text-sm font-bold text-slate-800">No announcements yet</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {canManage
              ? "Publish your first company announcement and it will immediately appear in the Dashboard slider for everyone."
              : "There are no active announcements at the moment."}
          </p>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
            >
              <Plus size={13} /> Post Announcement
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {filtered.map((item) => {
            const st = priorityStyles(item.priority);
            return (
              <div
                key={item.id}
                className={`bg-white rounded-2xl border border-slate-200 shadow-xs p-5 transition-all hover:shadow-md ${
                  st.border
                } ${!item.is_active ? "opacity-60" : ""}`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${st.iconBg}`}
                    >
                      {st.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span
                          className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${st.badge}`}
                        >
                          {item.priority}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          {item.category || "General"}
                        </span>
                        {item.is_pinned && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                            <Pin size={10} /> Pinned
                          </span>
                        )}
                        {!item.is_active && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                            Hidden from Slider
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
                      <p className="text-sm text-slate-600 mt-1.5 whitespace-pre-wrap leading-relaxed">
                        {item.message}
                      </p>

                      <div className="flex items-center gap-4 mt-3 text-[11px] text-slate-400 flex-wrap">
                        <span>
                          Posted by <strong className="text-slate-600">{item.created_by_name || "Management"}</strong>
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar size={11} />
                          {new Date(item.created_at).toLocaleString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {item.expires_at && (
                          <span className="text-amber-600 font-semibold">
                            Expires: {item.expires_at}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePin(item)}
                        className={`p-2 rounded-xl border text-xs transition-colors cursor-pointer ${
                          item.is_pinned
                            ? "bg-indigo-50 border-indigo-200 text-indigo-600"
                            : "bg-white border-slate-200 text-slate-400 hover:text-indigo-600"
                        }`}
                        title={item.is_pinned ? "Unpin" : "Pin to top"}
                      >
                        <Pin size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        className={`p-2 rounded-xl border text-xs transition-colors cursor-pointer ${
                          item.is_active
                            ? "bg-emerald-50 border-emerald-200 text-emerald-600"
                            : "bg-slate-50 border-slate-200 text-slate-400"
                        }`}
                        title={item.is_active ? "Visible on Dashboard Slider (click to hide)" : "Hidden (click to show on slider)"}
                      >
                        {item.is_active ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-indigo-600 hover:border-indigo-200 transition-colors cursor-pointer"
                        title="Edit Announcement"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-200 transition-colors cursor-pointer"
                        title="Delete Announcement"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Announcement Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingItem ? "Edit Announcement" : "Post New Announcement"}
                </h3>
                <p className="text-xs text-slate-500">
                  Will appear in the Dashboard announcement slider for all users.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Announcement Title *
                </label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g., Office Timing Update / Quarterly All-Hands Meeting"
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Message *
                </label>
                <textarea
                  required
                  rows={4}
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                  placeholder="Write the announcement details here..."
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Priority</label>
                  <select
                    value={form.priority}
                    onChange={(e) => setForm({ ...form, priority: e.target.value as any })}
                    className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Expiry Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={form.expires_at}
                    onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  />
                </div>

                <label className="flex items-center gap-2 pt-5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.is_pinned}
                    onChange={(e) => setForm({ ...form, is_pinned: e.target.checked })}
                    className="w-4 h-4 rounded text-indigo-600 border-slate-300"
                  />
                  <span className="text-xs font-bold text-slate-700">Pin to top of slider</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  <Check size={13} />
                  {saving ? "Saving..." : editingItem ? "Update Announcement" : "Publish Announcement"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
