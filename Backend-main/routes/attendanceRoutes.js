const express = require("express");
const router = express.Router();
const { authenticateToken } = require("../middleware/authmiddleware");
const {
  checkIn,
  checkOut,
  getMyAttendance,
  getAllAttendance,
  upsertAttendanceManual,
} = require("../controllers/attendanceController");

router.use(authenticateToken);

router.get("/me", getMyAttendance);
router.post("/check-in", checkIn);
router.post("/check-out", checkOut);
router.get("/", getAllAttendance);
router.put("/manual", upsertAttendanceManual);

module.exports = router;
