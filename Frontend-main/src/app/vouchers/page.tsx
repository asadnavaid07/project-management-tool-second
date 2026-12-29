"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  FileCheck2,
  Upload,
  ShieldCheck,
  Lock,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Ban,
  Search,
  RefreshCw,
  Download,
  Eye,
  X,
  Settings,
  Stamp,
  History,
  FileText,
  KeyRound,
  Check,
  Plus,
  Trash2,
  ArrowLeft,
  FilePlus2,
  ArrowRight,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useProgram } from "@/context/ProgramContext";
import { API_BASE } from "@/lib/api";

interface VoucherItem {
  id: string;
  doc_type: string;
  voucher_no: string;
  payee_name: string;
  amount: string | number;
  currency: string;
  company_program?: string;
  payment_date?: string | null;
  notes?: string;
  status: string;
  original_file_name: string;
  original_mime_type: string;
  original_file_size?: number;
  stamped_file_name?: string;
  stamped_sha256?: string;
  verification_code?: string;
  stamp_position?: string;
  stamped_by_name?: string;
  stamped_at?: string;
  decision_comment?: string;
  void_reason?: string;
  uploaded_by_name?: string;
  uploaded_by_email?: string;
  created_at: string;
  has_stamped_file?: boolean;
}

interface AuditLogItem {
  id: string;
  action: string;
  actor_name?: string;
  actor_role?: string;
  comment?: string;
  created_at: string;
}

const DOC_TYPES = [
  "Payment Voucher",
  "Cheque",
  "Petty Cash",
  "Bank Transfer",
  "Invoice",
  "Purchase Order",
];

const CURRENCIES = ["PKR", "USD", "AED", "SAR", "EUR", "GBP"];

const STAMP_POSITIONS = [
  { key: "bottom-right", label: "Bottom Right" },
  { key: "bottom-left", label: "Bottom Left" },
  { key: "top-right", label: "Top Right" },
  { key: "top-left", label: "Top Left" },
  { key: "center", label: "Center" },
];

function getToken(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("token") || localStorage.getItem("accessToken") || "";
}

function getAuthOnlyHeaders(): HeadersInit {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function getJsonHeaders(): HeadersInit {
  const token = getToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "Approved":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 size={11} /> Approved
        </span>
      );
    case "Revision Requested":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
          <AlertTriangle size={11} /> Revision
        </span>
      );
    case "Rejected":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          <XCircle size={11} /> Rejected
        </span>
      );
    case "Voided":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-300">
          <Ban size={11} /> Voided
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
          <Clock size={11} /> Pending Review
        </span>
      );
  }
}

export default function VouchersPage() {
  const { user } = useAuth();
  const { programs } = useProgram();

  const roleLower = (user?.role || "").toLowerCase();
  const isAdminOrChairman = roleLower.includes("admin") || roleLower.includes("chairman");

  const [activeTab, setActiveTab] = useState<"queue" | "upload" | "settings">(
    isAdminOrChairman ? "queue" : "upload"
  );

  // Mandatory Personal PIN Gate (each user sets & uses their own personal 4–6 digit PIN)
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [pinStatusLoading, setPinStatusLoading] = useState(true);
  const [hasPersonalPin, setHasPersonalPin] = useState(false);
  const [gatePin, setGatePin] = useState("");
  const [gateConfirmPin, setGateConfirmPin] = useState("");
  const [gateError, setGateError] = useState("");
  const [gateBusy, setGateBusy] = useState(false);

  // Sync default tab once user loads
  useEffect(() => {
    if (user && !isAdminOrChairman) {
      setActiveTab("upload");
    }
  }, [user, isAdminOrChairman]);

  // Check whether this logged-in user has already set up their personal Voucher PIN
  useEffect(() => {
    if (!user || pinUnlocked) return;
    let cancelled = false;
    setPinStatusLoading(true);
    fetch(`${API_BASE}/vouchers/pin-status`, {
      headers: getAuthOnlyHeaders(),
    })
      .then((r) => r.json().catch(() => ({})))
      .then((data) => {
        if (cancelled) return;
        if (data && data.success) {
          setHasPersonalPin(Boolean(data.hasPin));
        }
      })
      .catch(() => {
        // Ignore network error; default to setup/verify flow
      })
      .finally(() => {
        if (!cancelled) setPinStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, pinUnlocked]);

  // Upload Form State
  const [uploadForm, setUploadForm] = useState({
    doc_type: "Payment Voucher",
    voucher_no: "",
    payee_name: "",
    amount: "",
    currency: "PKR",
    company_program: "",
    payment_date: new Date().toISOString().split("T")[0],
    notes: "",
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadReceipt, setUploadReceipt] = useState<{
    voucher_no: string;
    doc_type: string;
    status: string;
    created_at: string;
  } | null>(null);

  // 2-Option Mode: ask user before showing Upload vs Generate screen
  const [voucherMode, setVoucherMode] = useState<"choose" | "upload" | "generate">("choose");

  // Generate Voucher Form State
  const [genForm, setGenForm] = useState({
    doc_type: "Payment Voucher",
    voucher_no: "",
    payee_name: "",
    currency: "PKR",
    company_program: "",
    payment_date: new Date().toISOString().split("T")[0],
    payment_method: "Bank Transfer",
    bank_ref: "",
    notes: "",
  });
  const [genItems, setGenItems] = useState<Array<{ description: string; amount: string }>>([
    { description: "", amount: "" },
  ]);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");

  // Admin Queue State
  const [vouchers, setVouchers] = useState<VoucherItem[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    revision: 0,
    rejected: 0,
    voided: 0,
    approvedAmountPKR: 0,
  });
  const [loadingList, setLoadingList] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [docTypeFilter, setDocTypeFilter] = useState("All");
  const [uploadedByFilter, setUploadedByFilter] = useState("All");
  const [periodFilter, setPeriodFilter] = useState("all");
  const [uploaders, setUploaders] = useState<string[]>([]);

  // Bulk Approval State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkPin, setBulkPin] = useState("");
  const [bulkPosition, setBulkPosition] = useState("bottom-right");
  const [bulkComment, setBulkComment] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const [bulkSuccess, setBulkSuccess] = useState("");

  // Review Modal State
  const [selectedVoucher, setSelectedVoucher] = useState<VoucherItem | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [previewMode, setPreviewMode] = useState<"original" | "stamped">("original");
  const [stampPosition, setStampPosition] = useState("bottom-right");
  const [approvalPin, setApprovalPin] = useState("");
  const [decisionComment, setDecisionComment] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");

  // Stamp Settings State
  const [stampLabel, setStampLabel] = useState("Al Rahim Group — Chairman Approved");
  const [stampPreviewUrl, setStampPreviewUrl] = useState<string | null>(null);
  const [newStampFile, setNewStampFile] = useState<File | null>(null);
  const [newPin, setNewPin] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState("");

  const fetchVouchers = useCallback(async () => {
    if (!isAdminOrChairman) return;
    setLoadingList(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "All") qs.set("status", statusFilter);
      if (docTypeFilter !== "All") qs.set("docType", docTypeFilter);
      if (uploadedByFilter !== "All") qs.set("uploadedBy", uploadedByFilter);
      if (periodFilter !== "all") qs.set("period", periodFilter);
      if (search.trim()) qs.set("search", search.trim());
      const res = await fetch(`${API_BASE}/vouchers?${qs.toString()}`, {
        headers: getAuthOnlyHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        const list: VoucherItem[] = data.vouchers || [];
        setVouchers(list);
        if (data.summary) setSummary(data.summary);
        if (Array.isArray(data.uploaders)) setUploaders(data.uploaders);
        // Drop any selected IDs that are no longer visible/eligible
        const eligibleSet = new Set(
          list
            .filter((v) => v.status === "Pending" || v.status === "Revision Requested")
            .map((v) => v.id)
        );
        setSelectedIds((prev) => prev.filter((id) => eligibleSet.has(id)));
      }
    } catch (err) {
      console.error("Failed to fetch vouchers:", err);
    } finally {
      setLoadingList(false);
    }
  }, [isAdminOrChairman, statusFilter, docTypeFilter, uploadedByFilter, periodFilter, search]);

  const eligibleVouchers = vouchers.filter(
    (v) => v.status === "Pending" || v.status === "Revision Requested"
  );
  const allEligibleSelected =
    eligibleVouchers.length > 0 && eligibleVouchers.every((v) => selectedIds.includes(v.id));

  const toggleSelectAllEligible = () => {
    if (allEligibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligibleVouchers.map((v) => v.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectedVouchers = vouchers.filter((v) => selectedIds.includes(v.id));
  const hasActiveFilters =
    statusFilter !== "All" ||
    docTypeFilter !== "All" ||
    uploadedByFilter !== "All" ||
    periodFilter !== "all" ||
    search.trim() !== "";

  const clearAllFilters = () => {
    setSearch("");
    setStatusFilter("All");
    setDocTypeFilter("All");
    setUploadedByFilter("All");
    setPeriodFilter("all");
  };

  const handleBulkApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulkError("");
    setBulkSuccess("");

    if (selectedIds.length === 0) {
      setBulkError("Please select at least one pending voucher.");
      return;
    }
    if (!/^\d{4,6}$/.test(bulkPin.trim())) {
      setBulkError("Please enter your 4 to 6 digit Chairman Approval PIN.");
      return;
    }

    setBulkBusy(true);
    try {
      const res = await fetch(`${API_BASE}/vouchers/bulk-approve`, {
        method: "POST",
        headers: getJsonHeaders(),
        body: JSON.stringify({
          voucherIds: selectedIds,
          pin: bulkPin.trim(),
          stampPosition: bulkPosition,
          comment: bulkComment.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Bulk approval failed.");
      }

      setBulkSuccess(
        data.message ||
          `Approved & E-Stamped ${data.approvedCount || 0} voucher(s).`
      );
      setSelectedIds([]);
      setBulkPin("");
      setBulkComment("");
      setBulkModalOpen(false);
      await fetchVouchers();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Bulk approval failed.");
    } finally {
      setBulkBusy(false);
    }
  };

  const fetchStampSettings = useCallback(async () => {
    if (!isAdminOrChairman) return;
    try {
      const res = await fetch(`${API_BASE}/vouchers/stamp-settings`, {
        headers: getAuthOnlyHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && data.settings) {
        setStampLabel(data.settings.label || "Al Rahim Group — Chairman Approved");
        setStampPreviewUrl(data.settings.stampPreviewUrl || null);
      }
    } catch {
      // Ignore
    }
  }, [isAdminOrChairman]);

  useEffect(() => {
    if (!pinUnlocked) return;
    if (isAdminOrChairman && activeTab === "queue") {
      fetchVouchers();
    }
    if (isAdminOrChairman && activeTab === "settings") {
      fetchStampSettings();
    }
  }, [pinUnlocked, isAdminOrChairman, activeTab, fetchVouchers, fetchStampSettings]);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError("");
    setUploadReceipt(null);

    if (!selectedFile) {
      setUploadError("Please attach a PDF or scanned image (PNG/JPG).");
      return;
    }

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      fd.append("doc_type", uploadForm.doc_type);
      fd.append("voucher_no", uploadForm.voucher_no.trim());
      fd.append("payee_name", uploadForm.payee_name.trim());
      fd.append("amount", uploadForm.amount);
      fd.append("currency", uploadForm.currency);
      fd.append("company_program", uploadForm.company_program);
      fd.append("payment_date", uploadForm.payment_date);
      fd.append("notes", uploadForm.notes.trim());

      const res = await fetch(`${API_BASE}/vouchers/upload`, {
        method: "POST",
        headers: getAuthOnlyHeaders(),
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to upload voucher.");
      }

      setUploadReceipt(data.reference);
      setUploadForm({
        doc_type: "Payment Voucher",
        voucher_no: "",
        payee_name: "",
        amount: "",
        currency: "PKR",
        company_program: "",
        payment_date: new Date().toISOString().split("T")[0],
        notes: "",
      });
      setSelectedFile(null);
      if (isAdminOrChairman) {
        fetchVouchers();
      }
    } catch (err: any) {
      setUploadError(err.message || "Failed to upload voucher.");
    } finally {
      setUploading(false);
    }
  };

  const genTotal = genItems.reduce((sum, it) => sum + (parseFloat(it.amount) || 0), 0);

  const handleGenerateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenError("");
    setUploadReceipt(null);

    if (!genForm.payee_name.trim()) {
      setGenError("Payee Name is required.");
      return;
    }
    const validItems = genItems
      .map((it) => ({ description: it.description.trim(), amount: parseFloat(it.amount) || 0 }))
      .filter((it) => it.description && it.amount > 0);

    if (validItems.length === 0) {
      setGenError("Please add at least one line item with a description and positive amount.");
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch(`${API_BASE}/vouchers/generate`, {
        method: "POST",
        headers: getJsonHeaders(),
        body: JSON.stringify({
          ...genForm,
          payee_name: genForm.payee_name.trim(),
          voucher_no: genForm.voucher_no.trim() || undefined,
          notes: genForm.notes.trim(),
          items: validItems,
          amount: validItems.reduce((s, i) => s + i.amount, 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Failed to generate voucher.");
      }

      setUploadReceipt(data.reference);
      setGenForm({
        doc_type: "Payment Voucher",
        voucher_no: "",
        payee_name: "",
        currency: "PKR",
        company_program: "",
        payment_date: new Date().toISOString().split("T")[0],
        payment_method: "Bank Transfer",
        bank_ref: "",
        notes: "",
      });
      setGenItems([{ description: "", amount: "" }]);
      if (isAdminOrChairman) {
        fetchVouchers();
      }
    } catch (err: any) {
      setGenError(err.message || "Failed to generate voucher.");
    } finally {
      setGenerating(false);
    }
  };

  const openReviewModal = async (v: VoucherItem) => {
    setSelectedVoucher(v);
    setAuditLogs([]);
    setPreviewMode(v.has_stamped_file ? "stamped" : "original");
    setStampPosition(v.stamp_position || "bottom-right");
    setApprovalPin("");
    setDecisionComment("");
    setActionError("");
    setActionSuccess("");

    try {
      const res = await fetch(`${API_BASE}/vouchers/${v.id}`, {
        headers: getAuthOnlyHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setSelectedVoucher(data.voucher);
          setAuditLogs(data.auditLogs || []);
        }
      }
    } catch {
      // Ignore
    }
  };

  const handleApproveAndStamp = async () => {
    if (!selectedVoucher) return;
    if (!approvalPin.trim()) {
      setActionError("Please enter the 4–6 digit Chairman Approval PIN to apply the E-Stamp.");
      return;
    }
    setActionBusy(true);
    setActionError("");
    setActionSuccess("");
    try {
      const res = await fetch(`${API_BASE}/vouchers/${selectedVoucher.id}/approve`, {
        method: "POST",
        headers: getJsonHeaders(),
        body: JSON.stringify({
          pin: approvalPin.trim(),
          stampPosition,
          comment: decisionComment.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Failed to approve voucher.");

      setActionSuccess(`Approved & E-Stamped! Verification ID: ${data.verificationCode}`);
      setApprovalPin("");
      await openReviewModal({ ...selectedVoucher, status: "Approved", has_stamped_file: true });
      setPreviewMode("stamped");
      fetchVouchers();
    } catch (err: any) {
      setActionError(err.message || "Failed to approve voucher.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleDecision = async (action: "revision" | "reject" | "void") => {
    if (!selectedVoucher) return;
    if (!decisionComment.trim()) {
      setActionError(
        action === "void"
          ? "Please enter a reason for voiding this voucher."
          : `Please enter a comment before marking as ${action === "revision" ? "Revision Requested" : "Rejected"}.`
      );
      return;
    }
    setActionBusy(true);
    setActionError("");
    setActionSuccess("");
    try {
      const res = await fetch(`${API_BASE}/vouchers/${selectedVoucher.id}/${action}`, {
        method: "POST",
        headers: getJsonHeaders(),
        body: JSON.stringify(
          action === "void"
            ? { reason: decisionComment.trim() }
            : { comment: decisionComment.trim() }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Action failed.");

      setActionSuccess(data.message || "Updated.");
      await openReviewModal(selectedVoucher);
      fetchVouchers();
    } catch (err: any) {
      setActionError(err.message || "Action failed.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMsg("");
    try {
      const fd = new FormData();
      fd.append("label", stampLabel.trim());
      if (newPin.trim()) fd.append("newPin", newPin.trim());
      if (newStampFile) fd.append("stampImage", newStampFile);

      const res = await fetch(`${API_BASE}/vouchers/stamp-settings`, {
        method: "POST",
        headers: getAuthOnlyHeaders(),
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Failed to save settings.");

      setSettingsMsg("E-Stamp settings & Approval PIN saved successfully!");
      setNewPin("");
      setNewStampFile(null);
      fetchStampSettings();
    } catch (err: any) {
      setSettingsMsg(`Error: ${err.message || "Failed to save"}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUnlockVouchers = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = gatePin.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setGateError("Please enter a 4 to 6 digit numeric PIN.");
      return;
    }

    if (!hasPersonalPin) {
      const cleanConfirm = gateConfirmPin.trim();
      if (cleanPin !== cleanConfirm) {
        setGateError("PIN and Confirm PIN do not match.");
        return;
      }
      setGateBusy(true);
      setGateError("");
      try {
        const res = await fetch(`${API_BASE}/vouchers/setup-pin`, {
          method: "POST",
          headers: getJsonHeaders(),
          body: JSON.stringify({ pin: cleanPin, confirmPin: cleanConfirm }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.message || "Failed to create personal PIN.");
        }
        setHasPersonalPin(true);
        setPinUnlocked(true);
        setGatePin("");
        setGateConfirmPin("");
        setGateError("");
      } catch (err: any) {
        setGateError(err.message || "Failed to save personal PIN.");
      } finally {
        setGateBusy(false);
      }
      return;
    }

    setGateBusy(true);
    setGateError("");
    try {
      const res = await fetch(`${API_BASE}/vouchers/verify-pin`, {
        method: "POST",
        headers: getJsonHeaders(),
        body: JSON.stringify({ pin: cleanPin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.needsSetup) {
          setHasPersonalPin(false);
          setGatePin("");
          setGateConfirmPin("");
        }
        throw new Error(data.message || "Invalid personal PIN code. Access denied.");
      }
      setPinUnlocked(true);
      setGatePin("");
      setGateError("");
    } catch (err: any) {
      setGateError(err.message || "Invalid personal PIN code.");
    } finally {
      setGateBusy(false);
    }
  };

  const tokenParam = encodeURIComponent(getToken());

  // Wait briefly until user loads
  if (!user || (!pinUnlocked && pinStatusLoading)) {
    return (
      <div className="min-h-[calc(100dvh-100px)] flex items-center justify-center p-6 text-slate-400 text-sm">
        Loading...
      </div>
    );
  }

  if (!pinUnlocked) {
    return (
      <div className="min-h-[calc(100dvh-100px)] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200/90 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.2)] overflow-hidden">
          {/* Branded Executive Header */}
          <div className="bg-gradient-to-br from-[#0f172a] via-[#1e1b4b] to-[#0f172a] px-6 pt-8 pb-7 text-center text-white relative overflow-hidden">
            <div className="absolute -top-14 -right-14 w-44 h-44 rounded-full bg-indigo-500/20 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-14 -left-14 w-44 h-44 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />

            <div className="relative z-10 flex flex-col items-center">
              <div className="w-16 h-16 rounded-2xl bg-white p-1.5 shadow-xl ring-4 ring-white/10 mb-3 flex items-center justify-center">
                <img
                  src="/arg-logo.jpg"
                  alt="Al Rahim Group"
                  className="w-full h-full object-contain rounded-xl"
                />
              </div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.26em] text-indigo-200/90">
                Al Rahim Group
              </p>
              <h1 className="text-xl font-black tracking-tight text-white mt-1.5">
                {hasPersonalPin ? "Executive Finance Vault" : "Set Up Your Personal PIN"}
              </h1>
              <p className="text-xs text-slate-300 mt-1 max-w-xs">
                {hasPersonalPin
                  ? "Enter your personal 4–6 digit security PIN to access Vouchers & Cheques."
                  : "Create your own private 4–6 digit PIN to protect your Vouchers access. Do not share it with anyone."}
              </p>
              <span className="mt-3 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200 bg-emerald-500/15 border border-emerald-400/25 px-2.5 py-1 rounded-full">
                <Lock size={10} /> {hasPersonalPin ? "Personal PIN Protected" : "First-Time PIN Setup"}
              </span>
            </div>
          </div>

          <div className="h-1 bg-gradient-to-r from-indigo-500 via-emerald-400 to-indigo-500" />

          <form onSubmit={handleUnlockVouchers} className="p-6 sm:p-7 space-y-5">
            {gateError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold text-center">
                {gateError}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-extrabold text-slate-600 mb-2 text-center uppercase tracking-[0.16em]">
                {hasPersonalPin ? "Personal PIN Code (4–6 digits)" : "Create Personal PIN (4–6 digits)"}
              </label>
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                maxLength={6}
                required
                value={gatePin}
                onChange={(e) => setGatePin(e.target.value.replace(/\D/g, ""))}
                placeholder="••••"
                style={{ outline: "none" }}
                className="w-full px-4 py-3.5 text-center text-2xl font-black tracking-[0.55em] text-slate-900 bg-slate-50 border-2 border-slate-200 rounded-2xl transition-all focus:bg-white focus:border-indigo-600 focus:ring-4 focus:ring-indigo-500/15 placeholder:text-slate-300"
              />
            </div>

            {!hasPersonalPin && (
              <div>
                <label className="block text-[11px] font-extrabold text-slate-600 mb-2 text-center uppercase tracking-[0.16em]">
                  Confirm Personal PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={gateConfirmPin}
                  onChange={(e) => setGateConfirmPin(e.target.value.replace(/\D/g, ""))}
                  placeholder="••••"
                  style={{ outline: "none" }}
                  className="w-full px-4 py-3.5 text-center text-2xl font-black tracking-[0.55em] text-slate-900 bg-slate-50 border-2 border-slate-200 rounded-2xl transition-all focus:bg-white focus:border-indigo-600 focus:ring-4 focus:ring-indigo-500/15 placeholder:text-slate-300"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={gateBusy}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-sm font-extrabold shadow-lg shadow-indigo-500/25 disabled:opacity-60 flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer"
            >
              <KeyRound size={16} />
              {gateBusy
                ? hasPersonalPin
                  ? "Verifying Personal PIN..."
                  : "Saving Personal PIN..."
                : hasPersonalPin
                ? "Unlock Finance Vault"
                : "Save Personal PIN & Unlock"}
            </button>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-400 font-medium">
              <ShieldCheck size={13} className="text-emerald-600" />
              <span>Private per-user PIN • Encrypted Audit Trail</span>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1500px] mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2.5 py-1 rounded-md">
            <ShieldCheck size={12} /> Confidential Finance Vault
          </span>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1.5">
            Vouchers &amp; Cheques E-Approval
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {isAdminOrChairman
              ? "Review submitted vouchers & cheques, apply tamper-proof Chairman E-Stamps, and audit approvals."
              : "Submit payment vouchers or cheques securely for Chairman review and E-Stamping."}
          </p>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs flex-wrap">
          {isAdminOrChairman && (
            <button
              type="button"
              onClick={() => setActiveTab("queue")}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === "queue"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <FileCheck2 size={13} /> Review Queue ({summary.pending})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveTab("upload");
              setVoucherMode("choose");
              setUploadReceipt(null);
            }}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === "upload"
                ? "bg-indigo-600 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <FilePlus2 size={13} /> Submit Voucher
          </button>
          {isAdminOrChairman && (
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === "settings"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Settings size={13} /> E-Stamp &amp; PIN
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPinUnlocked(false);
              setSelectedVoucher(null);
            }}
            className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
            title="Lock Vouchers Vault"
          >
            <Lock size={13} /> Lock
          </button>
        </div>
      </div>

      {/* ════════════════ TAB 1: SUBMIT VOUCHER (2-OPTION CHOICE: UPLOAD OR GENERATE) ════════════════ */}
      {activeTab === "upload" && (
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Privacy Notice */}
          <div className="bg-indigo-50/80 border border-indigo-200 rounded-2xl p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center flex-shrink-0">
              <Lock size={16} />
            </div>
            <div>
              <h3 className="text-xs font-extrabold text-indigo-950 uppercase tracking-wide">
                Strict Confidentiality Enabled
              </h3>
              <p className="text-xs text-indigo-800/90 mt-0.5 leading-relaxed">
                Any team member can upload or generate a voucher here. Once submitted,{" "}
                <strong>all vouchers are strictly visible only to Admin / Chairman</strong> for review,
                digital E-Stamping, and archiving.
              </p>
            </div>
          </div>

          {uploadReceipt && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex items-start gap-3.5 shadow-xs">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center flex-shrink-0">
                <CheckCircle2 size={20} />
              </div>
              <div className="flex-1">
                <h4 className="text-sm font-extrabold text-emerald-950">
                  Submitted Successfully for Chairman Approval!
                </h4>
                <p className="text-xs text-emerald-800 mt-1">
                  <strong>{uploadReceipt.doc_type}</strong> #{uploadReceipt.voucher_no} has been sent
                  securely to Admin / Chairman with an instant alert.
                </p>
                <p className="text-[11px] text-emerald-700 mt-1.5 font-semibold">
                  Status: Pending Review • You will be notified once it is approved or reviewed.
                </p>
              </div>
            </div>
          )}

          {/* STEP 1: ASK USER TO CHOOSE OPTION */}
          {voucherMode === "choose" && (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
              <div className="text-center max-w-md mx-auto">
                <h2 className="text-lg sm:text-xl font-black text-slate-900">
                  How would you like to submit?
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-1">
                  Choose whether you already have a voucher/cheque file or want the system to generate an official PDF voucher for you.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Option 1: Upload Existing Voucher */}
                <button
                  type="button"
                  onClick={() => {
                    setUploadError("");
                    setUploadReceipt(null);
                    setVoucherMode("upload");
                  }}
                  className="group text-left p-6 rounded-2xl border-2 border-slate-200 hover:border-indigo-500 hover:bg-indigo-50/30 transition-all cursor-pointer flex flex-col justify-between gap-4 shadow-xs hover:shadow-md"
                >
                  <div>
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 group-hover:bg-indigo-600 text-indigo-600 group-hover:text-white flex items-center justify-center transition-colors mb-4">
                      <Upload size={22} />
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Upload Existing Voucher
                    </h3>
                    <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                      I already have a prepared PDF or scanned image of the voucher, cheque, or invoice ready to upload.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-600 group-hover:translate-x-0.5 transition-transform">
                    Upload PDF / Image <ArrowRight size={14} />
                  </span>
                </button>

                {/* Option 2: System-Generated Voucher */}
                <button
                  type="button"
                  onClick={() => {
                    setGenError("");
                    setUploadReceipt(null);
                    setVoucherMode("generate");
                  }}
                  className="group text-left p-6 rounded-2xl border-2 border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-all cursor-pointer flex flex-col justify-between gap-4 shadow-xs hover:shadow-md"
                >
                  <div>
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 group-hover:bg-emerald-600 text-emerald-600 group-hover:text-white flex items-center justify-center transition-colors mb-4">
                      <FilePlus2 size={22} />
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Generate New Voucher
                    </h3>
                    <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                      Enter details and line items — the system automatically builds an official Al Rahim Group PDF voucher with amount in words.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-600 group-hover:translate-x-0.5 transition-transform">
                    Generate Official PDF <ArrowRight size={14} />
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 2B: SYSTEM-GENERATED VOUCHER FORM */}
          {voucherMode === "generate" && (
            <form
              onSubmit={handleGenerateSubmit}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FilePlus2 size={16} className="text-emerald-600" /> Generate Official Voucher PDF
                </h2>
                <button
                  type="button"
                  onClick={() => setVoucherMode("choose")}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-indigo-600 cursor-pointer"
                >
                  <ArrowLeft size={13} /> Change Option
                </button>
              </div>

              {genError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {genError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Document Type *
                  </label>
                  <select
                    value={genForm.doc_type}
                    onChange={(e) => setGenForm({ ...genForm, doc_type: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500"
                  >
                    {DOC_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Voucher No. (optional — auto-generated if blank)
                  </label>
                  <input
                    value={genForm.voucher_no}
                    onChange={(e) => setGenForm({ ...genForm, voucher_no: e.target.value })}
                    placeholder="Auto e.g., PV-2026-4821"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Payee / Paid To *
                  </label>
                  <input
                    required
                    value={genForm.payee_name}
                    onChange={(e) => setGenForm({ ...genForm, payee_name: e.target.value })}
                    placeholder="Person or vendor name"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Company / Program
                  </label>
                  <select
                    value={genForm.company_program}
                    onChange={(e) => setGenForm({ ...genForm, company_program: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500"
                  >
                    <option value="">General / Head Office</option>
                    {programs.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Payment Method
                  </label>
                  <select
                    value={genForm.payment_method}
                    onChange={(e) => setGenForm({ ...genForm, payment_method: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Cash">Cash</option>
                    <option value="Online Payment">Online Payment</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Bank / Cheque Ref #
                  </label>
                  <input
                    value={genForm.bank_ref}
                    onChange={(e) => setGenForm({ ...genForm, bank_ref: e.target.value })}
                    placeholder="e.g., HBL / CHQ-1029"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    value={genForm.payment_date}
                    onChange={(e) => setGenForm({ ...genForm, payment_date: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Line Items Builder */}
              <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/60 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Line Items / Particulars *
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={genForm.currency}
                      onChange={(e) => setGenForm({ ...genForm, currency: e.target.value })}
                      className="px-2 py-1 text-xs font-bold bg-white border border-slate-200 rounded-lg outline-none"
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setGenItems([...genItems, { description: "", amount: "" }])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Plus size={12} /> Add Row
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {genItems.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        required
                        value={item.description}
                        onChange={(e) => {
                          const next = [...genItems];
                          next[idx].description = e.target.value;
                          setGenItems(next);
                        }}
                        placeholder={`Description / item #${idx + 1}`}
                        className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
                      />
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={item.amount}
                        onChange={(e) => {
                          const next = [...genItems];
                          next[idx].amount = e.target.value;
                          setGenItems(next);
                        }}
                        placeholder="Amount"
                        className="w-28 sm:w-36 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500 text-right font-semibold"
                      />
                      {genItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setGenItems(genItems.filter((_, i) => i !== idx))}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          title="Remove row"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600">Calculated Total</span>
                  <span className="text-base font-black text-emerald-700">
                    {genForm.currency} {genTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Notes / Remarks (Optional)
                </label>
                <textarea
                  rows={2}
                  value={genForm.notes}
                  onChange={(e) => setGenForm({ ...genForm, notes: e.target.value })}
                  placeholder="Additional remarks for Chairman review..."
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-emerald-500 resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={generating}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-sm shadow-emerald-200 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                <FilePlus2 size={16} />
                {generating
                  ? "Generating Official PDF..."
                  : "Generate Official Voucher & Submit for Approval"}
              </button>
            </form>
          )}

          {/* STEP 2A: UPLOAD EXISTING VOUCHER FORM */}
          {voucherMode === "upload" && (
          <form
            onSubmit={handleUploadSubmit}
            className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Upload size={16} className="text-indigo-600" /> Upload Existing Voucher / Cheque
              </h2>
              <button
                type="button"
                onClick={() => setVoucherMode("choose")}
                className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-indigo-600 cursor-pointer"
              >
                <ArrowLeft size={13} /> Change Option
              </button>
            </div>

            {uploadError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {uploadError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Document Type *
                </label>
                <select
                  value={uploadForm.doc_type}
                  onChange={(e) => setUploadForm({ ...uploadForm, doc_type: e.target.value })}
                  className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                >
                  {DOC_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Voucher / Cheque No. *
                </label>
                <input
                  required
                  value={uploadForm.voucher_no}
                  onChange={(e) => setUploadForm({ ...uploadForm, voucher_no: e.target.value })}
                  placeholder="e.g., PV-2026-0412 or CHQ-4821"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Payee Name *
                </label>
                <input
                  required
                  value={uploadForm.payee_name}
                  onChange={(e) => setUploadForm({ ...uploadForm, payee_name: e.target.value })}
                  placeholder="Person or vendor receiving payment"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Amount *
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={uploadForm.amount}
                    onChange={(e) => setUploadForm({ ...uploadForm, amount: e.target.value })}
                    placeholder="250000"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Currency
                  </label>
                  <select
                    value={uploadForm.currency}
                    onChange={(e) => setUploadForm({ ...uploadForm, currency: e.target.value })}
                    className="w-full px-2 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Company / Program
                </label>
                <select
                  value={uploadForm.company_program}
                  onChange={(e) =>
                    setUploadForm({ ...uploadForm, company_program: e.target.value })
                  }
                  className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                >
                  <option value="">General / Head Office</option>
                  {programs.map((p) => (
                    <option key={p.id} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Payment Date
                </label>
                <input
                  type="date"
                  value={uploadForm.payment_date}
                  onChange={(e) => setUploadForm({ ...uploadForm, payment_date: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Notes / Purpose (Optional)
              </label>
              <textarea
                rows={2}
                value={uploadForm.notes}
                onChange={(e) => setUploadForm({ ...uploadForm, notes: e.target.value })}
                placeholder="Brief payment reason or supporting reference..."
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Attach PDF or Scanned Image (PNG / JPG, max 15MB) *
              </label>
              <label className="flex flex-col items-center justify-center w-full border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50/70 hover:bg-indigo-50/30 rounded-2xl p-6 cursor-pointer transition-colors text-center">
                <FileText size={24} className="text-indigo-500 mb-1.5" />
                {selectedFile ? (
                  <div>
                    <p className="text-xs font-bold text-slate-900">{selectedFile.name}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {(selectedFile.size / 1024).toFixed(1)} KB • Tap to replace
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs font-bold text-slate-700">
                      Click to upload Voucher / Cheque scan
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">PDF, PNG, or JPG supported</p>
                  </div>
                )}
                <input
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/jpg"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={uploading}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-sm shadow-indigo-200 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck size={16} />
                {uploading ? "Uploading Securely..." : "Submit Voucher for Chairman Approval"}
              </button>
            </div>
          </form>
          )}
        </div>
      )}

      {/* ════════════════ TAB 2: ADMIN / CHAIRMAN REVIEW QUEUE ════════════════ */}
      {isAdminOrChairman && activeTab === "queue" && (
        <div className="space-y-5">
          {/* KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-400">Total Submitted</p>
              <p className="text-2xl font-black text-slate-900 mt-1">{summary.total}</p>
            </div>
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-indigo-700">Pending Review</p>
              <p className="text-2xl font-black text-indigo-900 mt-1">{summary.pending}</p>
            </div>
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-emerald-700">Approved &amp; Stamped</p>
              <p className="text-2xl font-black text-emerald-900 mt-1">{summary.approved}</p>
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-amber-700">Revision / Rejected</p>
              <p className="text-2xl font-black text-amber-900 mt-1">
                {summary.revision + summary.rejected}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs col-span-2 lg:col-span-1">
              <p className="text-[11px] font-bold uppercase text-slate-400">Approved (PKR)</p>
              <p className="text-xl font-black text-emerald-700 mt-1 truncate">
                {summary.approvedAmountPKR.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Filters */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] xl:max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by voucher #, payee, uploader, verify ID..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={docTypeFilter}
                onChange={(e) => setDocTypeFilter(e.target.value)}
                className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none cursor-pointer"
                aria-label="Filter by document type"
              >
                <option value="All">All Types</option>
                {DOC_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none cursor-pointer"
                aria-label="Filter by status"
              >
                <option value="All">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Approved">Approved</option>
                <option value="Revision Requested">Revision Requested</option>
                <option value="Rejected">Rejected</option>
                <option value="Voided">Voided</option>
              </select>

              <select
                value={uploadedByFilter}
                onChange={(e) => setUploadedByFilter(e.target.value)}
                className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none cursor-pointer max-w-[180px]"
                aria-label="Filter by uploader"
              >
                <option value="All">All Uploaders</option>
                {uploaders.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>

              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none cursor-pointer"
                aria-label="Filter by time period"
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
                <option value="last30">Last 30 Days</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="px-2.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-xl cursor-pointer transition-colors"
                >
                  Clear
                </button>
              )}

              <button
                type="button"
                onClick={fetchVouchers}
                className="p-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer"
                title="Refresh"
              >
                <RefreshCw size={14} className={loadingList ? "animate-spin" : ""} />
              </button>
            </div>
          </div>

          {/* Bulk Success Banner */}
          {bulkSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                <span>{bulkSuccess}</span>
              </div>
              <button
                type="button"
                onClick={() => setBulkSuccess("")}
                className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Bulk Action Bar */}
          {selectedIds.length > 0 && (
            <div className="bg-indigo-950 text-white rounded-2xl px-4 py-3 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-indigo-500 text-xs font-black">
                  {selectedIds.length}
                </span>
                <div className="text-xs">
                  <p className="font-bold">
                    {selectedIds.length} voucher{selectedIds.length > 1 ? "s" : ""} selected for approval
                  </p>
                  <p className="text-[11px] text-indigo-200">
                    Total selected:{" "}
                    {Object.entries(
                      selectedVouchers.reduce<Record<string, number>>((acc, v) => {
                        const cur = v.currency || "PKR";
                        acc[cur] = (acc[cur] || 0) + Number(v.amount || 0);
                        return acc;
                      }, {})
                    )
                      .map(([cur, amt]) => `${cur} ${amt.toLocaleString()}`)
                      .join(" + ")}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-white cursor-pointer transition-colors"
                >
                  Clear Selection
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkError("");
                    setBulkModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-500 hover:bg-emerald-600 text-white shadow-sm cursor-pointer transition-colors"
                >
                  <Stamp size={14} /> Approve &amp; E-Stamp Selected
                </button>
              </div>
            </div>
          )}

          {/* Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        checked={allEligibleSelected}
                        disabled={eligibleVouchers.length === 0}
                        onChange={toggleSelectAllEligible}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        title={
                          eligibleVouchers.length === 0
                            ? "No pending vouchers to select"
                            : "Select all pending vouchers"
                        }
                      />
                    </th>
                    <th className="py-3 px-4">Voucher / Cheque</th>
                    <th className="py-3 px-4">Payee</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Uploaded By</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {loadingList ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">
                        Loading vouchers...
                      </td>
                    </tr>
                  ) : vouchers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">
                        No vouchers found.
                      </td>
                    </tr>
                  ) : (
                    vouchers.map((v) => {
                      const isEligible =
                        v.status === "Pending" || v.status === "Revision Requested";
                      const isSelected = selectedIds.includes(v.id);
                      return (
                      <tr
                        key={v.id}
                        className={`transition-colors ${
                          isSelected ? "bg-indigo-50/50 hover:bg-indigo-50/70" : "hover:bg-slate-50/70"
                        }`}
                      >
                        <td className="py-3 pl-4 pr-2 w-10">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={!isEligible}
                            onChange={() => toggleSelectOne(v.id)}
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                            title={
                              isEligible
                                ? "Select for bulk approval"
                                : `Cannot bulk approve (${v.status})`
                            }
                          />
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-bold text-slate-900">#{v.voucher_no}</p>
                          <p className="text-[11px] text-slate-400">
                            {v.doc_type}
                            {v.verification_code ? ` • ${v.verification_code}` : ""}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-800">{v.payee_name}</p>
                          <p className="text-[11px] text-slate-400 truncate max-w-[180px]">
                            {v.company_program || "General"}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-extrabold text-slate-900 whitespace-nowrap">
                          {v.currency} {Number(v.amount || 0).toLocaleString()}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-700">{v.uploaded_by_name}</p>
                          <p className="text-[10px] text-slate-400">
                            {new Date(v.created_at).toLocaleDateString()}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge status={v.status} />
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openReviewModal(v)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 transition-colors cursor-pointer"
                          >
                            {v.status === "Pending" ? (
                              <>
                                <Stamp size={12} /> Review &amp; Stamp
                              </>
                            ) : (
                              <>
                                <Eye size={12} /> View Details
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ TAB 3: E-STAMP & PIN SETTINGS (ADMIN / CHAIRMAN) ════════════════ */}
      {isAdminOrChairman && activeTab === "settings" && (
        <div className="max-w-xl mx-auto">
          <form
            onSubmit={handleSaveSettings}
            className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5"
          >
            <div className="pb-3 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Stamp size={18} className="text-emerald-600" /> Official E-Stamp &amp; Approval PIN
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Only Admin / Chairman can configure the E-Stamp seal and the PIN required to approve vouchers.
              </p>
            </div>

            {settingsMsg && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold border ${
                  settingsMsg.startsWith("Error")
                    ? "bg-rose-50 text-rose-700 border-rose-200"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                }`}
              >
                {settingsMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Stamp Organization Label
              </label>
              <input
                value={stampLabel}
                onChange={(e) => setStampLabel(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Custom Stamp / Signature Image (Optional PNG/JPG)
              </label>
              {stampPreviewUrl && (
                <div className="mb-3 p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-center">
                  <img src={stampPreviewUrl} alt="Current E-Stamp" className="max-h-24 object-contain" />
                </div>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/jpg"
                onChange={(e) => setNewStampFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                If no custom image is uploaded, the system uses the official vector{" "}
                <strong>APPROVED &amp; E-STAMPED</strong> seal with dynamic date &amp; Verification ID.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <KeyRound size={13} className="text-indigo-600" /> Change Chairman Approval PIN (4–6 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))}
                placeholder="Leave blank to keep current PIN (default: 1234)"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Check size={15} /> {savingSettings ? "Saving..." : "Save E-Stamp Settings"}
            </button>
          </form>
        </div>
      )}

      {/* ════════════════ MODAL: REVIEW & E-STAMP ════════════════ */}
      {selectedVoucher && isAdminOrChairman && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[94dvh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-slate-900">
                    {selectedVoucher.doc_type} #{selectedVoucher.voucher_no}
                  </span>
                  <StatusBadge status={selectedVoucher.status} />
                  <span className="text-xs font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                    {selectedVoucher.currency} {Number(selectedVoucher.amount || 0).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Payee: <strong className="text-slate-700">{selectedVoucher.payee_name}</strong> •
                  Uploaded by {selectedVoucher.uploaded_by_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVoucher(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
              {/* Left: Document Preview */}
              <div className="lg:col-span-7 p-4 bg-slate-100/80 flex flex-col gap-3 min-h-[380px]">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setPreviewMode("original")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        previewMode === "original"
                          ? "bg-indigo-600 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Original Upload
                    </button>
                    {selectedVoucher.has_stamped_file && (
                      <button
                        type="button"
                        onClick={() => setPreviewMode("stamped")}
                        className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                          previewMode === "stamped"
                            ? "bg-emerald-600 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        E-Stamped PDF
                      </button>
                    )}
                  </div>

                  <a
                    href={`${API_BASE}/vouchers/${selectedVoucher.id}/file/${
                      previewMode === "stamped" && selectedVoucher.has_stamped_file
                        ? "stamped"
                        : "original"
                    }?download=1&token=${tokenParam}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700"
                  >
                    <Download size={13} /> Download
                  </a>
                </div>

                <div className="flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden min-h-[320px] flex items-center justify-center">
                  {previewMode === "stamped" && selectedVoucher.has_stamped_file ? (
                    <iframe
                      src={`${API_BASE}/vouchers/${selectedVoucher.id}/file/stamped?token=${tokenParam}`}
                      className="w-full h-[460px] border-0"
                      title="Stamped Voucher PDF"
                    />
                  ) : String(selectedVoucher.original_mime_type || "").includes("pdf") ? (
                    <iframe
                      src={`${API_BASE}/vouchers/${selectedVoucher.id}/file/original?token=${tokenParam}`}
                      className="w-full h-[460px] border-0"
                      title="Original Voucher PDF"
                    />
                  ) : (
                    <img
                      src={`${API_BASE}/vouchers/${selectedVoucher.id}/file/original?token=${tokenParam}`}
                      alt={selectedVoucher.original_file_name}
                      className="max-h-[460px] w-auto object-contain p-2"
                    />
                  )}
                </div>
              </div>

              {/* Right: Approval Actions & Audit Trail */}
              <div className="lg:col-span-5 p-5 space-y-5 overflow-y-auto">
                {actionError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                    {actionError}
                  </div>
                )}
                {actionSuccess && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                    {actionSuccess}
                  </div>
                )}

                {/* Details */}
                <div className="bg-slate-50 rounded-xl border border-slate-200/80 p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Program / Company</span>
                    <span className="font-bold text-slate-800">
                      {selectedVoucher.company_program || "General"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Payment Date</span>
                    <span className="font-bold text-slate-800">
                      {selectedVoucher.payment_date || "—"}
                    </span>
                  </div>
                  {selectedVoucher.notes && (
                    <p className="pt-1.5 border-t border-slate-200 text-slate-600 italic">
                      &ldquo;{selectedVoucher.notes}&rdquo;
                    </p>
                  )}
                </div>

                {/* Locked Verification Certificate */}
                {selectedVoucher.status === "Approved" && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-1.5 text-xs">
                    <p className="font-extrabold text-emerald-900 flex items-center gap-1.5">
                      <ShieldCheck size={14} /> Verified &amp; Locked with E-Stamp
                    </p>
                    <p className="text-emerald-800">
                      Code: <strong className="font-mono">{selectedVoucher.verification_code}</strong>
                    </p>
                    <p className="text-emerald-800">
                      Stamped By: <strong>{selectedVoucher.stamped_by_name}</strong>
                    </p>
                    {selectedVoucher.stamped_sha256 && (
                      <p className="text-[10px] text-emerald-700 font-mono break-all pt-1">
                        SHA-256: {selectedVoucher.stamped_sha256}
                      </p>
                    )}
                  </div>
                )}

                {/* Action Panel for Pending / Revision */}
                {(selectedVoucher.status === "Pending" ||
                  selectedVoucher.status === "Revision Requested") && (
                  <div className="space-y-3 border border-slate-200 rounded-xl p-4">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <Stamp size={13} className="text-emerald-600" /> Chairman Decision &amp; E-Stamp
                    </h4>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Stamp Position on Document
                      </label>
                      <select
                        value={stampPosition}
                        onChange={(e) => setStampPosition(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl outline-none"
                      >
                        {STAMP_POSITIONS.map((p) => (
                          <option key={p.key} value={p.key}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Comment / Reason (optional for approval, required for reject/revision)
                      </label>
                      <textarea
                        rows={2}
                        value={decisionComment}
                        onChange={(e) => setDecisionComment(e.target.value)}
                        placeholder="Add review note..."
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none resize-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Chairman Approval PIN (4–6 digits) *
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={approvalPin}
                        onChange={(e) => setApprovalPin(e.target.value.replace(/\D/g, ""))}
                        placeholder="Enter Approval PIN"
                        className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleApproveAndStamp}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Stamp size={14} /> {actionBusy ? "Applying E-Stamp..." : "Approve & Apply E-Stamp"}
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleDecision("revision")}
                        className="py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        Request Revision
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleDecision("reject")}
                        className="py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )}

                {/* Void Approved Voucher (instead of silent delete) */}
                {selectedVoucher.status === "Approved" && (
                  <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                    <p className="text-[11px] font-bold text-slate-600">
                      Cancel / Void Cheque (Audit-Safe)
                    </p>
                    <input
                      value={decisionComment}
                      onChange={(e) => setDecisionComment(e.target.value)}
                      placeholder="Reason for voiding..."
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg outline-none"
                    />
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleDecision("void")}
                      className="w-full py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-700 text-xs font-bold border border-slate-200 cursor-pointer"
                    >
                      Mark as Voided
                    </button>
                  </div>
                )}

                {/* Tamper-Proof Audit Trail */}
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <History size={13} /> Audit Trail
                  </h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {auditLogs.length === 0 ? (
                      <p className="text-xs text-slate-400">No audit entries yet.</p>
                    ) : (
                      auditLogs.map((log) => (
                        <div
                          key={log.id}
                          className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-800">{log.action}</span>
                            <span className="text-[10px] text-slate-400">
                              {new Date(log.created_at).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-slate-600 mt-0.5">
                            {log.actor_name} {log.actor_role ? `(${log.actor_role})` : ""}
                          </p>
                          {log.comment && (
                            <p className="text-slate-500 italic mt-0.5">{log.comment}</p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ BULK APPROVE & E-STAMP MODAL (ADMIN / CHAIRMAN) ════════════════ */}
      {isAdminOrChairman && bulkModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleBulkApproveSubmit}
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-950 to-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Stamp size={18} className="text-emerald-400" />
                  Bulk Approve &amp; E-Stamp
                </h3>
                <p className="text-[11px] text-indigo-200 mt-0.5">
                  Apply your official Chairman E-Stamp to {selectedVouchers.length} selected voucher
                  {selectedVouchers.length > 1 ? "s" : ""} in one step.
                </p>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer disabled:opacity-50"
                aria-label="Close bulk approval modal"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Selected Vouchers Preview */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Selected Vouchers ({selectedVouchers.length})
                </p>
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/70">
                  {selectedVouchers.map((v) => (
                    <div
                      key={v.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 truncate">
                          #{v.voucher_no} — {v.payee_name}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {v.doc_type} • Uploaded by {v.uploaded_by_name}
                        </p>
                      </div>
                      <span className="font-extrabold text-slate-900 whitespace-nowrap">
                        {v.currency} {Number(v.amount || 0).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {bulkError && (
                <div className="p-3 rounded-xl text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                  {bulkError}
                </div>
              )}

              {/* Stamp Position */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  E-Stamp Position
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {STAMP_POSITIONS.map((pos) => (
                    <button
                      key={pos.key}
                      type="button"
                      onClick={() => setBulkPosition(pos.key)}
                      className={`px-2 py-2 rounded-xl text-[10px] font-bold border transition-all cursor-pointer ${
                        bulkPosition === pos.key
                          ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Comment */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Approval Comment (Optional)
                </label>
                <textarea
                  value={bulkComment}
                  onChange={(e) => setBulkComment(e.target.value)}
                  rows={2}
                  placeholder="e.g., Bulk approved by Chairman"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500 resize-none"
                />
              </div>

              {/* Chairman PIN */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <KeyRound size={13} className="text-indigo-600" />
                  Chairman Approval PIN <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={bulkPin}
                  onChange={(e) => setBulkPin(e.target.value.replace(/\D/g, ""))}
                  placeholder="Enter 4–6 digit PIN"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-[0.25em] bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={bulkBusy}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer disabled:opacity-60"
              >
                {bulkBusy ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" /> Stamping...
                  </>
                ) : (
                  <>
                    <Stamp size={14} /> Confirm &amp; E-Stamp All ({selectedVouchers.length})
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
