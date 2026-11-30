// controllers/notificationController.js
const pool = require("../config/db");

const safeQuery = async (text, params) => {
  const client = await pool.connect();
  try {
    return await client.query(text, params);
  } finally {
    client.release();
  }
};

// Ensure notifications table exists
let tableEnsured = false;
const ensureNotificationsTable = async () => {
  if (tableEnsured) return;
  try {
    await safeQuery(`
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        actor_id TEXT,
        actor_name TEXT,
        type TEXT NOT NULL DEFAULT 'info',
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        link TEXT DEFAULT '/tasks',
        entity_id TEXT,
        is_read BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);
    tableEnsured = true;
  } catch (err) {
    console.warn("Could not ensure notifications table:", err.message);
  }
};

/**
 * Create a notification for a specific user
 */
const createNotification = async ({
  userId,
  actorId = null,
  actorName = null,
  type = "task_assigned",
  title,
  message,
  link = "/tasks",
  entityId = null,
}) => {
  try {
    if (!userId || !title || !message) return null;
    await ensureNotificationsTable();

    const notifId = `notif-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const res = await safeQuery(
      `
      INSERT INTO notifications (id, user_id, actor_id, actor_name, type, title, message, link, entity_id, is_read)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false)
      RETURNING *
      `,
      [notifId, userId, actorId, actorName, type, title, message, link, entityId]
    );
    return res.rows[0];
  } catch (err) {
    console.warn("createNotification error:", err.message);
    return null;
  }
};

/**
 * Notify all active managers / administrators (e.g., when a task is completed, file uploaded, or blocker reported)
 */
const notifyManagers = async ({
  actorId = null,
  actorName = null,
  type = "info",
  title,
  message,
  link = "/tasks",
  entityId = null,
  projectId = null,
}) => {
  try {
    await ensureNotificationsTable();

    const mgrRes = await safeQuery(
      `
      SELECT DISTINCT id FROM users
      WHERE is_active = TRUE
        AND (
          role IN ('System Administrator', 'Executive Manager', 'Task Manager', 'Project Manager')
          OR ($1::text IS NOT NULL AND id IN (SELECT COALESCE(project_manager_id, manager_id) FROM projects WHERE id = $1))
        )
      `,
      [projectId || null]
    );

    let recipients = mgrRes.rows.map(r => r.id).filter(Boolean);
    // Exclude actor if there are other managers to receive it
    if (actorId && recipients.length > 1) {
      recipients = recipients.filter(id => String(id) !== String(actorId));
    }

    for (const uid of recipients) {
      await createNotification({
        userId: uid,
        actorId,
        actorName,
        type,
        title,
        message,
        link,
        entityId,
      });
    }
  } catch (err) {
    console.warn("notifyManagers error:", err.message);
  }
};

/**
 * Automatically generate due-today / overdue task notifications once per day for the current user
 */
const checkAndGenerateDeadlineAlerts = async (userId) => {
  try {
    await ensureNotificationsTable();
    const todayStr = new Date().toISOString().split("T")[0];

    const dueTasksRes = await safeQuery(
      `
      SELECT id, name, title, due_date, due_time, status
      FROM tasks
      WHERE (assignee_id = $1 OR assigned_to = $1)
        AND due_date IS NOT NULL
        AND due_date <= CURRENT_DATE
        AND status NOT IN ('Completed', 'Done')
      LIMIT 10
      `,
      [userId]
    );

    for (const t of dueTasksRes.rows) {
      const taskDateStr = t.due_date instanceof Date ? t.due_date.toISOString().split("T")[0] : String(t.due_date).split("T")[0];
      const isOverdue = taskDateStr < todayStr;
      const dedupEntityId = `deadline-${t.id}-${todayStr}`;

      const existing = await safeQuery(
        `SELECT id FROM notifications WHERE user_id = $1 AND entity_id = $2 LIMIT 1`,
        [userId, dedupEntityId]
      );

      if (existing.rows.length === 0) {
        const taskName = t.name || t.title || "Task";
        await createNotification({
          userId,
          actorName: "Deadline Monitor",
          type: isOverdue ? "deadline_overdue" : "deadline_today",
          title: isOverdue ? `Overdue Task: ${taskName}` : `Task Due Today: ${taskName}`,
          message: isOverdue
            ? `"${taskName}" was due on ${taskDateStr} at ${t.due_time || "17:00"}. Please update its status.`
            : `"${taskName}" is due today (${taskDateStr}) at ${t.due_time || "17:00"}.`,
          link: "/tasks",
          entityId: dedupEntityId,
        });
      }
    }
  } catch (err) {
    console.warn("checkAndGenerateDeadlineAlerts error:", err.message);
  }
};

/* =========================================================
   GET /api/notifications
========================================================= */
const getMyNotifications = async (req, res) => {
  try {
    const userId = req.user.id;
    await ensureNotificationsTable();
    await checkAndGenerateDeadlineAlerts(userId);

    const result = await safeQuery(
      `
      SELECT *
      FROM notifications
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT 40
      `,
      [userId]
    );

    const unreadCount = result.rows.filter(n => !n.is_read).length;

    return res.status(200).json({
      success: true,
      notifications: result.rows,
      unreadCount,
    });
  } catch (err) {
    console.error("getMyNotifications error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch notifications.",
    });
  }
};

/* =========================================================
   PATCH /api/notifications/:id/read
========================================================= */
const markNotificationRead = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    await ensureNotificationsTable();

    await safeQuery(
      `UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );

    return res.status(200).json({
      success: true,
      message: "Notification marked as read.",
    });
  } catch (err) {
    console.error("markNotificationRead error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to mark notification as read.",
    });
  }
};

/* =========================================================
   PATCH /api/notifications/read-all
========================================================= */
const markAllNotificationsRead = async (req, res) => {
  try {
    const userId = req.user.id;
    await ensureNotificationsTable();

    await safeQuery(
      `UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE`,
      [userId]
    );

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read.",
    });
  } catch (err) {
    console.error("markAllNotificationsRead error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to mark all notifications as read.",
    });
  }
};

/* =========================================================
   DELETE /api/notifications/:id
========================================================= */
const deleteNotification = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    await ensureNotificationsTable();

    await safeQuery(
      `DELETE FROM notifications WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );

    return res.status(200).json({
      success: true,
      message: "Notification deleted.",
    });
  } catch (err) {
    console.error("deleteNotification error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to delete notification.",
    });
  }
};

/* =========================================================
   DELETE /api/notifications
========================================================= */
const clearAllNotifications = async (req, res) => {
  try {
    const userId = req.user.id;
    await ensureNotificationsTable();

    await safeQuery(
      `DELETE FROM notifications WHERE user_id = $1`,
      [userId]
    );

    return res.status(200).json({
      success: true,
      message: "All notifications cleared.",
    });
  } catch (err) {
    console.error("clearAllNotifications error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to clear notifications.",
    });
  }
};

module.exports = {
  createNotification,
  notifyManagers,
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  clearAllNotifications,
};
