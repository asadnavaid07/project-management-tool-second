const crypto = require("crypto");
const pool = require("../config/db");

const ALLOWED_STATUSES = ["Scheduled", "Completed", "Cancelled"];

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
  `);
  tableReady = true;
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
    const createdBy = String(req.user?.id || "");
    const createdByName = req.user?.full_name || req.user?.name || req.user?.email || "User";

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
  getMeetings,
  createMeeting,
  updateMeeting,
  deleteMeeting,
};
