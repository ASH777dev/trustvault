const express = require("express");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const { query } = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const { requireAuth } = require("./middleware/auth");
const { verifyAuditChain } = require("./services/auditService");

const app = express();

// Required behind Render's TLS-terminating reverse proxy for Secure cookies
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        frameSrc: ["'self'", "blob:"],
        objectSrc: ["'none'"],
      },
    },
  })
);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/health", async (req, res) => {
  try {
    await query("SELECT 1");
    return res.status(200).json({ status: "ok", service: "trustvault" });
  } catch (err) {
    return res.status(503).json({ status: "error", detail: "Database unavailable" });
  }
});

app.use("/api/auth", authRoutes);

app.get("/api/audit/verify", requireAuth, async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const report = await verifyAuditChain();
    return res.status(200).json(report);
  } catch (err) {
    return next(err);
  }
});

app.use((req, res) => {
  return res.status(404).json({ error: "Route not found" });
});

app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500 && process.env.NODE_ENV !== "test") {
    console.error(err);
  }
  return res.status(status).json({
    error: status >= 500 ? "Internal server error" : err.message,
  });
});

module.exports = app;