const pool = require("../config/db");
const { createNotification } = require("./notificationController");

let announcementTableReady = false;

const ensureAnnouncementTable = async () => {
  if (announcementTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'Normal',
      category TEXT NOT NULL DEFAULT 'General',
      is_pinned BOOLEAN NOT NULL DEFAULT false,
      is_active BOOLEAN NOT NULL DEFAULT true,
      expires_at DATE,
      created_by TEXT,
      created_by_name TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_announcements_active ON announcements(is_active, is_pinned DESC, created_at DESC);
  `);
  announcementTableReady = true;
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

/* =========================================================
   GET /api/announcements
   Returns active non-expired announcements (or all if ?includeInactive=true for managers)
========================================================= */
const getAnnouncements = async (req, res) => {
  try {
    await ensureAnnouncementTable();
    const includeInactive =
      req.query.includeInactive === "true" && isManagerOrAdmin(req.user?.role);

    const query = includeInactive
      ? `
        SELECT
          id, title, message, priority, category, is_pinned, is_active,
          TO_CHAR(expires_at, 'YYYY-MM-DD') AS expires_at,
          created_by, created_by_name, created_at, updated_at
        FROM announcements
        ORDER BY is_pinned DESC, created_at DESC
      `
      : `
        SELECT
          id, title, message, priority, category, is_pinned, is_active,
          TO_CHAR(expires_at, 'YYYY-MM-DD') AS expires_at,
          created_by, created_by_name, created_at, updated_at
        FROM announcements
        WHERE is_active = true
          AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
        ORDER BY is_pinned DESC, created_at DESC
      `;

    const result = await pool.query(query);
    return res.status(200).json({
      success: true,
      announcements: result.rows,
    });
  } catch (error) {
    console.error("getAnnouncements error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch announcements.",
    });
  }
};

/* =========================================================
   POST /api/announcements
   Managers / Admins create a new announcement
========================================================= */
const createAnnouncement = async (req, res) => {
  try {
    await ensureAnnouncementTable();
    if (!isManagerOrAdmin(req.user?.role)) {
      return res.status(403).json({
        success: false,
        message: "Only administrators and managers can post announcements.",
      });
    }

    const { title, message, priority, category, is_pinned, expires_at } = req.body;
    if (!title || !String(title).trim() || !message || !String(message).trim()) {
      return res.status(400).json({
        success: false,
        message: "Announcement title and message are required.",
      });
    }

    const allowedPriorities = ["Normal", "Important", "Urgent"];
    const finalPriority = allowedPriorities.includes(priority) ? priority : "Normal";
    const finalCategory = String(category || "General").trim() || "General";
    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const result = await pool.query(
      `
      INSERT INTO announcements (
        id, title, message, priority, category, is_pinned, is_active, expires_at, created_by, created_by_name
      )
      VALUES ($1, $2, $3, $4, $5, $6, true, $7, $8, $9)
      RETURNING
        id, title, message, priority, category, is_pinned, is_active,
        TO_CHAR(expires_at, 'YYYY-MM-DD') AS expires_at,
        created_by, created_by_name, created_at, updated_at
      `,
      [
        id,
        String(title).trim(),
        String(message).trim(),
        finalPriority,
        finalCategory,
        Boolean(is_pinned),
        expires_at ? String(expires_at).split("T")[0] : null,
        req.user?.id || null,
        req.user?.full_name || "Management",
      ]
    );

    const announcement = result.rows[0];

    // Notify all active users about the new announcement (non-blocking)
    pool
      .query(`SELECT id FROM users WHERE is_active = true`)
      .then((usersRes) => {
        for (const u of usersRes.rows) {
          if (String(u.id) === String(req.user?.id)) continue;
          createNotification({
            userId: u.id,
            actorId: req.user?.id,
            actorName: req.user?.full_name || "Management",
            type: "announcement",
            title: `Announcement: ${announcement.title}`,
            message: announcement.message.slice(0, 140),
            link: "/announcements",
            entityId: announcement.id,
          }).catch(() => {});
        }
      })
      .catch(() => {});

    return res.status(201).json({
      success: true,
      message: "Announcement published successfully.",
      announcement,
    });
  } catch (error) {
    console.error("createAnnouncement error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create announcement.",
    });
  }
};

/* =========================================================
   PATCH /api/announcements/:id
   Managers / Admins update an announcement
========================================================= */
const updateAnnouncement = async (req, res) => {
  try {
    await ensureAnnouncementTable();
    if (!isManagerOrAdmin(req.user?.role)) {
      return res.status(403).json({
        success: false,
        message: "Only administrators and managers can edit announcements.",
      });
    }

    const { id } = req.params;
    const { title, message, priority, category, is_pinned, is_active, expires_at } = req.body;

    const existing = await pool.query(`SELECT id FROM announcements WHERE id = $1`, [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Announcement not found." });
    }

    const updates = [];
    const values = [];
    let idx = 1;

    if (title !== undefined) {
      updates.push(`title = $${idx++}`);
      values.push(String(title).trim());
    }
    if (message !== undefined) {
      updates.push(`message = $${idx++}`);
      values.push(String(message).trim());
    }
    if (priority !== undefined) {
      updates.push(`priority = $${idx++}`);
      values.push(priority);
    }
    if (category !== undefined) {
      updates.push(`category = $${idx++}`);
      values.push(String(category).trim() || "General");
    }
    if (is_pinned !== undefined) {
      updates.push(`is_pinned = $${idx++}`);
      values.push(Boolean(is_pinned));
    }
    if (is_active !== undefined) {
      updates.push(`is_active = $${idx++}`);
      values.push(Boolean(is_active));
    }
    if (expires_at !== undefined) {
      updates.push(`expires_at = $${idx++}`);
      values.push(expires_at ? String(expires_at).split("T")[0] : null);
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, message: "No fields to update." });
    }

    updates.push(`updated_at = NOW()`);
    values.push(id);

    const result = await pool.query(
      `
      UPDATE announcements
      SET ${updates.join(", ")}
      WHERE id = $${idx}
      RETURNING
        id, title, message, priority, category, is_pinned, is_active,
        TO_CHAR(expires_at, 'YYYY-MM-DD') AS expires_at,
        created_by, created_by_name, created_at, updated_at
      `,
      values
    );

    return res.status(200).json({
      success: true,
      message: "Announcement updated successfully.",
      announcement: result.rows[0],
    });
  } catch (error) {
    console.error("updateAnnouncement error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update announcement.",
    });
  }
};

/* =========================================================
   DELETE /api/announcements/:id
   Managers / Admins delete an announcement
========================================================= */
const deleteAnnouncement = async (req, res) => {
  try {
    await ensureAnnouncementTable();
    if (!isManagerOrAdmin(req.user?.role)) {
      return res.status(403).json({
        success: false,
        message: "Only administrators and managers can delete announcements.",
      });
    }

    const { id } = req.params;
    const result = await pool.query(`DELETE FROM announcements WHERE id = $1 RETURNING id`, [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Announcement not found." });
    }

    return res.status(200).json({
      success: true,
      message: "Announcement deleted successfully.",
    });
  } catch (error) {
    console.error("deleteAnnouncement error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete announcement.",
    });
  }
};

module.exports = {
  ensureAnnouncementTable,
  getAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
};
