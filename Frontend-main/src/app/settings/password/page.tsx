"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  LockKeyhole,
  Loader2,
  AlertCircle,
  KeyRound,
  RefreshCw,
  Copy,
  Check,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { API_BASE } from "@/lib/api";

interface MemberRow {
  id: string;
  full_name: string;
  email: string;
  role: string;
  is_active: boolean;
}

function generateStrongPassword(length = 12): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  return Array.from({ length }, () =>
    chars.charAt(Math.floor(Math.random() * chars.length))
  ).join("");
}

export default function ChangePasswordPage() {
  const router = useRouter();
  const { user } = useAuth();
  const roleLower = (user?.role || "").toLowerCase();
  const isAdmin =
    user?.role === "System Administrator" || roleLower === "system administrator";

  // Self password rotation state
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [copiedSelf, setCopiedSelf] = useState(false);

  // Admin: Rotate any user's password
  const [users, setUsers] = useState<MemberRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [adminNewPassword, setAdminNewPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminError, setAdminError] = useState("");
  const [adminResult, setAdminResult] = useState<{
    name: string;
    email: string;
    password: string;
  } | null>(null);
  const [copiedAdmin, setCopiedAdmin] = useState(false);

  const getToken = () =>
    typeof window !== "undefined"
      ? localStorage.getItem("token") || localStorage.getItem("accessToken") || ""
      : "";

  const fetchUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    try {
      const res = await fetch(`${API_BASE}/users`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      setUsers(data.users || data.data || []);
    } catch {
      // Ignore
    } finally {
      setLoadingUsers(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) fetchUsers();
  }, [isAdmin, fetchUsers]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.full_name || "").toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        (u.role || "").toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const handleGenerateSelf = () => {
    const p = generateStrongPassword(12);
    setPassword(p);
    setConfirmPassword(p);
    setShowPassword(true);
    setShowConfirmPassword(true);
    setError("");
  };

  const handleCopy = async (text: string, which: "self" | "admin") => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "self") {
        setCopiedSelf(true);
        setTimeout(() => setCopiedSelf(false), 2000);
      } else {
        setCopiedAdmin(true);
        setTimeout(() => setCopiedAdmin(false), 2000);
      }
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!password || !confirmPassword) {
      setError("Please enter your new password.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }

    const token = getToken();
    if (!token) {
      router.push("/login");
      return;
    }

    try {
      setLoading(true);
      const response = await fetch(`${API_BASE}/auth/change-password`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ password, confirmPassword }),
      });

      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        router.push("/login");
        return;
      }
      if (!response.ok) {
        throw new Error(data?.message || "Failed to rotate password.");
      }

      setSuccess(data?.message || "Password rotated successfully.");
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  const handleAdminRotate = async (targetUser: MemberRow, useAuto = false) => {
    setAdminError("");
    setAdminResult(null);

    const chosenPassword = useAuto ? generateStrongPassword(12) : adminNewPassword.trim();
    if (!chosenPassword || chosenPassword.length < 8) {
      setAdminError("Password must be at least 8 characters (or click Auto-Generate).");
      return;
    }

    setAdminBusy(true);
    try {
      const res = await fetch(`${API_BASE}/users/${targetUser.id}/password`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ newPassword: chosenPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || "Failed to rotate member password.");
      }

      setAdminResult({
        name: targetUser.full_name,
        email: targetUser.email,
        password: data.generatedPassword || chosenPassword,
      });
      setAdminNewPassword("");
      setSelectedUserId("");
    } catch (err: any) {
      setAdminError(err.message || "Failed to rotate member password.");
    } finally {
      setAdminBusy(false);
    }
  };

  return (
    <main className="p-4 sm:p-6 lg:p-8 max-w-[1200px] mx-auto space-y-6">
      <button
        type="button"
        onClick={() => router.back()}
        className="flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
      >
        <ArrowLeft size={15} /> Back
      </button>

      {/* ════════ SECTION 1: ROTATE MY PASSWORD (ALL USERS) ════════ */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-7 max-w-2xl">
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100">
              <LockKeyhole size={20} />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900">
                Rotate My Password
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Update or auto-generate a strong new password for your account.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerateSelf}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw size={13} /> Generate Strong Password
          </button>
        </div>

        {success && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-700">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-600">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              New Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter new password (min 8 characters)"
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pr-20 text-sm text-slate-900 outline-none focus:bg-white focus:border-indigo-500"
              />
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {password && (
                  <button
                    type="button"
                    onClick={() => handleCopy(password, "self")}
                    className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                    title="Copy Password"
                  >
                    {copiedSelf ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              Confirm New Password
            </label>
            <div className="relative">
              <input
                type={showConfirmPassword ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pr-11 text-sm text-slate-900 outline-none focus:bg-white focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
            {loading ? "Rotating Password..." : "Rotate My Password"}
          </button>
        </form>
      </section>

      {/* ════════ SECTION 2: ADMIN — ROTATE ANY MEMBER'S PASSWORD ════════ */}
      {isAdmin && (
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100">
                <ShieldCheck size={20} />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                  Rotate Member Passwords
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                    Admin Only
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Reset or auto-rotate the password for any employee in the organization.
                </p>
              </div>
            </div>

            <div className="relative w-full sm:w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search members..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
              />
            </div>
          </div>

          {adminError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {adminError}
            </div>
          )}

          {adminResult && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                  <CheckCircle2 size={15} /> Password Rotated for {adminResult.name} ({adminResult.email})
                </p>
                <p className="text-xs text-emerald-800 mt-1">
                  New Password:{" "}
                  <code className="px-2 py-0.5 bg-white border border-emerald-200 rounded-md font-mono font-bold text-slate-900 select-all">
                    {adminResult.password}
                  </code>
                </p>
                <p className="text-[11px] text-emerald-700 mt-0.5">
                  Copy and share this securely with the user — it will not be shown again.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(adminResult.password, "admin")}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer self-start sm:self-center whitespace-nowrap"
              >
                {copiedAdmin ? <Check size={14} /> : <Copy size={14} />}
                {copiedAdmin ? "Copied!" : "Copy Password"}
              </button>
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4 text-right">Rotate Password</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loadingUsers ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-400">
                      Loading users...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-400">
                      <Users size={18} className="mx-auto mb-1 opacity-40" />
                      No matching users found.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isExpanded = selectedUserId === u.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-bold text-slate-900">{u.full_name}</p>
                          <p className="text-[11px] text-slate-400">{u.email}</p>
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isExpanded ? (
                            <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                              <div className="relative">
                                <input
                                  type={showAdminPassword ? "text" : "password"}
                                  value={adminNewPassword}
                                  onChange={(e) => setAdminNewPassword(e.target.value)}
                                  placeholder="New password (8+)"
                                  className="w-40 px-2.5 py-1.5 pr-7 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-indigo-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowAdminPassword(!showAdminPassword)}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                                >
                                  {showAdminPassword ? <EyeOff size={12} /> : <Eye size={12} />}
                                </button>
                              </div>
                              <button
                                type="button"
                                disabled={adminBusy}
                                onClick={() => handleAdminRotate(u, false)}
                                className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                              >
                                Set
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedUserId("");
                                  setAdminNewPassword("");
                                }}
                                className="px-2 py-1.5 rounded-lg text-slate-500 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={adminBusy}
                                onClick={() => {
                                  setSelectedUserId(u.id);
                                  setAdminNewPassword("");
                                  setAdminError("");
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold cursor-pointer"
                              >
                                <KeyRound size={12} /> Set Custom
                              </button>
                              <button
                                type="button"
                                disabled={adminBusy}
                                onClick={() => handleAdminRotate(u, true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold cursor-pointer"
                              >
                                <RefreshCw size={11} /> Auto-Rotate
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
