const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { setNoStoreHeaders } = require("../middleware/authorize");
const { verifyAuditChain } = require("../services/auditService");
const { getScopedAuditLogs } = require("../services/documentService");

const router = express.Router();

router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    setNoStoreHeaders(res);
    const logs = await getScopedAuditLogs(req.user, req.query.limit);
    return res.status(200).json({ logs });
  } catch (err) {
    return next(err);
  }
});

router.get("/verify", async (req, res, next) => {
  try {
    setNoStoreHeaders(res);
    const report = await verifyAuditChain();
    return res.status(200).json(report);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;