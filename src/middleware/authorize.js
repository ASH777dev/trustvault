const { query } = require("../config/db");
const { recordAuditEvent } = require("../services/auditService");

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function setNoStoreHeaders(res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
}

/**
 * Centralized server-side authorization guard.
 * requiredLevel:
 *   - "view"     : owner, admin, or active share ('view' or 'download')
 *   - "download" : owner, admin, or active share ('download' only)
 *   - "owner"    : owner or admin only (share, revoke, delete)
 *   - "audit"    : owner or admin only (allows soft-deleted docs so audit history stays readable)
 */
function authorizeDocument(requiredLevel) {
  const validLevels = new Set(["view", "download", "owner", "audit"]);
  if (!validLevels.has(requiredLevel)) {
    throw new Error(`Unsupported authorization level: ${requiredLevel}`);
  }

  return async function documentAuthGuard(req, res, next) {
    setNoStoreHeaders(res);

    try {
      if (!req.user) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const documentId = req.params.id;
      if (!documentId || !UUID_REGEX.test(documentId)) {
        return res.status(404).json({ error: "Document not found" });
      }

      const includeDeleted = requiredLevel === "audit";
      const docSql = includeDeleted
        ? `SELECT id, owner_id, title, original_filename, mime_type, size_bytes,
                  sha256_checksum, deleted_at, created_at
           FROM documents
           WHERE id = $1`
        : `SELECT id, owner_id, title, original_filename, mime_type, size_bytes,
                  sha256_checksum, deleted_at, created_at
           FROM documents
           WHERE id = $1 AND deleted_at IS NULL`;

      const docRes = await query(docSql, [documentId]);
      if (docRes.rows.length === 0) {
        return res.status(404).json({ error: "Document not found" });
      }

      const doc = docRes.rows[0];
      const isOwner = doc.owner_id === req.user.id;
      const isAdmin = req.user.role === "admin";

      if (isOwner || isAdmin) {
        req.document = doc;
        req.effectivePermission = isOwner ? "owner" : "admin";
        return next();
      }

      if (requiredLevel === "owner" || requiredLevel === "audit") {
        await recordAuditEvent({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: "ACCESS_DENIED",
          documentId: doc.id,
          documentTitle: doc.title,
          metadata: {
            requiredLevel,
            reason: "owner_only",
            path: req.originalUrl,
            method: req.method,
          },
        });
        return res.status(403).json({ error: "Forbidden: owner permission required" });
      }

      // Live DB check on every request guarantees immediate revocation (G2)
      const shareRes = await query(
        `SELECT permission
         FROM document_shares
         WHERE document_id = $1 AND user_id = $2`,
        [doc.id, req.user.id]
      );

      if (shareRes.rows.length === 0) {
        await recordAuditEvent({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: "ACCESS_DENIED",
          documentId: doc.id,
          documentTitle: doc.title,
          metadata: {
            requiredLevel,
            reason: "not_shared_or_revoked",
            path: req.originalUrl,
            method: req.method,
          },
        });
        return res.status(403).json({ error: "Forbidden: no access to this document" });
      }

      const grantedPermission = shareRes.rows[0].permission;
      if (requiredLevel === "download" && grantedPermission !== "download") {
        await recordAuditEvent({
          actorId: req.user.id,
          actorEmail: req.user.email,
          action: "ACCESS_DENIED",
          documentId: doc.id,
          documentTitle: doc.title,
          metadata: {
            requiredLevel,
            grantedPermission,
            reason: "view_only_cannot_download",
            path: req.originalUrl,
            method: req.method,
          },
        });
        return res
          .status(403)
          .json({ error: "Forbidden: view-only permission cannot download" });
      }

      req.document = doc;
      req.effectivePermission = grantedPermission;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  UUID_REGEX,
  setNoStoreHeaders,
  authorizeDocument,
};