const crypto = require("crypto");
const pool = require("../config/db");
const { createNotification } = require("./notificationController");

const ALLOWED_TYPES = ["Suggestion", "Remark", "Issue", "Appreciation"];
const ALLOWED_CATEGORIES = [
  "General",
  "Workplace",
  "Process",
  "Portal / IT",
  "Management",
  "Other",
];
const ALLOWED_STATUSES = ["Open", "Under Review", "Implemented", "Acknowledged"];

let tableReady = false;

const ensureSuggestionsTable = async () => {
  if (tableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS remarks_suggestions (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL DEFAULT 'Suggestion',
      category TEXT NOT NULL DEFAULT 'General',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'Open',
      admin_response TEXT DEFAULT '',
      responded_by TEXT,
      responded_by_name TEXT,
      responded_at TIMESTAMP WITH TIME ZONE,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT DEFAULT '',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_remarks_suggestions_created_at
      ON remarks_suggestions(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_remarks_suggestions_status
      ON remarks_suggestions(status);
  `);
  tableReady = true;
};

const isAdminOrChairman = (user) => {
  const role = String(user?.role || "").toLowerCase();
  return role.includes("admin") || role.includes("chairman");
};

/* =========================================================
   GET /api/suggestions
   Any authenticated user can view remarks & suggestions
========================================================= */
const getSuggestions = async (req, res) => {
  try {
    await ensureSuggestionsTable();

    const { type, status, search } = req.query;
    const conditions = [];
    const params = [];

    if (type && type !== "All" && ALLOWED_TYPES.includes(type)) {
      params.push(type);
      conditions.push(`type = $${params.length}`);
    }
    if (status && status !== "All" && ALLOWED_STATUSES.includes(status)) {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim().toLowerCase()}%`);
      conditions.push(
        `(LOWER(title) LIKE $${params.length} OR LOWER(message) LIKE $${params.length} OR LOWER(category) LIKE $${params.length} OR (is_anonymous = FALSE AND LOWER(author_name) LIKE $${params.length}))`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [listRes, summaryRes] = await Promise.all([
      pool.query(
        `SELECT * FROM remarks_suggestions ${whereClause} ORDER BY created_at DESC LIMIT 200`,
        params
      ),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE type = 'Suggestion')::int AS suggestions,
          COUNT(*) FILTER (WHERE type = 'Remark')::int AS remarks,
          COUNT(*) FILTER (WHERE status IN ('Implemented', 'Acknowledged'))::int AS resolved
        FROM remarks_suggestions
      `),
    ]);

    const currentUserId = String(req.user?.id || "");
    const items = listRes.rows.map((row) => {
      const isAuthor = String(row.author_id) === currentUserId;
      return {
        id: row.id,
        type: row.type,
        category: row.category,
        title: row.title,
        message: row.message,
        is_anonymous: Boolean(row.is_anonymous),
        status: row.status,
        admin_response: row.admin_response || "",
        responded_by_name: row.responded_by_name || null,
        responded_at: row.responded_at || null,
        author_id: row.is_anonymous && !isAuthor ? null : row.author_id,
        author_name: row.is_anonymous
          ? isAuthor
            ? `${row.author_name} (Posted Anonymously)`
            : "Anonymous"
          : row.author_name,
        author_role: row.is_anonymous && !isAuthor ? "" : row.author_role || "",
        is_mine: isAuthor,
        created_at: row.created_at,
        updated_at: row.updated_at,
      };
    });

    return res.status(200).json({
      success: true,
      summary: summaryRes.rows[0] || {
        total: 0,
        suggestions: 0,
        remarks: 0,
        resolved: 0,
      },
      suggestions: items,
    });
  } catch (error) {
    console.error("getSuggestions error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load remarks and suggestions.",
    });
  }
};

/* =========================================================
   POST /api/suggestions
   Any authenticated user can post a remark or suggestion
========================================================= */
const createSuggestion = async (req, res) => {
  try {
    await ensureSuggestionsTable();

    const { type, category, title, message, is_anonymous } = req.body;
    const cleanTitle = String(title || "").trim();
    const cleanMessage = String(message || "").trim();
    const cleanType = ALLOWED_TYPES.includes(type) ? type : "Suggestion";
    const cleanCategory = ALLOWED_CATEGORIES.includes(category) ? category : "General";
    const anonymous = Boolean(is_anonymous);

    if (!cleanTitle || cleanTitle.length < 3) {
      return res.status(400).json({
        success: false,
        message: "Please enter a brief title (at least 3 characters).",
      });
    }
    if (!cleanMessage || cleanMessage.length < 5) {
      return res.status(400).json({
        success: false,
        message: "Please write your remark or suggestion details.",
      });
    }

    const id = crypto.randomUUID();
    const authorId = String(req.user?.id || "");
    const authorName = req.user?.name || req.user?.email || "Team Member";
    const authorRole = req.user?.role || "";

    await pool.query(
      `INSERT INTO remarks_suggestions (
        id, type, category, title, message, is_anonymous, status,
        author_id, author_name, author_role, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, 'Open', $7, $8, $9, NOW(), NOW())`,
      [
        id,
        cleanType,
        cleanCategory,
        cleanTitle,
        cleanMessage,
        anonymous,
        authorId,
        authorName,
        authorRole,
      ]
    );

    // Notify Admins / Chairman (best-effort)
    try {
      const adminsRes = await pool.query(
        `SELECT id FROM users WHERE LOWER(role) LIKE '%admin%' OR LOWER(role) LIKE '%chairman%'`
      );
      const displayAuthor = anonymous ? "Anonymous" : authorName;
      for (const admin of adminsRes.rows) {
        if (String(admin.id) === authorId) continue;
        await createNotification({
          userId: admin.id,
          type: "suggestion_created",
          title: `New ${cleanType}: ${cleanTitle}`,
          message: `${displayAuthor} posted a ${cleanType.toLowerCase()} in ${cleanCategory}.`,
          link: "/suggestions",
        });
      }
    } catch (notifErr) {
      console.warn("Suggestion notification warning:", notifErr.message);
    }

    return res.status(201).json({
      success: true,
      message: `${cleanType} posted successfully.`,
      id,
    });
  } catch (error) {
    console.error("createSuggestion error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to submit remark or suggestion.",
    });
  }
};

/* =========================================================
   PATCH /api/suggestions/:id/status
   Admin / Chairman can update status and post an official response
========================================================= */
const updateSuggestionStatus = async (req, res) => {
  try {
    await ensureSuggestionsTable();

    if (!isAdminOrChairman(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Only Admin or Chairman can respond or update status.",
      });
    }

    const { id } = req.params;
    const { status, admin_response } = req.body;
    const cleanStatus = ALLOWED_STATUSES.includes(status) ? status : "Under Review";
    const cleanResponse = String(admin_response || "").trim();

    const existing = await pool.query(
      `SELECT id, title, author_id, type FROM remarks_suggestions WHERE id = $1`,
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Entry not found.",
      });
    }

    const responderId = String(req.user?.id || "");
    const responderName = req.user?.name || "Management";

    await pool.query(
      `UPDATE remarks_suggestions
       SET status = $1,
           admin_response = $2,
           responded_by = $3,
           responded_by_name = $4,
           responded_at = NOW(),
           updated_at = NOW()
       WHERE id = $5`,
      [cleanStatus, cleanResponse, responderId, responderName, id]
    );

    // Notify author (best-effort)
    try {
      const entry = existing.rows[0];
      if (entry.author_id && String(entry.author_id) !== responderId) {
        await createNotification({
          userId: entry.author_id,
          type: "suggestion_updated",
          title: `${entry.type} Marked ${cleanStatus}`,
          message: cleanResponse
            ? `${responderName} replied to "${entry.title}": ${cleanResponse.slice(0, 120)}`
            : `${responderName} updated "${entry.title}" to ${cleanStatus}.`,
          link: "/suggestions",
        });
      }
    } catch (notifErr) {
      console.warn("Suggestion response notification warning:", notifErr.message);
    }

    return res.status(200).json({
      success: true,
      message: "Status & response updated.",
    });
  } catch (error) {
    console.error("updateSuggestionStatus error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update suggestion.",
    });
  }
};

/* =========================================================
   DELETE /api/suggestions/:id
   Author can delete their own post; Admin / Chairman can delete any
========================================================= */
const deleteSuggestion = async (req, res) => {
  try {
    await ensureSuggestionsTable();
    const { id } = req.params;

    const existing = await pool.query(
      `SELECT id, author_id FROM remarks_suggestions WHERE id = $1`,
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Entry not found." });
    }

    const isAuthor = String(existing.rows[0].author_id) === String(req.user?.id || "");
    if (!isAuthor && !isAdminOrChairman(req.user)) {
      return res.status(403).json({
        success: false,
        message: "You can only delete your own remarks or suggestions.",
      });
    }

    await pool.query(`DELETE FROM remarks_suggestions WHERE id = $1`, [id]);

    return res.status(200).json({
      success: true,
      message: "Entry deleted successfully.",
    });
  } catch (error) {
    console.error("deleteSuggestion error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete entry.",
    });
  }
};

module.exports = {
  getSuggestions,
  createSuggestion,
  updateSuggestionStatus,
  deleteSuggestion,
};
