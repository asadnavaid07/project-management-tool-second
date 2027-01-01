const express = require("express");
const router = express.Router();
const {
  requireCalendarAuth,
  calendarLogin,
  changeCalendarPassword,
  getMeetings,
  createMeeting,
  updateMeeting,
  deleteMeeting,
} = require("../controllers/meetingController");

// Public dedicated login for /calender
router.post("/auth/login", calendarLogin);

// Protected strictly by dedicated calendar JWT (separate from main portal login)
router.use(requireCalendarAuth);

router.post("/auth/change-password", changeCalendarPassword);
router.get("/", getMeetings);
router.post("/", createMeeting);
router.put("/:id", updateMeeting);
router.delete("/:id", deleteMeeting);

module.exports = router;
