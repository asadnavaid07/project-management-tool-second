const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../config/db");

const ALLOWED_STATUSES = ["Scheduled", "Completed", "Cancelled"];
const JWT_SECRET = process.env.JWT_SECRET || "arg-secret-key-2025";
const CALENDAR_ACCOUNT_ID = "default-calendar-account";
const DEFAULT_CALENDAR_USERNAME =
  process.env.CALENDAR_USERNAME || "meetings@alrahimgroup.com";
const DEFAULT_CALENDAR_PASSWORD =
  process.env.CALENDAR_PASSWORD || "ARG@Meetings2027";

let tableReady = false;

const ensureMeetingsTable = async () => {
  if (tableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS scheduled_meetings (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      meeting_date DATE NOT NULL,
      meeting_time TEXT NOT NULL DEFAULT '10:00',
      location_or_link TEXT DEFAULT '',
      attendees TEXT DEFAULT '',
      agenda TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Scheduled',
      notes_doc_link TEXT DEFAULT '',
      created_by TEXT,
      created_by_name TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_scheduled_meetings_date
      ON scheduled_meetings(meeting_date ASC, meeting_time ASC);

    CREATE TABLE IF NOT EXISTS calendar_auth (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `);

  // Seed separate calendar login credentials if not already created
  const authCheck = await pool.query(
    `SELECT id FROM calendar_auth WHERE id = $1`,
    [CALENDAR_ACCOUNT_ID]
  );
  if (authCheck.rows.length === 0) {
    const hash = await bcrypt.hash(DEFAULT_CALENDAR_PASSWORD, 10);
    await pool.query(
      `INSERT INTO calendar_auth (id, username, password_hash, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [CALENDAR_ACCOUNT_ID, DEFAULT_CALENDAR_USERNAME.toLowerCase(), hash]
    );
  }

  tableReady = true;
};

/* =========================================================
   Middleware: Dedicated Calendar Auth Check
   Accepts ONLY tokens issued by /api/meetings/auth/login
========================================================= */
const requireCalendarAuth = (req, res, next) => {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Calendar sign-in required.",
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || decoded.type !== "calendar_access") {
      return res.status(401).json({
        success: false,
        message: "Please sign in with your dedicated Meeting Calendar credentials.",
      });
    }
    req.calendarUser = decoded;
    return next();
  } catch {
    return res.status(401).json({
      success: false,
      message: "Calendar session expired. Please sign in again.",
    });
  }
};

/* =========================================================
   POST /api/meetings/auth/login
   Dedicated login for /calender
========================================================= */
const calendarLogin = async (req, res) => {
  try {
    await ensureMeetingsTable();
    const rawUser = String(req.body?.username || req.body?.email || "").trim().toLowerCase();
    const rawPass = String(req.body?.password || "");

    if (!rawUser || !rawPass) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required.",
      });
    }

    const result = await pool.query(
      `SELECT id, username, password_hash FROM calendar_auth WHERE id = $1`,
      [CALENDAR_ACCOUNT_ID]
    );
    if (result.rows.length === 0) {
      return res.status(500).json({
        success: false,
        message: "Calendar account not initialized.",
      });
    }

    const account = result.rows[0];
    const userMatch = rawUser === String(account.username || "").toLowerCase();
    const passMatch = await bcrypt.compare(rawPass, account.password_hash);

    if (!userMatch || !passMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid Meeting Calendar username or password.",
      });
    }

    const token = jwt.sign(
      {
        type: "calendar_access",
        accountId: account.id,
        username: account.username,
      },
      JWT_SECRET,
      { expiresIn: "30d" }
    );

    return res.status(200).json({
      success: true,
      token,
      account: {
        username: account.username,
      },
    });
  } catch (error) {
    console.error("calendarLogin error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to sign in to Meeting Calendar.",
    });
  }
};

/* =========================================================
   POST /api/meetings/auth/change-password
   Update the dedicated calendar password (requires calendar session)
========================================================= */
const changeCalendarPassword = async (req, res) => {
  try {
    await ensureMeetingsTable();
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current and new password are required.",
      });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters.",
      });
    }

    const result = await pool.query(
      `SELECT id, password_hash FROM calendar_auth WHERE id = $1`,
      [CALENDAR_ACCOUNT_ID]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Account not found." });
    }

    const match = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
    if (!match) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await pool.query(
      `UPDATE calendar_auth SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
      [newHash, CALENDAR_ACCOUNT_ID]
    );

    return res.status(200).json({
      success: true,
      message: "Meeting Calendar password updated successfully.",
    });
  } catch (error) {
    console.error("changeCalendarPassword error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update password.",
    });
  }
};

const normalizeUrl = (raw) => {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
};

/* =========================================================
   GET /api/meetings
   List scheduled meetings (formatted meeting_date as YYYY-MM-DD)
========================================================= */
const getMeetings = async (req, res) => {
  try {
    await ensureMeetingsTable();

    const { month } = req.query;
    let query = `
      SELECT
        id,
        title,
        TO_CHAR(meeting_date, 'YYYY-MM-DD') AS meeting_date,
        meeting_time,
        location_or_link,
        attendees,
        agenda,
        status,
        notes_doc_link,
        created_by,
        created_by_name,
        created_at,
        updated_at
      FROM scheduled_meetings
    `;
    const params = [];

    if (month && /^\d{4}-\d{2}$/.test(String(month))) {
      params.push(`${month}-01`);
      query += ` WHERE meeting_date >= $1::date AND meeting_date < ($1::date + INTERVAL '1 month')`;
    }

    query += ` ORDER BY meeting_date ASC, meeting_time ASC, created_at ASC`;

    const result = await pool.query(query, params);
    return res.status(200).json({
      success: true,
      meetings: result.rows,
    });
  } catch (error) {
    console.error("getMeetings error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load meetings.",
    });
  }
};

/* =========================================================
   POST /api/meetings
   Create a new scheduled meeting
========================================================= */
const createMeeting = async (req, res) => {
  try {
    await ensureMeetingsTable();

    const {
      title,
      meeting_date,
      meeting_time,
      location_or_link,
      attendees,
      agenda,
      status,
      notes_doc_link,
    } = req.body;

    const cleanTitle = String(title || "").trim();
    const cleanDate = String(meeting_date || "").trim();
    const cleanTime = String(meeting_time || "10:00").trim();
    const cleanStatus = ALLOWED_STATUSES.includes(status) ? status : "Scheduled";

    if (!cleanTitle) {
      return res.status(400).json({
        success: false,
        message: "Meeting title is required.",
      });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      return res.status(400).json({
        success: false,
        message: "Valid meeting date (YYYY-MM-DD) is required.",
      });
    }

    const id = `mtg-${crypto.randomUUID()}`;
    const createdBy = String(req.calendarUser?.accountId || CALENDAR_ACCOUNT_ID);
    const createdByName = req.calendarUser?.username || "Calendar User";

    const insertRes = await pool.query(
      `
      INSERT INTO scheduled_meetings (
        id, title, meeting_date, meeting_time, location_or_link,
        attendees, agenda, status, notes_doc_link, created_by, created_by_name,
        created_at, updated_at
      )
      VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
      RETURNING
        id, title, TO_CHAR(meeting_date, 'YYYY-MM-DD') AS meeting_date,
        meeting_time, location_or_link, attendees, agenda, status,
        notes_doc_link, created_by, created_by_name, created_at, updated_at
      `,
      [
        id,
        cleanTitle,
        cleanDate,
        cleanTime,
        String(location_or_link || "").trim(),
        String(attendees || "").trim(),
        String(agenda || "").trim(),
        cleanStatus,
        normalizeUrl(notes_doc_link),
        createdBy,
        createdByName,
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Meeting scheduled.",
      meeting: insertRes.rows[0],
    });
  } catch (error) {
    console.error("createMeeting error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to schedule meeting.",
    });
  }
};

/* =========================================================
   PUT /api/meetings/:id
   Update meeting details, status, or meeting notes doc link
========================================================= */
const updateMeeting = async (req, res) => {
  try {
    await ensureMeetingsTable();

    const { id } = req.params;
    const existingRes = await pool.query(
      `SELECT * FROM scheduled_meetings WHERE id = $1`,
      [id]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Meeting not found.",
      });
    }
    const existing = existingRes.rows[0];

    const {
      title,
      meeting_date,
      meeting_time,
      location_or_link,
      attendees,
      agenda,
      status,
      notes_doc_link,
    } = req.body;

    const cleanTitle = title !== undefined ? String(title).trim() : existing.title;
    if (!cleanTitle) {
      return res.status(400).json({
        success: false,
        message: "Meeting title cannot be empty.",
      });
    }

    const cleanDate =
      meeting_date !== undefined ? String(meeting_date).trim() : null;
    if (cleanDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      return res.status(400).json({
        success: false,
        message: "Valid meeting date (YYYY-MM-DD) is required.",
      });
    }

    const cleanTime =
      meeting_time !== undefined ? String(meeting_time).trim() : existing.meeting_time;
    const cleanLocation =
      location_or_link !== undefined
        ? String(location_or_link).trim()
        : existing.location_or_link;
    const cleanAttendees =
      attendees !== undefined ? String(attendees).trim() : existing.attendees;
    const cleanAgenda =
      agenda !== undefined ? String(agenda).trim() : existing.agenda;
    const cleanStatus =
      status !== undefined && ALLOWED_STATUSES.includes(status)
        ? status
        : existing.status;
    const cleanNotesLink =
      notes_doc_link !== undefined
        ? normalizeUrl(notes_doc_link)
        : existing.notes_doc_link;

    const updateRes = await pool.query(
      `
      UPDATE scheduled_meetings
      SET title = $1,
          meeting_date = COALESCE($2::date, meeting_date),
          meeting_time = $3,
          location_or_link = $4,
          attendees = $5,
          agenda = $6,
          status = $7,
          notes_doc_link = $8,
          updated_at = NOW()
      WHERE id = $9
      RETURNING
        id, title, TO_CHAR(meeting_date, 'YYYY-MM-DD') AS meeting_date,
        meeting_time, location_or_link, attendees, agenda, status,
        notes_doc_link, created_by, created_by_name, created_at, updated_at
      `,
      [
        cleanTitle,
        cleanDate,
        cleanTime,
        cleanLocation,
        cleanAttendees,
        cleanAgenda,
        cleanStatus,
        cleanNotesLink,
        id,
      ]
    );

    return res.status(200).json({
      success: true,
      message: "Meeting updated.",
      meeting: updateRes.rows[0],
    });
  } catch (error) {
    console.error("updateMeeting error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update meeting.",
    });
  }
};

/* =========================================================
   DELETE /api/meetings/:id
   Delete a scheduled meeting
========================================================= */
const deleteMeeting = async (req, res) => {
  try {
    await ensureMeetingsTable();
    const { id } = req.params;
    const delRes = await pool.query(
      `DELETE FROM scheduled_meetings WHERE id = $1 RETURNING id`,
      [id]
    );
    if (delRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Meeting not found.",
      });
    }
    return res.status(200).json({
      success: true,
      message: "Meeting deleted.",
    });
  } catch (error) {
    console.error("deleteMeeting error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete meeting.",
    });
  }
};

module.exports = {
  requireCalendarAuth,
  calendarLogin,
  changeCalendarPassword,
  getMeetings,
  createMeeting,
  updateMeeting,
  deleteMeeting,
};
