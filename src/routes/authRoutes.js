const express = require("express");
const { requireAuth } = require("../middleware/auth");
const {
  SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  signupUser,
  loginUser,
  logoutSession,
} = require("../services/authService");

const router = express.Router();

router.post("/signup", async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};
    const { user, rawToken } = await signupUser({
      name,
      email,
      password,
      ip: req.ip,
      userAgent: req.get("user-agent"),
    });

    res.cookie(SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions());
    return res.status(201).json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const { user, rawToken } = await loginUser({
      email,
      password,
      ip: req.ip,
      userAgent: req.get("user-agent"),
    });

    res.cookie(SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions());
    return res.status(200).json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post("/logout", requireAuth, async (req, res, next) => {
  try {
    await logoutSession({
      tokenHash: req.sessionTokenHash,
      user: req.user,
      ip: req.ip,
      userAgent: req.get("user-agent"),
    });

    res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    return res.status(200).json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.get("/me", requireAuth, (req, res) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  return res.status(200).json({ user: req.user });
});

module.exports = router;