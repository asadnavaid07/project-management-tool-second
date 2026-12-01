const pool = require("../config/db");

const COMPANY_TIMEZONE = process.env.COMPANY_TIMEZONE || "Asia/Karachi";
const LATE_CUTOFF_HOUR = 9;
const LATE_CUTOFF_MINUTE = 30; // 09:30 AM PKT

let attendanceTableReady = false;

const ensureAttendanceTable = async () => {
  if (attendanceTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS attendance (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      date DATE NOT NULL,
      check_in_time TIMESTAMP WITH TIME ZONE,
      check_out_time TIMESTAMP WITH TIME ZONE,
      status TEXT NOT NULL DEFAULT 'Present',
      late_minutes INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      marked_by TEXT DEFAULT 'auto',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      UNIQUE (user_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date DESC);
    CREATE INDEX IF NOT EXISTS idx_attendance_user_id ON attendance(user_id);
  `);
  attendanceTableReady = true;
};

/**
 * Returns { dateStr: 'YYYY-MM-DD', hour, minute, monthStr: 'YYYY-MM' } in company timezone
 */
const getCompanyLocalTime = (dateObj = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: COMPANY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(dateObj);

  const get = (type) => parts.find((p) => p.type === type)?.value || "00";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const hour = parseInt(get("hour"), 10) % 24;
  const minute = parseInt(get("minute"), 10);

  return {
    dateStr: `${year}-${month}-${day}`,
    monthStr: `${year}-${month}`,
    hour,
    minute,
  };
};

const isManagerOrAdmin = (role = "") => {
  const r = String(role).toLowerCase();
  return (
    r.includes("admin") ||
    r.includes("manager") ||
    r.includes("executive") ||
    r.includes("lead")
  );
};

/**
 * Idempotent first-login-of-day check-in.
 * Does NOT overwrite check_in_time if already marked today.
 */
const recordDailyCheckIn = async (userId) => {
  if (!userId) return null;
  try {
    await ensureAttendanceTable();
    const { dateStr, hour, minute } = getCompanyLocalTime();

    const existing = await pool.query(
      `SELECT * FROM attendance WHERE user_id = $1 AND date = $2::date LIMIT 1`,
      [String(userId), dateStr]
    );

    if (existing.rows.length > 0) {
      return { record: existing.rows[0], alreadyMarked: true };
    }

    const totalMinutes = hour * 60 + minute;
    const cutoffMinutes = LATE_CUTOFF_HOUR * 60 + LATE_CUTOFF_MINUTE;
    const isLate = totalMinutes > cutoffMinutes;
    const lateMinutes = isLate ? totalMinutes - cutoffMinutes : 0;
    const status = isLate ? "Late" : "Present";
    const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const inserted = await pool.query(
      `
      INSERT INTO attendance (id, user_id, date, check_in_time, status, late_minutes, notes, marked_by)
      VALUES ($1, $2, $3::date, NOW(), $4, $5, '', 'auto')
      ON CONFLICT (user_id, date) DO NOTHING
      RETURNING *
      `,
      [id, String(userId), dateStr, status, lateMinutes]
    );

    if (inserted.rows.length > 0) {
      return { record: inserted.rows[0], alreadyMarked: false };
    }

    // Handle race condition if two requests arrived simultaneously
    const retry = await pool.query(
      `SELECT * FROM attendance WHERE user_id = $1 AND date = $2::date LIMIT 1`,
      [String(userId), dateStr]
    );
    return { record: retry.rows[0] || null, alreadyMarked: true };
  } catch (err) {
    console.error("recordDailyCheckIn error:", err.message);
    return null;
  }
};

/* =========================================================
   POST /api/attendance/check-in
========================================================= */
const checkIn = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }
    const result = await recordDailyCheckIn(userId);
    return res.status(200).json({
      success: true,
      attendance: result?.record || null,
      alreadyMarked: Boolean(result?.alreadyMarked),
    });
  } catch (error) {
    console.error("checkIn error:", error);
    return res.status(500).json({ success: false, message: "Failed to record check-in." });
  }
};

/* =========================================================
   POST /api/attendance/check-out
========================================================= */
const checkOut = async (req, res) => {
  try {
    await ensureAttendanceTable();
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }
    const { dateStr } = getCompanyLocalTime();

    // Ensure checked in first
    await recordDailyCheckIn(userId);

    const updated = await pool.query(
      `
      UPDATE attendance
      SET check_out_time = NOW(), updated_at = NOW()
      WHERE user_id = $1 AND date = $2::date
      RETURNING *
      `,
      [String(userId), dateStr]
    );

    return res.status(200).json({
      success: true,
      attendance: updated.rows[0] || null,
      message: "Check-out time recorded.",
    });
  } catch (error) {
    console.error("checkOut error:", error);
    return res.status(500).json({ success: false, message: "Failed to record check-out." });
  }
};

/* =========================================================
   GET /api/attendance/me
   Auto-checks in logged-in user on a new date + returns history
========================================================= */
const getMyAttendance = async (req, res) => {
  try {
    await ensureAttendanceTable();
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    // Auto-mark attendance if user has an active session on a new date
    const todayCheck = await recordDailyCheckIn(userId);
    const { dateStr, monthStr } = getCompanyLocalTime();
    const targetMonth = req.query.month || monthStr; // YYYY-MM

    const historyRes = await pool.query(
      `
      SELECT
        id,
        user_id,
        TO_CHAR(date, 'YYYY-MM-DD') AS date,
        check_in_time,
        check_out_time,
        status,
        late_minutes,
        notes,
        marked_by
      FROM attendance
      WHERE user_id = $1
        AND TO_CHAR(date, 'YYYY-MM') = $2
      ORDER BY date DESC
      `,
      [String(userId), targetMonth]
    );

    const records = historyRes.rows.map((r) => {
      let hoursWorked = null;
      if (r.check_in_time && r.check_out_time) {
        const diffHrs = (new Date(r.check_out_time).getTime() - new Date(r.check_in_time).getTime()) / 3600000;
        hoursWorked = Math.max(0, Math.round(diffHrs * 100) / 100);
      }
      return { ...r, hours_worked: hoursWorked };
    });

    const summary = {
      month: targetMonth,
      present: records.filter((r) => r.status === "Present").length,
      late: records.filter((r) => r.status === "Late").length,
      half_day: records.filter((r) => r.status === "Half Day").length,
      on_leave: records.filter((r) => r.status === "On Leave").length,
      total_marked: records.filter((r) => r.status !== "Absent").length,
    };

    return res.status(200).json({
      success: true,
      todayDate: dateStr,
      timezone: COMPANY_TIMEZONE,
      cutoffTime: `${String(LATE_CUTOFF_HOUR).padStart(2, "0")}:${String(LATE_CUTOFF_MINUTE).padStart(2, "0")}`,
      today: todayCheck?.record || null,
      records,
      summary,
    });
  } catch (error) {
    console.error("getMyAttendance error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch attendance." });
  }
};

/* =========================================================
   GET /api/attendance
   Admin / Manager Console: daily roster (including Absents) + monthly summary
========================================================= */
const getAllAttendance = async (req, res) => {
  try {
    await ensureAttendanceTable();
    if (!isManagerOrAdmin(req.user?.role)) {
      return res.status(403).json({
        success: false,
        message: "Only administrators and managers can view organization attendance.",
      });
    }

    const { dateStr: todayDate, monthStr: currentMonth } = getCompanyLocalTime();
    const selectedDate = req.query.date || todayDate;
    const selectedMonth = req.query.month || selectedDate.slice(0, 7) || currentMonth;
    const filterUserId = req.query.userId || "";
    const filterStatus = req.query.status || "";

    // 1. Daily roster: all active users LEFT JOIN attendance for selectedDate
    const dailyRes = await pool.query(
      `
      SELECT
        u.id AS user_id,
        u.full_name,
        u.email,
        u.role,
        u.job_title,
        u.is_active,
        a.id AS attendance_id,
        COALESCE(TO_CHAR(a.date, 'YYYY-MM-DD'), $1) AS date,
        a.check_in_time,
        a.check_out_time,
        COALESCE(a.status, 'Absent') AS status,
        COALESCE(a.late_minutes, 0) AS late_minutes,
        COALESCE(a.notes, '') AS notes,
        COALESCE(a.marked_by, 'system') AS marked_by
      FROM users u
      LEFT JOIN attendance a
        ON a.user_id = u.id AND a.date = $1::date
      WHERE u.is_active = true
      ORDER BY
        CASE COALESCE(a.status, 'Absent')
          WHEN 'Present' THEN 1
          WHEN 'Late' THEN 2
          WHEN 'Half Day' THEN 3
          WHEN 'On Leave' THEN 4
          ELSE 5
        END,
        a.check_in_time ASC NULLS LAST,
        u.full_name ASC
      `,
      [selectedDate]
    );

    let dailyRecords = dailyRes.rows.map((r) => {
      let hoursWorked = null;
      if (r.check_in_time && r.check_out_time) {
        const diffHrs = (new Date(r.check_out_time).getTime() - new Date(r.check_in_time).getTime()) / 3600000;
        hoursWorked = Math.max(0, Math.round(diffHrs * 100) / 100);
      }
      return { ...r, hours_worked: hoursWorked };
    });

    const totalMembers = dailyRecords.length;
    const presentCount = dailyRecords.filter((r) => r.status === "Present").length;
    const lateCount = dailyRecords.filter((r) => r.status === "Late").length;
    const halfDayCount = dailyRecords.filter((r) => r.status === "Half Day").length;
    const onLeaveCount = dailyRecords.filter((r) => r.status === "On Leave").length;
    const absentCount = dailyRecords.filter((r) => r.status === "Absent").length;
    const attendedCount = presentCount + lateCount + halfDayCount;
    const attendanceRate = totalMembers > 0 ? Math.round((attendedCount / totalMembers) * 100) : 0;

    if (filterUserId) {
      dailyRecords = dailyRecords.filter((r) => String(r.user_id) === String(filterUserId));
    }
    if (filterStatus && filterStatus !== "All") {
      dailyRecords = dailyRecords.filter((r) => r.status === filterStatus);
    }

    // 2. Monthly summary per member for selectedMonth
    const monthlyRes = await pool.query(
      `
      SELECT
        u.id AS user_id,
        u.full_name,
        u.email,
        u.role,
        u.job_title,
        COUNT(a.id) FILTER (WHERE a.status = 'Present')::int AS present_days,
        COUNT(a.id) FILTER (WHERE a.status = 'Late')::int AS late_days,
        COUNT(a.id) FILTER (WHERE a.status = 'Half Day')::int AS half_days,
        COUNT(a.id) FILTER (WHERE a.status = 'On Leave')::int AS leave_days,
        COUNT(a.id) FILTER (WHERE a.status IN ('Present', 'Late', 'Half Day'))::int AS total_attended,
        COALESCE(SUM(a.late_minutes), 0)::int AS total_late_minutes,
        MAX(a.check_in_time) AS last_check_in
      FROM users u
      LEFT JOIN attendance a
        ON a.user_id = u.id AND TO_CHAR(a.date, 'YYYY-MM') = $1
      WHERE u.is_active = true
      GROUP BY u.id, u.full_name, u.email, u.role, u.job_title
      ORDER BY total_attended DESC, u.full_name ASC
      `,
      [selectedMonth]
    );

    // 3. Full month log (for CSV export or history inspection)
    const monthLogRes = await pool.query(
      `
      SELECT
        a.id,
        a.user_id,
        u.full_name,
        u.email,
        u.role,
        TO_CHAR(a.date, 'YYYY-MM-DD') AS date,
        a.check_in_time,
        a.check_out_time,
        a.status,
        a.late_minutes,
        a.notes,
        a.marked_by
      FROM attendance a
      JOIN users u ON u.id = a.user_id
      WHERE TO_CHAR(a.date, 'YYYY-MM') = $1
      ORDER BY a.date DESC, a.check_in_time ASC
      `,
      [selectedMonth]
    );

    return res.status(200).json({
      success: true,
      date: selectedDate,
      month: selectedMonth,
      todayDate,
      timezone: COMPANY_TIMEZONE,
      cutoffTime: `${String(LATE_CUTOFF_HOUR).padStart(2, "0")}:${String(LATE_CUTOFF_MINUTE).padStart(2, "0")}`,
      summary: {
        totalMembers,
        presentCount,
        lateCount,
        halfDayCount,
        onLeaveCount,
        absentCount,
        attendedCount,
        attendanceRate,
      },
      dailyRecords,
      monthlySummary: monthlyRes.rows,
      monthLogs: monthLogRes.rows,
    });
  } catch (error) {
    console.error("getAllAttendance error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch organization attendance." });
  }
};

/* =========================================================
   PUT /api/attendance/manual
   Admin / Manager manual status override
========================================================= */
const upsertAttendanceManual = async (req, res) => {
  try {
    await ensureAttendanceTable();
    if (!isManagerOrAdmin(req.user?.role)) {
      return res.status(403).json({
        success: false,
        message: "Only administrators and managers can modify attendance.",
      });
    }

    const { userId, date, status, notes } = req.body;
    const allowedStatuses = ["Present", "Late", "Half Day", "On Leave", "Absent"];

    if (!userId || !date || !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Valid userId, date (YYYY-MM-DD), and status are required.",
      });
    }

    const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const result = await pool.query(
      `
      INSERT INTO attendance (id, user_id, date, check_in_time, status, late_minutes, notes, marked_by, updated_at)
      VALUES (
        $1,
        $2,
        $3::date,
        CASE WHEN $4 IN ('Present', 'Late', 'Half Day') THEN NOW() ELSE NULL END,
        $4,
        0,
        $5,
        $6,
        NOW()
      )
      ON CONFLICT (user_id, date) DO UPDATE SET
        status = EXCLUDED.status,
        notes = EXCLUDED.notes,
        marked_by = EXCLUDED.marked_by,
        check_in_time = COALESCE(attendance.check_in_time, EXCLUDED.check_in_time),
        updated_at = NOW()
      RETURNING *
      `,
      [id, String(userId), date, status, String(notes || "").trim(), req.user?.full_name || req.user?.id || "admin"]
    );

    return res.status(200).json({
      success: true,
      message: "Attendance updated successfully.",
      attendance: result.rows[0],
    });
  } catch (error) {
    console.error("upsertAttendanceManual error:", error);
    return res.status(500).json({ success: false, message: "Failed to update attendance." });
  }
};

module.exports = {
  ensureAttendanceTable,
  recordDailyCheckIn,
  checkIn,
  checkOut,
  getMyAttendance,
  getAllAttendance,
  upsertAttendanceManual,
};
