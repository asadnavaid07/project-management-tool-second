const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { PDFDocument, StandardFonts, rgb, degrees } = require("pdf-lib");
const pool = require("../config/db");
const { createNotification } = require("./notificationController");

const COMPANY_TIMEZONE = process.env.COMPANY_TIMEZONE || "Asia/Karachi";
const DEFAULT_STAMP_ID = "default-chairman-stamp";
const DEFAULT_APPROVAL_PIN = "1234";

const ALLOWED_DOC_TYPES = [
  "Payment Voucher",
  "Cheque",
  "Petty Cash",
  "Bank Transfer",
  "Invoice",
  "Purchase Order",
];

let voucherTablesReady = false;

const ensureVoucherTables = async () => {
  if (voucherTablesReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS vouchers (
      id TEXT PRIMARY KEY,
      doc_type TEXT NOT NULL DEFAULT 'Payment Voucher',
      voucher_no TEXT NOT NULL,
      payee_name TEXT NOT NULL,
      amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'PKR',
      company_program TEXT DEFAULT '',
      payment_date DATE,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      original_file_name TEXT NOT NULL,
      original_mime_type TEXT NOT NULL,
      original_file_size INTEGER DEFAULT 0,
      original_file_data BYTEA NOT NULL,
      stamped_file_name TEXT,
      stamped_file_data BYTEA,
      stamped_sha256 TEXT,
      verification_code TEXT UNIQUE,
      stamp_position TEXT DEFAULT 'bottom-right',
      stamped_by TEXT,
      stamped_by_name TEXT,
      stamped_at TIMESTAMP WITH TIME ZONE,
      decision_comment TEXT DEFAULT '',
      void_reason TEXT DEFAULT '',
      uploaded_by TEXT NOT NULL,
      uploaded_by_name TEXT,
      uploaded_by_email TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_vouchers_status ON vouchers(status);
    CREATE INDEX IF NOT EXISTS idx_vouchers_created_at ON vouchers(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_vouchers_no ON vouchers(LOWER(voucher_no));

    CREATE TABLE IF NOT EXISTS voucher_audit_logs (
      id TEXT PRIMARY KEY,
      voucher_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor_id TEXT,
      actor_name TEXT,
      actor_role TEXT,
      comment TEXT DEFAULT '',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_voucher_audit_voucher ON voucher_audit_logs(voucher_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS company_stamps (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL DEFAULT 'Al Rahim Group — Chairman Approved',
      stamp_image_data BYTEA,
      stamp_mime_type TEXT,
      pin_hash TEXT,
      updated_by TEXT,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_voucher_pins (
      user_id TEXT PRIMARY KEY,
      pin_hash TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `);

  // Ensure default stamp row with default PIN exists (hashed) — used ONLY for Chairman E-Stamp Approval
  const stampCheck = await pool.query(`SELECT id, pin_hash FROM company_stamps WHERE id = $1`, [
    DEFAULT_STAMP_ID,
  ]);
  if (stampCheck.rows.length === 0) {
    const defaultPinHash = await bcrypt.hash(DEFAULT_APPROVAL_PIN, 10);
    await pool.query(
      `INSERT INTO company_stamps (id, label, pin_hash) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [DEFAULT_STAMP_ID, "Al Rahim Group — Chairman Approved", defaultPinHash]
    );
  } else if (!stampCheck.rows[0].pin_hash) {
    const defaultPinHash = await bcrypt.hash(DEFAULT_APPROVAL_PIN, 10);
    await pool.query(`UPDATE company_stamps SET pin_hash = $1 WHERE id = $2`, [
      defaultPinHash,
      DEFAULT_STAMP_ID,
    ]);
  }

  voucherTablesReady = true;
};

/**
 * STRICT ACCESS RULE: Only System Administrator / Chairman can view, review, stamp, or manage vouchers.
 * Any authenticated user can upload vouchers.
 */
const isAdminOrChairman = (user) => {
  const role = String(user?.role || "").toLowerCase();
  return role.includes("admin") || role.includes("chairman");
};

/* =========================================================
   GET /api/vouchers/pin-status
   Check whether the logged-in user has set up their personal Voucher PIN
========================================================= */
const getPinStatus = async (req, res) => {
  try {
    await ensureVoucherTables();
    const userId = String(req.user?.id || "").trim();
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized." });
    }
    const result = await pool.query(
      `SELECT user_id FROM user_voucher_pins WHERE user_id = $1`,
      [userId]
    );
    return res.status(200).json({
      success: true,
      hasPin: result.rows.length > 0,
    });
  } catch (error) {
    console.error("getPinStatus error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to check PIN status.",
    });
  }
};

/* =========================================================
   POST /api/vouchers/setup-pin
   Allow any authenticated user to set up their own personal 4–6 digit Voucher PIN
========================================================= */
const setupAccessPin = async (req, res) => {
  try {
    await ensureVoucherTables();
    const userId = String(req.user?.id || "").trim();
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized." });
    }

    const pinStr = String(req.body?.pin || "").trim();
    const confirmStr = String(req.body?.confirmPin ?? pinStr).trim();

    if (!/^\d{4,6}$/.test(pinStr)) {
      return res.status(400).json({
        success: false,
        message: "Personal PIN must be 4 to 6 numeric digits.",
      });
    }
    if (pinStr !== confirmStr) {
      return res.status(400).json({
        success: false,
        message: "PIN and Confirm PIN do not match.",
      });
    }

    const existing = await pool.query(
      `SELECT user_id FROM user_voucher_pins WHERE user_id = $1`,
      [userId]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Your personal PIN is already set. Please enter it to unlock.",
      });
    }

    const pinHash = await bcrypt.hash(pinStr, 10);
    await pool.query(
      `INSERT INTO user_voucher_pins (user_id, pin_hash, created_at, updated_at)
       VALUES ($1, $2, NOW(), NOW())`,
      [userId, pinHash]
    );

    return res.status(201).json({
      success: true,
      verified: true,
      message: "Personal Voucher PIN created successfully.",
    });
  } catch (error) {
    console.error("setupAccessPin error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to save personal PIN.",
    });
  }
};

/* =========================================================
   POST /api/vouchers/verify-pin
   Verify the logged-in user's OWN personal PIN (never the Chairman's E-Stamp PIN)
========================================================= */
const verifyAccessPin = async (req, res) => {
  try {
    await ensureVoucherTables();
    const userId = String(req.user?.id || "").trim();
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized." });
    }

    const pinStr = String(req.body?.pin || "").trim();
    if (!pinStr) {
      return res.status(400).json({
        success: false,
        message: "PIN code is required to access Vouchers.",
      });
    }

    const pinRes = await pool.query(
      `SELECT pin_hash FROM user_voucher_pins WHERE user_id = $1`,
      [userId]
    );
    if (pinRes.rows.length === 0) {
      return res.status(400).json({
        success: false,
        needsSetup: true,
        message: "Please set up your personal Voucher PIN first.",
      });
    }

    const pinValid = await bcrypt.compare(pinStr, pinRes.rows[0].pin_hash);
    if (!pinValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid personal PIN code. Access denied.",
      });
    }

    return res.status(200).json({
      success: true,
      verified: true,
      message: "PIN verified.",
    });
  } catch (error) {
    console.error("verifyAccessPin error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to verify PIN.",
    });
  }
};

const formatPKTDateTime = (dateObj = new Date()) => {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: COMPANY_TIMEZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(dateObj);
  } catch {
    return dateObj.toISOString();
  }
};

const logAudit = async ({ voucherId, action, user, comment = "" }) => {
  try {
    const id = `vaud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await pool.query(
      `
      INSERT INTO voucher_audit_logs (id, voucher_id, action, actor_id, actor_name, actor_role, comment)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        id,
        voucherId,
        action,
        user?.id || null,
        user?.full_name || "System",
        user?.role || "",
        String(comment || "").trim(),
      ]
    );
  } catch (err) {
    console.error("logAudit error:", err.message);
  }
};

const notifyAdminsAndChairman = async ({ actorId, actorName, title, message, entityId }) => {
  try {
    const adminsRes = await pool.query(
      `SELECT id FROM users WHERE is_active = true AND (LOWER(role) LIKE '%admin%' OR LOWER(role) LIKE '%chairman%')`
    );
    for (const u of adminsRes.rows) {
      await createNotification({
        userId: u.id,
        actorId,
        actorName,
        type: "voucher_pending",
        title,
        message,
        link: "/vouchers",
        entityId,
      }).catch(() => {});
    }
  } catch (err) {
    console.error("notifyAdminsAndChairman error:", err.message);
  }
};

/**
 * Burns the official Chairman E-Stamp permanently onto a PDF (or wraps an image scan into a PDF).
 */
const applyEStampToFile = async ({
  fileBuffer,
  mimeType,
  stampRow,
  verificationCode,
  stampedByName,
  stampPosition = "bottom-right",
  voucherNo,
  docType,
}) => {
  let pdfDoc;
  const isPdf = String(mimeType || "").toLowerCase().includes("pdf");

  if (isPdf) {
    pdfDoc = await PDFDocument.load(fileBuffer, { ignoreEncryption: true });
  } else {
    pdfDoc = await PDFDocument.create();
    let img;
    const lowerMime = String(mimeType || "").toLowerCase();
    if (lowerMime.includes("png")) {
      img = await pdfDoc.embedPng(fileBuffer);
    } else {
      img = await pdfDoc.embedJpg(fileBuffer);
    }

    // Fit scan cleanly onto A4 page (with margins)
    const maxW = 555;
    const maxH = 802;
    const scale = Math.min(maxW / img.width, maxH / img.height, 1.5);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const pageW = Math.max(595.28, drawW + 40);
    const pageH = Math.max(841.89, drawH + 40);
    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(img, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  const pages = pdfDoc.getPages();
  const targetPage = pages[pages.length - 1];
  const { width, height } = targetPage.getSize();

  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const stampW = 195;
  const stampH = 98;
  const margin = 26;

  let x = width - stampW - margin;
  let y = margin;

  switch (stampPosition) {
    case "bottom-left":
      x = margin;
      y = margin;
      break;
    case "top-right":
      x = width - stampW - margin;
      y = height - stampH - margin;
      break;
    case "top-left":
      x = margin;
      y = height - stampH - margin;
      break;
    case "center":
      x = (width - stampW) / 2;
      y = (height - stampH) / 2;
      break;
    default:
      x = width - stampW - margin;
      y = margin;
  }

  // Clamp inside page bounds
  x = Math.max(10, Math.min(x, width - stampW - 10));
  y = Math.max(10, Math.min(y, height - stampH - 10));

  const stampedDateStr = formatPKTDateTime(new Date());
  const emeraldDark = rgb(0.02, 0.42, 0.29);
  const emeraldLight = rgb(0.92, 0.99, 0.95);
  const slateText = rgb(0.12, 0.16, 0.23);

  // Subtle white translucent backing for legibility
  targetPage.drawRectangle({
    x,
    y,
    width: stampW,
    height: stampH,
    color: emeraldLight,
    borderColor: emeraldDark,
    borderWidth: 2,
    opacity: 0.92,
  });

  // Inner seal border
  targetPage.drawRectangle({
    x: x + 4,
    y: y + 4,
    width: stampW - 8,
    height: stampH - 8,
    borderColor: emeraldDark,
    borderWidth: 0.8,
  });

  if (stampRow?.stamp_image_data) {
    // Draw custom uploaded E-Stamp image + verification strip
    try {
      const sMime = String(stampRow.stamp_mime_type || "").toLowerCase();
      const sImg = sMime.includes("png")
        ? await pdfDoc.embedPng(stampRow.stamp_image_data)
        : await pdfDoc.embedJpg(stampRow.stamp_image_data);
      const maxImgW = stampW - 16;
      const maxImgH = 54;
      const ratio = Math.min(maxImgW / sImg.width, maxImgH / sImg.height);
      const iw = sImg.width * ratio;
      const ih = sImg.height * ratio;
      targetPage.drawImage(sImg, {
        x: x + (stampW - iw) / 2,
        y: y + stampH - ih - 8,
        width: iw,
        height: ih,
      });
    } catch {
      // Fallback to text header if custom image fails to embed
      targetPage.drawText("AL RAHIM GROUP", {
        x: x + 12,
        y: y + stampH - 22,
        size: 11,
        font: fontBold,
        color: emeraldDark,
      });
    }

    const safeText = (s) =>
      String(s || "")
        .replace(/[\u2013\u2014]/g, "-")
        .replace(/[\u2022]/g, "|")
        .replace(/[^\x20-\x7E]/g, "");

    targetPage.drawText(safeText(`APPROVED | ${stampedDateStr}`), {
      x: x + 10,
      y: y + 23,
      size: 6.8,
      font: fontBold,
      color: emeraldDark,
    });
    targetPage.drawText(safeText(`By: ${String(stampedByName || "Chairman").slice(0, 30)}`), {
      x: x + 10,
      y: y + 14,
      size: 6.5,
      font: fontRegular,
      color: slateText,
    });
    targetPage.drawText(safeText(`ID: ${verificationCode}`), {
      x: x + 10,
      y: y + 6,
      size: 6.2,
      font: fontBold,
      color: slateText,
    });
  } else {
    const safeText = (s) =>
      String(s || "")
        .replace(/[\u2013\u2014]/g, "-")
        .replace(/[\u2022]/g, "|")
        .replace(/[^\x20-\x7E]/g, "");

    // Generated Official Digital E-Stamp
    const headerText = safeText(String(stampRow?.label || "AL RAHIM GROUP").toUpperCase()).slice(0, 28);
    targetPage.drawText(headerText, {
      x: x + 10,
      y: y + stampH - 18,
      size: 7.2,
      font: fontBold,
      color: emeraldDark,
    });

    // Divider line
    targetPage.drawLine({
      start: { x: x + 10, y: y + stampH - 23 },
      end: { x: x + stampW - 10, y: y + stampH - 23 },
      thickness: 0.7,
      color: emeraldDark,
    });

    // Main APPROVED stamp banner
    const bannerY = y + stampH - 49;
    targetPage.drawRectangle({
      x: x + 10,
      y: bannerY,
      width: stampW - 20,
      height: 21,
      color: emeraldDark,
    });

    // Crisp vector checkmark inside the banner
    targetPage.drawLine({
      start: { x: x + 19, y: bannerY + 10 },
      end: { x: x + 23, y: bannerY + 6 },
      thickness: 1.8,
      color: rgb(1, 1, 1),
    });
    targetPage.drawLine({
      start: { x: x + 23, y: bannerY + 6 },
      end: { x: x + 30, y: bannerY + 15 },
      thickness: 1.8,
      color: rgb(1, 1, 1),
    });

    targetPage.drawText("APPROVED & E-STAMPED", {
      x: x + 36,
      y: bannerY + 7,
      size: 9.2,
      font: fontBold,
      color: rgb(1, 1, 1),
    });

    targetPage.drawText(safeText(`Authorized By: ${String(stampedByName || "Chairman").slice(0, 24)}`), {
      x: x + 10,
      y: y + 36,
      size: 7.2,
      font: fontBold,
      color: slateText,
    });
    targetPage.drawText(safeText(`Date/Time: ${stampedDateStr} PKT`), {
      x: x + 10,
      y: y + 25,
      size: 6.6,
      font: fontRegular,
      color: slateText,
    });
    targetPage.drawText(
      safeText(`${String(docType || "Voucher").slice(0, 18)} #${String(voucherNo || "").slice(0, 16)}`),
      {
        x: x + 10,
        y: y + 15,
        size: 6.6,
        font: fontRegular,
        color: slateText,
      }
    );
    targetPage.drawText(safeText(`Verify ID: ${verificationCode}`), {
      x: x + 10,
      y: y + 6,
      size: 6.6,
      font: fontBold,
      color: emeraldDark,
    });
  }

  const stampedBytes = await pdfDoc.save();
  const pdfBuffer = Buffer.from(stampedBytes);
  const sha256 = crypto.createHash("sha256").update(pdfBuffer).digest("hex");

  return { pdfBuffer, sha256 };
};

/* =========================================================
   POST /api/vouchers/upload
   ANY authenticated user can upload a voucher/cheque
========================================================= */
const uploadVoucher = async (req, res) => {
  try {
    await ensureVoucherTables();

    const file = req.file;
    if (!file) {
      return res.status(400).json({
        success: false,
        message: "Please attach a voucher/cheque PDF or scanned image (PNG/JPG).",
      });
    }

    const {
      doc_type,
      voucher_no,
      payee_name,
      amount,
      currency,
      company_program,
      payment_date,
      notes,
    } = req.body;

    if (!voucher_no || !String(voucher_no).trim()) {
      return res.status(400).json({ success: false, message: "Voucher / Cheque No. is required." });
    }
    if (!payee_name || !String(payee_name).trim()) {
      return res.status(400).json({ success: false, message: "Payee Name is required." });
    }
    const numericAmount = parseFloat(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ success: false, message: "Please enter a valid positive amount." });
    }

    const cleanNo = String(voucher_no).trim();
    const finalDocType = ALLOWED_DOC_TYPES.includes(doc_type) ? doc_type : "Payment Voucher";
    const finalCurrency = ["PKR", "USD", "AED", "SAR", "EUR", "GBP"].includes(currency)
      ? currency
      : "PKR";

    // Duplicate Cheque / Voucher protection (among non-voided records)
    const dupCheck = await pool.query(
      `
      SELECT id, status FROM vouchers
      WHERE LOWER(voucher_no) = LOWER($1)
        AND status != 'Voided'
      LIMIT 1
      `,
      [cleanNo]
    );
    if (dupCheck.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: `Duplicate detected: A document with Voucher/Cheque No. "${cleanNo}" already exists (Status: ${dupCheck.rows[0].status}).`,
      });
    }

    const id = `vch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const inserted = await pool.query(
      `
      INSERT INTO vouchers (
        id, doc_type, voucher_no, payee_name, amount, currency,
        company_program, payment_date, notes, status,
        original_file_name, original_mime_type, original_file_size, original_file_data,
        uploaded_by, uploaded_by_name, uploaded_by_email
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Pending', $10, $11, $12, $13, $14, $15, $16)
      RETURNING id, doc_type, voucher_no, status, created_at
      `,
      [
        id,
        finalDocType,
        cleanNo,
        String(payee_name).trim(),
        numericAmount,
        finalCurrency,
        String(company_program || "").trim(),
        payment_date ? String(payment_date).split("T")[0] : null,
        String(notes || "").trim(),
        file.originalname || "voucher",
        file.mimetype || "application/octet-stream",
        file.size || file.buffer.length,
        file.buffer,
        req.user?.id || "unknown",
        req.user?.full_name || "Staff Member",
        req.user?.email || "",
      ]
    );

    await logAudit({
      voucherId: id,
      action: "UPLOADED",
      user: req.user,
      comment: `${finalDocType} #${cleanNo} (${finalCurrency} ${numericAmount.toLocaleString()}) uploaded for Chairman approval.`,
    });

    // Notify Admin / Chairman immediately
    notifyAdminsAndChairman({
      actorId: req.user?.id,
      actorName: req.user?.full_name || "Staff Member",
      title: `New ${finalDocType} #${cleanNo} Awaiting Approval`,
      message: `${req.user?.full_name || "A team member"} uploaded ${finalDocType} #${cleanNo} for ${payee_name} (${finalCurrency} ${numericAmount.toLocaleString()}).`,
      entityId: id,
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      message: "Voucher submitted securely! Only Admin / Chairman can view and E-Stamp it.",
      reference: inserted.rows[0],
    });
  } catch (error) {
    console.error("uploadVoucher error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to upload voucher.",
    });
  }
};

/* =========================================================
   HELPER: Convert numeric amount to English words
========================================================= */
const numberToWords = (num) => {
  const n = Math.floor(Math.abs(Number(num) || 0));
  if (n === 0) return "Zero";
  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const helper = (val) => {
    if (val === 0) return "";
    if (val < 20) return ones[val] + " ";
    if (val < 100) return tens[Math.floor(val / 10)] + " " + helper(val % 10);
    return ones[Math.floor(val / 100)] + " Hundred " + helper(val % 100);
  };

  let result = "";
  let rem = n;
  if (Math.floor(rem / 1000000000) > 0) {
    result += helper(Math.floor(rem / 1000000000)) + "Billion ";
    rem %= 1000000000;
  }
  if (Math.floor(rem / 1000000) > 0) {
    result += helper(Math.floor(rem / 1000000)) + "Million ";
    rem %= 1000000;
  }
  if (Math.floor(rem / 1000) > 0) {
    result += helper(Math.floor(rem / 1000)) + "Thousand ";
    rem %= 1000;
  }
  result += helper(rem);
  return result.trim();
};

/* =========================================================
   HELPER: Generate Executive Al Rahim Group Voucher PDF
========================================================= */
const generateVoucherPdf = async ({
  docType,
  voucherNo,
  payeeName,
  totalAmount,
  currency,
  companyProgram,
  paymentDate,
  paymentMethod,
  bankRef,
  notes,
  items,
  preparedByName,
}) => {
  const safe = (s) =>
    String(s || "")
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/[\u2022]/g, "|")
      .replace(/[^\x20-\x7E]/g, "");

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
  const { width, height } = page.getSize();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Palette
  const navy = rgb(0.055, 0.09, 0.165);      // #0e172a
  const indigo = rgb(0.31, 0.275, 0.898);    // #4f46e5
  const emerald = rgb(0.02, 0.48, 0.34);     // #057a57
  const gold = rgb(0.85, 0.65, 0.13);        // #d9a621
  const slate = rgb(0.39, 0.45, 0.55);       // #64748b
  const ink = rgb(0.11, 0.14, 0.2);          // #1c2433
  const border = rgb(0.85, 0.88, 0.92);
  const softBg = rgb(0.968, 0.975, 0.988);
  const zebraBg = rgb(0.985, 0.988, 0.996);

  const margin = 30;
  const contentW = width - margin * 2;
  const innerX = margin + 16;
  const innerW = contentW - 32;

  const drawRightText = (text, rightX, yPos, size, font, color) => {
    const clean = safe(text);
    const tw = font.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: rightX - tw, y: yPos, size, font, color });
  };

  // Subtle diagonal corporate watermark
  page.drawText("AL RAHIM GROUP", {
    x: 115,
    y: 280,
    size: 50,
    font: fontBold,
    color: rgb(0.93, 0.94, 0.97),
    rotate: degrees(34),
  });

  // Outer double border frame
  page.drawRectangle({
    x: margin,
    y: margin,
    width: contentW,
    height: height - margin * 2,
    borderColor: rgb(0.76, 0.8, 0.86),
    borderWidth: 1.2,
  });
  page.drawRectangle({
    x: margin + 3,
    y: margin + 3,
    width: contentW - 6,
    height: height - margin * 2 - 6,
    borderColor: rgb(0.9, 0.92, 0.95),
    borderWidth: 0.6,
  });

  // ── HEADER BAND ──
  const headerH = 104;
  const headerY = height - margin - headerH;
  page.drawRectangle({
    x: margin,
    y: headerY,
    width: contentW,
    height: headerH,
    color: navy,
  });
  // Double accent bar (Indigo + Gold)
  page.drawRectangle({
    x: margin,
    y: headerY - 4,
    width: contentW,
    height: 4,
    color: indigo,
  });
  page.drawRectangle({
    x: margin,
    y: headerY - 6,
    width: contentW,
    height: 2,
    color: gold,
  });

  // White rounded frame holding Al Rahim Group Logo
  const logoBoxSize = 62;
  const logoBoxX = innerX;
  const logoBoxY = headerY + (headerH - logoBoxSize) / 2;
  page.drawRectangle({
    x: logoBoxX,
    y: logoBoxY,
    width: logoBoxSize,
    height: logoBoxSize,
    color: rgb(1, 1, 1),
    borderColor: gold,
    borderWidth: 1.2,
  });

  try {
    const logoCandidates = [
      path.join(__dirname, "../assets/arg-logo.jpg"),
      path.join(process.cwd(), "assets/arg-logo.jpg"),
      path.join(process.cwd(), "Backend-main/assets/arg-logo.jpg"),
    ];
    const logoPath = logoCandidates.find((p) => fs.existsSync(p));
    if (logoPath) {
      const logoBytes = fs.readFileSync(logoPath);
      const logoImg = await pdfDoc.embedJpg(logoBytes);
      const maxDim = logoBoxSize - 8;
      const ratio = Math.min(maxDim / logoImg.width, maxDim / logoImg.height);
      const lw = logoImg.width * ratio;
      const lh = logoImg.height * ratio;
      page.drawImage(logoImg, {
        x: logoBoxX + (logoBoxSize - lw) / 2,
        y: logoBoxY + (logoBoxSize - lh) / 2,
        width: lw,
        height: lh,
      });
    }
  } catch {
    // Logo optional fallback
    page.drawText("ARG", {
      x: logoBoxX + 16,
      y: logoBoxY + 24,
      size: 14,
      font: fontBold,
      color: navy,
    });
  }

  // Company Title beside logo
  const titleX = logoBoxX + logoBoxSize + 14;
  page.drawText("AL RAHIM GROUP", {
    x: titleX,
    y: headerY + 60,
    size: 19,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText("FINANCE & ACCOUNTS DEPARTMENT", {
    x: titleX,
    y: headerY + 44,
    size: 8.2,
    font: fontBold,
    color: rgb(0.92, 0.78, 0.42),
  });
  page.drawText("Official Computer-Generated Financial Voucher", {
    x: titleX,
    y: headerY + 30,
    size: 7.5,
    font: fontRegular,
    color: rgb(0.75, 0.8, 0.9),
  });

  // Right-aligned Voucher Summary Box inside Header
  const rightX = width - margin - 16;
  const badgeW = 162;
  const badgeX = rightX - badgeW;
  page.drawRectangle({
    x: badgeX,
    y: headerY + 14,
    width: badgeW,
    height: 76,
    color: rgb(0.11, 0.16, 0.27),
    borderColor: rgb(0.32, 0.39, 0.56),
    borderWidth: 0.8,
  });
  page.drawRectangle({
    x: badgeX,
    y: headerY + 70,
    width: badgeW,
    height: 20,
    color: indigo,
  });
  const docLabel = safe(docType).toUpperCase().slice(0, 22);
  const docLabelW = fontBold.widthOfTextAtSize(docLabel, 8.8);
  page.drawText(docLabel, {
    x: badgeX + (badgeW - docLabelW) / 2,
    y: headerY + 76.5,
    size: 8.8,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  page.drawText("VOUCHER NO.", {
    x: badgeX + 10,
    y: headerY + 56,
    size: 6.2,
    font: fontBold,
    color: rgb(0.65, 0.72, 0.85),
  });
  drawRightText(voucherNo, badgeX + badgeW - 10, headerY + 55, 9.2, fontBold, rgb(1, 1, 1));

  page.drawLine({
    start: { x: badgeX + 10, y: headerY + 47 },
    end: { x: badgeX + badgeW - 10, y: headerY + 47 },
    thickness: 0.5,
    color: rgb(0.25, 0.31, 0.44),
  });

  const displayDate = paymentDate || new Date().toISOString().split("T")[0];
  page.drawText("DATE", {
    x: badgeX + 10,
    y: headerY + 35,
    size: 6.2,
    font: fontBold,
    color: rgb(0.65, 0.72, 0.85),
  });
  drawRightText(displayDate, badgeX + badgeW - 10, headerY + 35, 8.5, fontBold, rgb(1, 1, 1));

  page.drawText("STATUS", {
    x: badgeX + 10,
    y: headerY + 21,
    size: 6.2,
    font: fontBold,
    color: rgb(0.65, 0.72, 0.85),
  });
  drawRightText("PENDING APPROVAL", badgeX + badgeW - 10, headerY + 21, 7, fontBold, rgb(0.98, 0.78, 0.3));

  // ── METADATA GRID ──
  let curY = headerY - 24;
  const colGap = 12;
  const halfW = (innerW - colGap) / 2;

  const drawMetaCard = (label, value, xPos, yTop, w) => {
    const cardH = 38;
    page.drawRectangle({
      x: xPos,
      y: yTop - cardH,
      width: w,
      height: cardH,
      color: softBg,
      borderColor: border,
      borderWidth: 0.7,
    });
    page.drawRectangle({
      x: xPos,
      y: yTop - cardH,
      width: 3,
      height: cardH,
      color: indigo,
    });
    page.drawText(safe(label).toUpperCase(), {
      x: xPos + 10,
      y: yTop - 12,
      size: 6.5,
      font: fontBold,
      color: slate,
    });
    page.drawText(safe(value || "-").slice(0, 38), {
      x: xPos + 10,
      y: yTop - 27,
      size: 9.8,
      font: fontBold,
      color: ink,
    });
  };

  drawMetaCard("Payee / Paid To", payeeName, innerX, curY, halfW);
  drawMetaCard("Company / Program", companyProgram || "General / Head Office", innerX + halfW + colGap, curY, halfW);
  curY -= 48;
  drawMetaCard("Payment Method", paymentMethod || "Bank Transfer", innerX, curY, halfW);
  drawMetaCard("Bank / Cheque / Ref #", bankRef || "N/A", innerX + halfW + colGap, curY, halfW);
  curY -= 48;
  drawMetaCard("Prepared By", preparedByName || "Staff Member", innerX, curY, halfW);
  drawMetaCard("Currency", currency, innerX + halfW + colGap, curY, halfW);

  // ── ITEMIZED PARTICULARS TABLE ──
  curY -= 58;
  page.drawText("PAYMENT PARTICULARS & BREAKDOWN", {
    x: innerX,
    y: curY + 7,
    size: 7.5,
    font: fontBold,
    color: slate,
  });

  const tblHeaderH = 26;
  page.drawRectangle({
    x: innerX,
    y: curY - tblHeaderH,
    width: innerW,
    height: tblHeaderH,
    color: navy,
  });
  page.drawText("#", {
    x: innerX + 12,
    y: curY - 16.5,
    size: 8.2,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText("DESCRIPTION / PARTICULARS", {
    x: innerX + 38,
    y: curY - 16.5,
    size: 8.2,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  drawRightText(`AMOUNT (${currency})`, innerX + innerW - 14, curY - 16.5, 8.2, fontBold, rgb(1, 1, 1));

  curY -= tblHeaderH;
  const rows =
    items && items.length > 0
      ? items
      : [{ description: notes || `${docType} payment to ${payeeName}`, amount: totalAmount }];

  rows.slice(0, 10).forEach((item, idx) => {
    const rowH = 28;
    page.drawRectangle({
      x: innerX,
      y: curY - rowH,
      width: innerW,
      height: rowH,
      color: idx % 2 === 0 ? rgb(1, 1, 1) : zebraBg,
      borderColor: border,
      borderWidth: 0.6,
    });
    page.drawText(String(idx + 1).padStart(2, "0"), {
      x: innerX + 12,
      y: curY - 18,
      size: 8.5,
      font: fontBold,
      color: slate,
    });
    page.drawText(safe(item.description || "-").slice(0, 66), {
      x: innerX + 38,
      y: curY - 18,
      size: 9.2,
      font: fontRegular,
      color: ink,
    });
    const amtText = Number(item.amount || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    drawRightText(amtText, innerX + innerW - 14, curY - 18, 9.5, fontBold, ink);
    curY -= rowH;
  });

  // Total Payable Banner
  const totalH = 38;
  page.drawRectangle({
    x: innerX,
    y: curY - totalH,
    width: innerW,
    height: totalH,
    color: rgb(0.93, 0.94, 1),
    borderColor: indigo,
    borderWidth: 1.1,
  });
  page.drawRectangle({
    x: innerX + innerW - 180,
    y: curY - totalH,
    width: 180,
    height: totalH,
    color: navy,
  });
  page.drawText("TOTAL PAYABLE AMOUNT", {
    x: innerX + 14,
    y: curY - 23,
    size: 9.5,
    font: fontBold,
    color: indigo,
  });
  const totalFormatted = `${currency} ${Number(totalAmount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  drawRightText(totalFormatted, innerX + innerW - 14, curY - 23.5, 12, fontBold, rgb(1, 1, 1));
  curY -= totalH + 18;

  // Amount in Words Box
  const wordsH = 40;
  page.drawRectangle({
    x: innerX,
    y: curY - wordsH,
    width: innerW,
    height: wordsH,
    color: rgb(0.94, 0.99, 0.96),
    borderColor: rgb(0.7, 0.89, 0.79),
    borderWidth: 0.8,
  });
  page.drawRectangle({
    x: innerX,
    y: curY - wordsH,
    width: 4,
    height: wordsH,
    color: emerald,
  });
  page.drawText("AMOUNT IN WORDS", {
    x: innerX + 14,
    y: curY - 13,
    size: 6.8,
    font: fontBold,
    color: emerald,
  });
  page.drawText(safe(`${currency} ${numberToWords(totalAmount)} Only`).slice(0, 82), {
    x: innerX + 14,
    y: curY - 29,
    size: 9.8,
    font: fontBold,
    color: ink,
  });
  curY -= wordsH + 14;

  // Notes / Remarks Box
  if (notes) {
    const notesH = 38;
    page.drawRectangle({
      x: innerX,
      y: curY - notesH,
      width: innerW,
      height: notesH,
      color: softBg,
      borderColor: border,
      borderWidth: 0.6,
    });
    page.drawText("NOTES / NARRATION", {
      x: innerX + 12,
      y: curY - 13,
      size: 6.5,
      font: fontBold,
      color: slate,
    });
    page.drawText(safe(notes).slice(0, 96), {
      x: innerX + 12,
      y: curY - 27,
      size: 8.8,
      font: fontRegular,
      color: ink,
    });
  }

  // ── AUTHORIZATION & E-STAMP BOXES (BOTTOM) ──
  const boxTopY = 166;
  const boxH = 88;
  const sigGap = 10;
  const sigW = (innerW - sigGap * 2) / 3;

  const sigCols = [
    { title: "PREPARED BY", sub: safe(preparedByName || "Staff Member").slice(0, 24), hint: "Submitted electronically" },
    { title: "CHECKED BY (FINANCE)", sub: "Accounts / Finance", hint: "Signature & Date" },
    { title: "APPROVED BY (CHAIRMAN)", sub: "Official E-Stamp Seal", hint: "Apply E-Stamp here" },
  ];

  sigCols.forEach((col, i) => {
    const bx = innerX + i * (sigW + sigGap);
    page.drawRectangle({
      x: bx,
      y: boxTopY - boxH,
      width: sigW,
      height: boxH,
      color: i === 2 ? rgb(0.96, 0.995, 0.975) : rgb(1, 1, 1),
      borderColor: i === 2 ? emerald : border,
      borderWidth: i === 2 ? 1 : 0.7,
    });
    page.drawRectangle({
      x: bx,
      y: boxTopY - 18,
      width: sigW,
      height: 18,
      color: i === 2 ? emerald : softBg,
    });
    page.drawText(col.title, {
      x: bx + 8,
      y: boxTopY - 12,
      size: 6.4,
      font: fontBold,
      color: i === 2 ? rgb(1, 1, 1) : slate,
    });

    if (i < 2) {
      page.drawLine({
        start: { x: bx + 12, y: boxTopY - 56 },
        end: { x: bx + sigW - 12, y: boxTopY - 56 },
        thickness: 0.7,
        color: slate,
      });
    }
    page.drawText(col.sub, {
      x: bx + 10,
      y: boxTopY - 68,
      size: 7.4,
      font: fontBold,
      color: ink,
    });
    page.drawText(col.hint, {
      x: bx + 10,
      y: boxTopY - 79,
      size: 6.3,
      font: fontRegular,
      color: slate,
    });
  });

  // ── CORPORATE FOOTER ──
  page.drawLine({
    start: { x: innerX, y: 60 },
    end: { x: innerX + innerW, y: 60 },
    thickness: 0.6,
    color: border,
  });
  page.drawText("AL RAHIM GROUP  |  Project Intelligence & Finance Portal  |  Confidential Document", {
    x: innerX,
    y: 46,
    size: 6.8,
    font: fontRegular,
    color: slate,
  });
  drawRightText(
    `Generated: ${formatPKTDateTime(new Date())} PKT`,
    innerX + innerW,
    46,
    6.8,
    fontRegular,
    slate
  );

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
};

/* =========================================================
   POST /api/vouchers/generate
   ANY authenticated user can generate an official Voucher PDF
========================================================= */
const createGeneratedVoucher = async (req, res) => {
  try {
    await ensureVoucherTables();

    const {
      doc_type,
      voucher_no,
      payee_name,
      amount,
      currency,
      company_program,
      payment_date,
      payment_method,
      bank_ref,
      notes,
      items,
    } = req.body;

    if (!payee_name || !String(payee_name).trim()) {
      return res.status(400).json({ success: false, message: "Payee Name is required." });
    }

    const finalDocType = ALLOWED_DOC_TYPES.includes(doc_type) ? doc_type : "Payment Voucher";
    const finalCurrency = ["PKR", "USD", "AED", "SAR", "EUR", "GBP"].includes(currency)
      ? currency
      : "PKR";

    // Parse optional line items
    const validItems = Array.isArray(items)
      ? items
          .map((it) => ({
            description: String(it?.description || "").trim(),
            amount: parseFloat(it?.amount) || 0,
          }))
          .filter((it) => it.description && it.amount > 0)
      : [];

    const itemsSum = validItems.reduce((acc, it) => acc + it.amount, 0);
    const numericAmount = validItems.length > 0 ? itemsSum : parseFloat(amount);

    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid positive amount (or line items with amounts).",
      });
    }

    const prefixMap = {
      "Payment Voucher": "PV",
      Cheque: "CHQ",
      "Petty Cash": "PCV",
      "Bank Transfer": "BTR",
      Invoice: "INV",
      "Purchase Order": "PO",
    };
    const prefix = prefixMap[finalDocType] || "VCH";
    const cleanNo =
      voucher_no && String(voucher_no).trim()
        ? String(voucher_no).trim()
        : `${prefix}-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    // Duplicate check
    const dupCheck = await pool.query(
      `SELECT id, status FROM vouchers WHERE LOWER(voucher_no) = LOWER($1) AND status != 'Voided' LIMIT 1`,
      [cleanNo]
    );
    if (dupCheck.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: `Duplicate detected: Voucher/Cheque No. "${cleanNo}" already exists (Status: ${dupCheck.rows[0].status}).`,
      });
    }

    const pdfBuffer = await generateVoucherPdf({
      docType: finalDocType,
      voucherNo: cleanNo,
      payeeName: String(payee_name).trim(),
      totalAmount: numericAmount,
      currency: finalCurrency,
      companyProgram: String(company_program || "").trim(),
      paymentDate: payment_date ? String(payment_date).split("T")[0] : new Date().toISOString().split("T")[0],
      paymentMethod: String(payment_method || "Bank Transfer").trim(),
      bankRef: String(bank_ref || "").trim(),
      notes: String(notes || "").trim(),
      items: validItems,
      preparedByName: req.user?.full_name || "Staff Member",
    });

    const id = `vch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const fileName = `${cleanNo.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;

    const inserted = await pool.query(
      `
      INSERT INTO vouchers (
        id, doc_type, voucher_no, payee_name, amount, currency,
        company_program, payment_date, notes, status,
        original_file_name, original_mime_type, original_file_size, original_file_data,
        uploaded_by, uploaded_by_name, uploaded_by_email
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Pending', $10, 'application/pdf', $11, $12, $13, $14, $15)
      RETURNING id, doc_type, voucher_no, status, created_at
      `,
      [
        id,
        finalDocType,
        cleanNo,
        String(payee_name).trim(),
        numericAmount,
        finalCurrency,
        String(company_program || "").trim(),
        payment_date ? String(payment_date).split("T")[0] : new Date().toISOString().split("T")[0],
        String(notes || "").trim(),
        fileName,
        pdfBuffer.length,
        pdfBuffer,
        req.user?.id || "unknown",
        req.user?.full_name || "Staff Member",
        req.user?.email || "",
      ]
    );

    await logAudit({
      voucherId: id,
      action: "GENERATED",
      user: req.user,
      comment: `System-generated ${finalDocType} #${cleanNo} (${finalCurrency} ${numericAmount.toLocaleString()}) submitted for Chairman approval.`,
    });

    notifyAdminsAndChairman({
      actorId: req.user?.id,
      actorName: req.user?.full_name || "Staff Member",
      title: `New Generated ${finalDocType} #${cleanNo}`,
      message: `${req.user?.full_name || "A team member"} generated ${finalDocType} #${cleanNo} for ${payee_name} (${finalCurrency} ${numericAmount.toLocaleString()}).`,
      entityId: id,
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      message: "Voucher generated and submitted securely for Chairman approval!",
      reference: inserted.rows[0],
    });
  } catch (error) {
    console.error("createGeneratedVoucher error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to generate voucher PDF: " + (error.message || "Unknown error"),
    });
  }
};

/* =========================================================
   GET /api/vouchers
   STRICTLY Admin / Chairman only
========================================================= */
const getVouchers = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Confidential: Only Admin / Chairman can view vouchers.",
      });
    }

    const { status, docType, search, uploadedBy, period } = req.query;

    const allRes = await pool.query(`
      SELECT
        id, doc_type, voucher_no, payee_name, amount, currency,
        company_program, TO_CHAR(payment_date, 'YYYY-MM-DD') AS payment_date,
        notes, status,
        original_file_name, original_mime_type, original_file_size,
        stamped_file_name, stamped_sha256, verification_code, stamp_position,
        stamped_by, stamped_by_name, stamped_at,
        decision_comment, void_reason,
        uploaded_by, uploaded_by_name, uploaded_by_email,
        created_at, updated_at,
        (stamped_file_data IS NOT NULL) AS has_stamped_file
      FROM vouchers
      ORDER BY created_at DESC
    `);

    const rows = allRes.rows;
    const uploaders = Array.from(
      new Set(rows.map((r) => r.uploaded_by_name).filter(Boolean))
    ).sort((a, b) => String(a).localeCompare(String(b)));

    const summary = {
      total: rows.length,
      pending: rows.filter((r) => r.status === "Pending").length,
      approved: rows.filter((r) => r.status === "Approved").length,
      revision: rows.filter((r) => r.status === "Revision Requested").length,
      rejected: rows.filter((r) => r.status === "Rejected").length,
      voided: rows.filter((r) => r.status === "Voided").length,
      approvedAmountPKR: rows
        .filter((r) => r.status === "Approved" && r.currency === "PKR")
        .reduce((sum, r) => sum + Number(r.amount || 0), 0),
    };

    let filtered = rows;
    if (status && status !== "All") {
      filtered = filtered.filter((r) => r.status === status);
    }
    if (docType && docType !== "All") {
      filtered = filtered.filter((r) => r.doc_type === docType);
    }
    if (uploadedBy && uploadedBy !== "All") {
      filtered = filtered.filter(
        (r) => String(r.uploaded_by_name || "") === String(uploadedBy)
      );
    }
    if (period && period !== "all") {
      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      let cutoff = null;
      if (period === "today") {
        cutoff = startOfToday;
      } else if (period === "week") {
        const day = now.getDay(); // 0 = Sun
        const diff = day === 0 ? 6 : day - 1; // start Monday
        cutoff = new Date(startOfToday.getTime() - diff * 86400000);
      } else if (period === "month") {
        cutoff = new Date(now.getFullYear(), now.getMonth(), 1);
      } else if (period === "last30") {
        cutoff = new Date(now.getTime() - 30 * 86400000);
      }
      if (cutoff) {
        filtered = filtered.filter((r) => new Date(r.created_at) >= cutoff);
      }
    }
    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      filtered = filtered.filter(
        (r) =>
          (r.voucher_no || "").toLowerCase().includes(q) ||
          (r.payee_name || "").toLowerCase().includes(q) ||
          (r.uploaded_by_name || "").toLowerCase().includes(q) ||
          (r.company_program || "").toLowerCase().includes(q) ||
          (r.verification_code || "").toLowerCase().includes(q)
      );
    }

    return res.status(200).json({
      success: true,
      summary,
      uploaders,
      vouchers: filtered,
    });
  } catch (error) {
    console.error("getVouchers error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch vouchers." });
  }
};

/* =========================================================
   GET /api/vouchers/stamp-settings
   STRICTLY Admin / Chairman only
========================================================= */
const getStampSettings = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }

    const result = await pool.query(
      `SELECT id, label, stamp_image_data, stamp_mime_type, (pin_hash IS NOT NULL) AS has_pin, updated_by, updated_at
       FROM company_stamps WHERE id = $1`,
      [DEFAULT_STAMP_ID]
    );
    const row = result.rows[0];
    let stampPreviewUrl = null;
    if (row?.stamp_image_data) {
      stampPreviewUrl = `data:${row.stamp_mime_type || "image/png"};base64,${row.stamp_image_data.toString("base64")}`;
    }

    return res.status(200).json({
      success: true,
      settings: {
        label: row?.label || "Al Rahim Group — Chairman Approved",
        hasCustomImage: Boolean(row?.stamp_image_data),
        hasPin: Boolean(row?.has_pin),
        stampPreviewUrl,
        updated_at: row?.updated_at,
      },
    });
  } catch (error) {
    console.error("getStampSettings error:", error);
    return res.status(500).json({ success: false, message: "Failed to load stamp settings." });
  }
};

/* =========================================================
   POST /api/vouchers/stamp-settings
   STRICTLY Admin / Chairman only
========================================================= */
const updateStampSettings = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }

    const { label, newPin } = req.body;
    const file = req.file;

    if (newPin !== undefined && String(newPin).trim() !== "") {
      const pinStr = String(newPin).trim();
      if (!/^\d{4,6}$/.test(pinStr)) {
        return res.status(400).json({
          success: false,
          message: "Approval PIN must be 4 to 6 numeric digits.",
        });
      }
      const pinHash = await bcrypt.hash(pinStr, 10);
      await pool.query(
        `UPDATE company_stamps SET pin_hash = $1, updated_by = $2, updated_at = NOW() WHERE id = $3`,
        [pinHash, req.user?.full_name || req.user?.id, DEFAULT_STAMP_ID]
      );
    }

    if (label !== undefined && String(label).trim()) {
      await pool.query(
        `UPDATE company_stamps SET label = $1, updated_by = $2, updated_at = NOW() WHERE id = $3`,
        [String(label).trim(), req.user?.full_name || req.user?.id, DEFAULT_STAMP_ID]
      );
    }

    if (file) {
      await pool.query(
        `UPDATE company_stamps SET stamp_image_data = $1, stamp_mime_type = $2, updated_by = $3, updated_at = NOW() WHERE id = $4`,
        [file.buffer, file.mimetype || "image/png", req.user?.full_name || req.user?.id, DEFAULT_STAMP_ID]
      );
    }

    return res.status(200).json({
      success: true,
      message: "E-Stamp settings updated successfully.",
    });
  } catch (error) {
    console.error("updateStampSettings error:", error);
    return res.status(500).json({ success: false, message: "Failed to update stamp settings." });
  }
};

/* =========================================================
   GET /api/vouchers/:id
   STRICTLY Admin / Chairman only
========================================================= */
const getVoucherDetail = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Confidential: Only Admin / Chairman can view voucher details.",
      });
    }

    const { id } = req.params;
    const vRes = await pool.query(
      `
      SELECT
        id, doc_type, voucher_no, payee_name, amount, currency,
        company_program, TO_CHAR(payment_date, 'YYYY-MM-DD') AS payment_date,
        notes, status,
        original_file_name, original_mime_type, original_file_size,
        stamped_file_name, stamped_sha256, verification_code, stamp_position,
        stamped_by, stamped_by_name, stamped_at,
        decision_comment, void_reason,
        uploaded_by, uploaded_by_name, uploaded_by_email,
        created_at, updated_at,
        (stamped_file_data IS NOT NULL) AS has_stamped_file
      FROM vouchers
      WHERE id = $1
      `,
      [id]
    );

    if (vRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Voucher not found." });
    }

    const logsRes = await pool.query(
      `SELECT * FROM voucher_audit_logs WHERE voucher_id = $1 ORDER BY created_at DESC`,
      [id]
    );

    return res.status(200).json({
      success: true,
      voucher: vRes.rows[0],
      auditLogs: logsRes.rows,
    });
  } catch (error) {
    console.error("getVoucherDetail error:", error);
    return res.status(500).json({ success: false, message: "Failed to load voucher details." });
  }
};

/* =========================================================
   GET /api/vouchers/:id/file/original
   STRICTLY Admin / Chairman only
========================================================= */
const serveOriginalFile = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }

    const { id } = req.params;
    const result = await pool.query(
      `SELECT original_file_name, original_mime_type, original_file_data FROM vouchers WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0 || !result.rows[0].original_file_data) {
      return res.status(404).json({ success: false, message: "File not found." });
    }

    const row = result.rows[0];
    const isDownload = req.query.download === "1";
    if (isDownload) {
      await logAudit({ voucherId: id, action: "DOWNLOADED_ORIGINAL", user: req.user });
    }

    res.setHeader("Content-Type", row.original_mime_type || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `${isDownload ? "attachment" : "inline"}; filename="${encodeURIComponent(row.original_file_name || "voucher")}"`
    );
    return res.send(row.original_file_data);
  } catch (error) {
    console.error("serveOriginalFile error:", error);
    return res.status(500).json({ success: false, message: "Failed to load file." });
  }
};

/* =========================================================
   GET /api/vouchers/:id/file/stamped
   STRICTLY Admin / Chairman only
========================================================= */
const serveStampedFile = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }

    const { id } = req.params;
    const result = await pool.query(
      `SELECT stamped_file_name, stamped_file_data FROM vouchers WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0 || !result.rows[0].stamped_file_data) {
      return res.status(404).json({ success: false, message: "Stamped PDF not available yet." });
    }

    const row = result.rows[0];
    const isDownload = req.query.download === "1";
    if (isDownload) {
      await logAudit({ voucherId: id, action: "DOWNLOADED_STAMPED", user: req.user });
    }

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `${isDownload ? "attachment" : "inline"}; filename="${encodeURIComponent(row.stamped_file_name || "stamped-voucher.pdf")}"`
    );
    return res.send(row.stamped_file_data);
  } catch (error) {
    console.error("serveStampedFile error:", error);
    return res.status(500).json({ success: false, message: "Failed to load stamped PDF." });
  }
};

/* =========================================================
   POST /api/vouchers/:id/approve
   STRICTLY Admin / Chairman only — verifies PIN & burns E-Stamp
========================================================= */
const approveAndStampVoucher = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Only Admin / Chairman can approve and apply E-Stamp.",
      });
    }

    const { id } = req.params;
    const { pin, stampPosition = "bottom-right", comment = "" } = req.body;

    if (!pin || !String(pin).trim()) {
      return res.status(400).json({
        success: false,
        message: "Chairman Approval PIN is required to apply the E-Stamp.",
      });
    }

    const stampRes = await pool.query(`SELECT * FROM company_stamps WHERE id = $1`, [
      DEFAULT_STAMP_ID,
    ]);
    const stampRow = stampRes.rows[0];

    const pinValid = stampRow?.pin_hash
      ? await bcrypt.compare(String(pin).trim(), stampRow.pin_hash)
      : String(pin).trim() === DEFAULT_APPROVAL_PIN;

    if (!pinValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid Approval PIN. E-Stamp was not applied.",
      });
    }

    const vRes = await pool.query(`SELECT * FROM vouchers WHERE id = $1`, [id]);
    if (vRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Voucher not found." });
    }
    const voucher = vRes.rows[0];

    if (voucher.status === "Approved") {
      return res.status(400).json({ success: false, message: "This voucher is already approved and locked." });
    }
    if (voucher.status === "Voided") {
      return res.status(400).json({ success: false, message: "Cannot approve a voided voucher." });
    }

    const verificationCode = `ARG-VCH-${new Date().getFullYear()}-${crypto
      .randomBytes(3)
      .toString("hex")
      .toUpperCase()}`;

    const { pdfBuffer, sha256 } = await applyEStampToFile({
      fileBuffer: voucher.original_file_data,
      mimeType: voucher.original_mime_type,
      stampRow,
      verificationCode,
      stampedByName: req.user?.full_name || "Chairman",
      stampPosition,
      voucherNo: voucher.voucher_no,
      docType: voucher.doc_type,
    });

    const stampedFileName = `STAMPED-${voucher.voucher_no.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;

    await pool.query(
      `
      UPDATE vouchers
      SET
        status = 'Approved',
        stamped_file_name = $1,
        stamped_file_data = $2,
        stamped_sha256 = $3,
        verification_code = $4,
        stamp_position = $5,
        stamped_by = $6,
        stamped_by_name = $7,
        stamped_at = NOW(),
        decision_comment = $8,
        updated_at = NOW()
      WHERE id = $9
      `,
      [
        stampedFileName,
        pdfBuffer,
        sha256,
        verificationCode,
        stampPosition,
        req.user?.id || null,
        req.user?.full_name || "Chairman",
        String(comment || "").trim(),
        id,
      ]
    );

    await logAudit({
      voucherId: id,
      action: "APPROVED_STAMPED",
      user: req.user,
      comment: `Approved & E-Stamped (${verificationCode}). SHA-256: ${sha256.slice(0, 16)}... ${comment ? `Note: ${comment}` : ""}`.trim(),
    });

    // Notify uploader that their voucher was approved (without exposing the voucher list)
    if (voucher.uploaded_by && String(voucher.uploaded_by) !== String(req.user?.id)) {
      createNotification({
        userId: voucher.uploaded_by,
        actorId: req.user?.id,
        actorName: req.user?.full_name || "Chairman",
        type: "voucher_approved",
        title: `Voucher Approved: #${voucher.voucher_no}`,
        message: `Your ${voucher.doc_type} #${voucher.voucher_no} has been reviewed and E-Stamped by ${req.user?.full_name || "Chairman"}.`,
        link: "/vouchers",
        entityId: id,
      }).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: "Voucher approved and permanently E-Stamped!",
      verificationCode,
      sha256,
    });
  } catch (error) {
    console.error("approveAndStampVoucher error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to stamp voucher: " + (error.message || "Unknown error"),
    });
  }
};

/* =========================================================
   POST /api/vouchers/:id/revision
========================================================= */
const requestRevisionVoucher = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }
    const { id } = req.params;
    const { comment } = req.body;
    if (!comment || !String(comment).trim()) {
      return res.status(400).json({ success: false, message: "Please provide a revision comment." });
    }

    const vRes = await pool.query(`SELECT id, status, voucher_no, doc_type, uploaded_by FROM vouchers WHERE id = $1`, [id]);
    if (vRes.rows.length === 0) return res.status(404).json({ success: false, message: "Voucher not found." });
    const v = vRes.rows[0];
    if (v.status === "Approved" || v.status === "Voided") {
      return res.status(400).json({ success: false, message: `Cannot request revision on a ${v.status} voucher.` });
    }

    await pool.query(
      `UPDATE vouchers SET status = 'Revision Requested', decision_comment = $1, updated_at = NOW() WHERE id = $2`,
      [String(comment).trim(), id]
    );
    await logAudit({ voucherId: id, action: "REVISION_REQUESTED", user: req.user, comment });

    if (v.uploaded_by) {
      createNotification({
        userId: v.uploaded_by,
        actorId: req.user?.id,
        actorName: req.user?.full_name || "Chairman",
        type: "voucher_revision",
        title: `Revision Requested: #${v.voucher_no}`,
        message: `Revision requested on ${v.doc_type} #${v.voucher_no}: ${String(comment).trim()}`,
        link: "/vouchers",
        entityId: id,
      }).catch(() => {});
    }

    return res.status(200).json({ success: true, message: "Revision requested." });
  } catch (error) {
    console.error("requestRevisionVoucher error:", error);
    return res.status(500).json({ success: false, message: "Failed to request revision." });
  }
};

/* =========================================================
   POST /api/vouchers/:id/reject
========================================================= */
const rejectVoucher = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }
    const { id } = req.params;
    const { comment } = req.body;
    if (!comment || !String(comment).trim()) {
      return res.status(400).json({ success: false, message: "Please provide a rejection reason." });
    }

    const vRes = await pool.query(`SELECT id, status, voucher_no, doc_type, uploaded_by FROM vouchers WHERE id = $1`, [id]);
    if (vRes.rows.length === 0) return res.status(404).json({ success: false, message: "Voucher not found." });
    const v = vRes.rows[0];
    if (v.status === "Approved" || v.status === "Voided") {
      return res.status(400).json({ success: false, message: `Cannot reject a ${v.status} voucher.` });
    }

    await pool.query(
      `UPDATE vouchers SET status = 'Rejected', decision_comment = $1, updated_at = NOW() WHERE id = $2`,
      [String(comment).trim(), id]
    );
    await logAudit({ voucherId: id, action: "REJECTED", user: req.user, comment });

    if (v.uploaded_by) {
      createNotification({
        userId: v.uploaded_by,
        actorId: req.user?.id,
        actorName: req.user?.full_name || "Chairman",
        type: "voucher_rejected",
        title: `Voucher Rejected: #${v.voucher_no}`,
        message: `${v.doc_type} #${v.voucher_no} was rejected: ${String(comment).trim()}`,
        link: "/vouchers",
        entityId: id,
      }).catch(() => {});
    }

    return res.status(200).json({ success: true, message: "Voucher rejected." });
  } catch (error) {
    console.error("rejectVoucher error:", error);
    return res.status(500).json({ success: false, message: "Failed to reject voucher." });
  }
};

/* =========================================================
   POST /api/vouchers/:id/void
   Cancels a voucher instead of deleting for financial integrity
========================================================= */
const voidVoucher = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }
    const { id } = req.params;
    const { reason } = req.body;
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ success: false, message: "Please provide a reason for voiding." });
    }

    const vRes = await pool.query(`SELECT id, status FROM vouchers WHERE id = $1`, [id]);
    if (vRes.rows.length === 0) return res.status(404).json({ success: false, message: "Voucher not found." });

    await pool.query(
      `UPDATE vouchers SET status = 'Voided', void_reason = $1, updated_at = NOW() WHERE id = $2`,
      [String(reason).trim(), id]
    );
    await logAudit({ voucherId: id, action: "VOIDED", user: req.user, comment: reason });

    return res.status(200).json({ success: true, message: "Voucher marked as Voided." });
  } catch (error) {
    console.error("voidVoucher error:", error);
    return res.status(500).json({ success: false, message: "Failed to void voucher." });
  }
};

/* =========================================================
   POST /api/vouchers/bulk-approve
   STRICTLY Admin / Chairman only — verifies PIN once & stamps multiple vouchers
========================================================= */
const bulkApproveAndStampVouchers = async (req, res) => {
  try {
    await ensureVoucherTables();
    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Only Admin / Chairman can bulk approve vouchers.",
      });
    }

    const { voucherIds, pin, stampPosition = "bottom-right", comment = "" } = req.body;
    if (!Array.isArray(voucherIds) || voucherIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please select at least one voucher to approve.",
      });
    }
    if (!pin || !String(pin).trim()) {
      return res.status(400).json({
        success: false,
        message: "Chairman Approval PIN is required for bulk approval.",
      });
    }

    const stampRes = await pool.query(`SELECT * FROM company_stamps WHERE id = $1`, [
      DEFAULT_STAMP_ID,
    ]);
    const stampRow = stampRes.rows[0];
    const pinValid = stampRow?.pin_hash
      ? await bcrypt.compare(String(pin).trim(), stampRow.pin_hash)
      : String(pin).trim() === DEFAULT_APPROVAL_PIN;

    if (!pinValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid Approval PIN. Bulk approval aborted.",
      });
    }

    let approvedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const results = [];

    for (const vId of voucherIds) {
      try {
        const vRes = await pool.query(`SELECT * FROM vouchers WHERE id = $1`, [vId]);
        if (vRes.rows.length === 0) {
          skippedCount++;
          continue;
        }
        const voucher = vRes.rows[0];
        if (voucher.status === "Approved" || voucher.status === "Voided") {
          skippedCount++;
          continue;
        }

        const verificationCode = `ARG-VCH-${new Date().getFullYear()}-${crypto
          .randomBytes(3)
          .toString("hex")
          .toUpperCase()}`;

        const { pdfBuffer, sha256 } = await applyEStampToFile({
          fileBuffer: voucher.original_file_data,
          mimeType: voucher.original_mime_type,
          stampRow,
          verificationCode,
          stampedByName: req.user?.full_name || "Chairman",
          stampPosition,
          voucherNo: voucher.voucher_no,
          docType: voucher.doc_type,
        });

        const stampedFileName = `STAMPED-${voucher.voucher_no.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;

        await pool.query(
          `
          UPDATE vouchers
          SET
            status = 'Approved',
            stamped_file_name = $1,
            stamped_file_data = $2,
            stamped_sha256 = $3,
            verification_code = $4,
            stamp_position = $5,
            stamped_by = $6,
            stamped_by_name = $7,
            stamped_at = NOW(),
            decision_comment = $8,
            updated_at = NOW()
          WHERE id = $9
          `,
          [
            stampedFileName,
            pdfBuffer,
            sha256,
            verificationCode,
            stampPosition,
            req.user?.id || null,
            req.user?.full_name || "Chairman",
            String(comment || "Bulk approved").trim(),
            vId,
          ]
        );

        await logAudit({
          voucherId: vId,
          action: "APPROVED_STAMPED",
          user: req.user,
          comment: `Bulk Approved & E-Stamped (${verificationCode}). SHA-256: ${sha256.slice(0, 16)}... ${comment ? `Note: ${comment}` : ""}`.trim(),
        });

        if (voucher.uploaded_by && String(voucher.uploaded_by) !== String(req.user?.id)) {
          createNotification({
            userId: voucher.uploaded_by,
            actorId: req.user?.id,
            actorName: req.user?.full_name || "Chairman",
            type: "voucher_approved",
            title: `Voucher Approved: #${voucher.voucher_no}`,
            message: `Your ${voucher.doc_type} #${voucher.voucher_no} has been approved and E-Stamped by ${req.user?.full_name || "Chairman"}.`,
            link: "/vouchers",
            entityId: vId,
          }).catch(() => {});
        }

        approvedCount++;
        results.push({ id: vId, voucher_no: voucher.voucher_no, verificationCode });
      } catch (err) {
        console.error("Bulk approve item error:", vId, err.message);
        failedCount++;
      }
    }

    return res.status(200).json({
      success: true,
      message: `Bulk approval complete: ${approvedCount} approved & E-Stamped${
        skippedCount > 0 ? `, ${skippedCount} skipped` : ""
      }${failedCount > 0 ? `, ${failedCount} failed` : ""}.`,
      approvedCount,
      skippedCount,
      failedCount,
      results,
    });
  } catch (error) {
    console.error("bulkApproveAndStampVouchers error:", error);
    return res.status(500).json({
      success: false,
      message: "Bulk approval failed: " + (error.message || "Unknown error"),
    });
  }
};

module.exports = {
  ensureVoucherTables,
  getPinStatus,
  setupAccessPin,
  verifyAccessPin,
  uploadVoucher,
  createGeneratedVoucher,
  getVouchers,
  getStampSettings,
  updateStampSettings,
  getVoucherDetail,
  serveOriginalFile,
  serveStampedFile,
  approveAndStampVoucher,
  bulkApproveAndStampVouchers,
  requestRevisionVoucher,
  rejectVoucher,
  voidVoucher,
};
