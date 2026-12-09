const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { authorizeDocument, setNoStoreHeaders } = require("../middleware/authorize");
const { upload } = require("../middleware/upload");
const {
  sanitizeFilename,
  uploadDocument,
  listOwnedDocuments,
  listSharedDocuments,
  listDocumentShares,
  shareDocument,
  revokeDocumentShare,
  readDocumentContentWithAudit,
  softDeleteDocument,
  getDocumentAuditTrail,
} = require("../services/documentService");

const router = express.Router();

// Every document endpoint requires a valid server-side session
router.use(requireAuth);

router.get("/mine", async (req, res, next) => {
  try {
    setNoStoreHeaders(res);
    const documents = await listOwnedDocuments(req.user.id);
    return res.status(200).json({ documents });
  } catch (err) {
    return next(err);
  }
});

router.get("/shared", async (req, res, next) => {
  try {
    setNoStoreHeaders(res);
    const documents = await listSharedDocuments(req.user.id);
    return res.status(200).json({ documents });
  } catch (err) {
    return next(err);
  }
});

router.post("/", upload.single("file"), async (req, res, next) => {
  try {
    setNoStoreHeaders(res);
    const doc = await uploadDocument({
      owner: req.user,
      title: req.body ? req.body.title : undefined,
      file: req.file,
    });
    return res.status(201).json({ document: doc });
  } catch (err) {
    return next(err);
  }
});

router.get("/:id", authorizeDocument("view"), async (req, res, next) => {
  try {
    const canManage =
      req.effectivePermission === "owner" || req.effectivePermission === "admin";
    const shares = canManage ? await listDocumentShares(req.document.id) : undefined;

    return res.status(200).json({
      document: req.document,
      permission: req.effectivePermission,
      ...(canManage ? { shares } : {}),
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/:id/view", authorizeDocument("view"), async (req, res, next) => {
  try {
    const doc = await readDocumentContentWithAudit({
      actor: req.user,
      documentId: req.document.id,
      effectivePermission: req.effectivePermission,
      mode: "view",
    });

    const safeName = sanitizeFilename(doc.original_filename);
    res.set("Content-Type", doc.mime_type);
    res.set("Content-Disposition", `inline; filename="${safeName}"`);
    res.set("Content-Length", String(doc.content.length));
    res.set("X-Content-Type-Options", "nosniff");
    res.set("X-TrustVault-Permission", req.effectivePermission);
    return res.status(200).send(doc.content);
  } catch (err) {
    return next(err);
  }
});

router.get("/:id/download", authorizeDocument("download"), async (req, res, next) => {
  try {
    const doc = await readDocumentContentWithAudit({
      actor: req.user,
      documentId: req.document.id,
      effectivePermission: req.effectivePermission,
      mode: "download",
    });

    const safeName = sanitizeFilename(doc.original_filename);
    res.set("Content-Type", doc.mime_type);
    res.set("Content-Disposition", `attachment; filename="${safeName}"`);
    res.set("Content-Length", String(doc.content.length));
    res.set("X-Content-Type-Options", "nosniff");
    res.set("X-TrustVault-Permission", req.effectivePermission);
    return res.status(200).send(doc.content);
  } catch (err) {
    return next(err);
  }
});

router.get("/:id/shares", authorizeDocument("owner"), async (req, res, next) => {
  try {
    const shares = await listDocumentShares(req.document.id);
    return res.status(200).json({ shares });
  } catch (err) {
    return next(err);
  }
});

router.post("/:id/shares", authorizeDocument("owner"), async (req, res, next) => {
  try {
    const { email, permission } = req.body || {};
    const share = await shareDocument({
      actor: req.user,
      document: req.document,
      targetEmail: email,
      permission,
    });
    return res.status(201).json({ share });
  } catch (err) {
    return next(err);
  }
});

router.delete(
  "/:id/shares/:userId",
  authorizeDocument("owner"),
  async (req, res, next) => {
    try {
      const result = await revokeDocumentShare({
        actor: req.user,
        document: req.document,
        targetUserId: req.params.userId,
      });
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

router.delete("/:id", authorizeDocument("owner"), async (req, res, next) => {
  try {
    const result = await softDeleteDocument({
      actor: req.user,
      document: req.document,
    });
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

router.get("/:id/audit", authorizeDocument("audit"), async (req, res, next) => {
  try {
    const logs = await getDocumentAuditTrail(req.document.id, req.query.limit);
    return res.status(200).json({
      documentId: req.document.id,
      documentTitle: req.document.title,
      deletedAt: req.document.deleted_at,
      logs,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;