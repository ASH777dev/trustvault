const { query } = require("../config/db");
const { SESSION_COOKIE_NAME, hashSessionToken } = require("../services/authService");

async function requireAuth(req, res, next) {
  try {
    const rawToken = req.cookies && req.cookies[SESSION_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== "string") {
      return res.status(401).json({ error: "Authentication required" });
    }

    const tokenHash = hashSessionToken(rawToken);
    const result = await query(
      `SELECT u.id, u.email, u.name, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
      [tokenHash]
    );

    if (result.rows.length === 0) {
      res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
      return res.status(401).json({ error: "Session expired or invalid" });
    }

    req.user = result.rows[0];
    req.sessionTokenHash = tokenHash;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  requireAuth,
};