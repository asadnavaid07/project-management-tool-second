const express = require("express");
const multer = require("multer");
const router = express.Router();
const { authenticate } = require("../middleware/authMiddleware");
const {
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
} = require("../controllers/voucherController");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB max
  fileFilter: (req, file, cb) => {
    const allowed = [
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/jpg",
      "image/webp",
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF, PNG, or JPG files are allowed."));
    }
  },
});

const stampUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (["image/png", "image/jpeg", "image/jpg"].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Stamp image must be PNG or JPG."));
    }
  },
});

router.use(authenticate);

// ANY authenticated user has their own personal PIN to open the Vouchers tab
router.get("/pin-status", getPinStatus);
router.post("/setup-pin", setupAccessPin);
router.post("/verify-pin", verifyAccessPin);

// ANY authenticated user can upload OR auto-generate a voucher/cheque
router.post("/upload", upload.single("file"), uploadVoucher);
router.post("/generate", createGeneratedVoucher);

// Admin / Chairman ONLY routes
router.get("/stamp-settings", getStampSettings);
router.post("/stamp-settings", stampUpload.single("stampImage"), updateStampSettings);
router.post("/bulk-approve", bulkApproveAndStampVouchers);
router.get("/", getVouchers);
router.get("/:id", getVoucherDetail);
router.get("/:id/file/original", serveOriginalFile);
router.get("/:id/file/stamped", serveStampedFile);
router.post("/:id/approve", approveAndStampVoucher);
router.post("/:id/revision", requestRevisionVoucher);
router.post("/:id/reject", rejectVoucher);
router.post("/:id/void", voidVoucher);

module.exports = router;
