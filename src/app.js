const path = require("path");
const express = require("express");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const multer = require("multer");
const { query } = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const documentRoutes = require("./routes/documentRoutes");
const auditRoutes = require("./routes/auditRoutes");
const { MAX_FILE_SIZE_MB } = require("./middleware/upload");

const app = express();

// Required behind Render's TLS-terminating reverse proxy for Secure cookies
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        workerSrc: ["'self'", "blob:"],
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
app.use("/api/documents", documentRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/audit", auditRoutes);
app.use("/vendor/pdfjs",express.static(path.join(__dirname, "..", "public", "vendor", "pdfjs"))
);

// Serve single-origin frontend assets; never exposes uploaded files (stored in Postgres BYTEA)
app.use(
  express.static(path.join(__dirname, "..", "public"), {
    dotfiles: "ignore",
    index: "index.html",
  })
);

app.use((req, res) => {
  return res.status(404).json({ error: "Route not found" });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res
        .status(413)
        .json({ error: `File exceeds maximum allowed size of ${MAX_FILE_SIZE_MB} MB` });
    }
    return res.status(400).json({ error: err.message });
  }

  const status = err.status || 500;
  if (status >= 500 && process.env.NODE_ENV !== "test") {
    console.error(err);
  }
  return res.status(status).json({
    error: status >= 500 ? "Internal server error" : err.message,
  });
});

module.exports = app;