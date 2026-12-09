const crypto = require("crypto");
const { query, withTransaction } = require("../config/db");
const { writeAuditLog } = require("./auditService");
const { UUID_REGEX } = require("../middleware/authorize");

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function sanitizeFilename(name) {
  const cleaned = String(name || "document")
    .replace(/[\r\n"\\/]+/g, "_")
    .replace(/[^\x20-\x7E]/g, "_")
    .trim();
  return cleaned.slice(0, 180) || "document";
}

async function uploadDocument({ owner, title, file }) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw createHttpError(400, "A file upload is required");
  }
  if (file.size <= 0 || file.buffer.length === 0) {
    throw createHttpError(400, "Uploaded file cannot be empty");
  }

  const safeFilename = sanitizeFilename(file.originalname);
  const cleanTitle =
    typeof title === "string" && title.trim().length > 0
      ? title.trim().slice(0, 150)
      : safeFilename;

  const docId = crypto.randomUUID();
  const sha256Checksum = crypto
    .createHash("sha256")
    .update(file.buffer)
    .digest("hex");

  return withTransaction(async (client) => {
    const docRes = await client.query(
      `INSERT INTO documents (
         id, owner_id, title, original_filename, mime_type,
         size_bytes, sha256_checksum, content
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, owner_id, title, original_filename, mime_type,
                 size_bytes, sha256_checksum, created_at`,
      [
        docId,
        owner.id,
        cleanTitle,
        safeFilename,
        file.mimetype,
        file.size,
        sha256Checksum,
        file.buffer,
      ]
    );
    const doc = docRes.rows[0];

    await writeAuditLog(client, {
      actorId: owner.id,
      actorEmail: owner.email,
      action: "UPLOAD",
      documentId: doc.id,
      documentTitle: doc.title,
      metadata: {
        originalFilename: doc.original_filename,
        mimeType: doc.mime_type,
        sizeBytes: doc.size_bytes,
        sha256Checksum: doc.sha256_checksum,
      },
    });

    return doc;
  });
}

async function listOwnedDocuments(userId) {
  const res = await query(
    `SELECT d.id, d.owner_id, d.title, d.original_filename, d.mime_type,
            d.size_bytes, d.sha256_checksum, d.created_at,
            COUNT(s.id)::int AS share_count
     FROM documents d
     LEFT JOIN document_shares s ON s.document_id = d.id
     WHERE d.owner_id = $1 AND d.deleted_at IS NULL
     GROUP BY d.id
     ORDER BY d.created_at DESC`,
    [userId]
  );
  return res.rows;
}

async function listSharedDocuments(userId) {
  const res = await query(
    `SELECT d.id, d.owner_id, u.name AS owner_name, u.email AS owner_email,
            d.title, d.original_filename, d.mime_type, d.size_bytes,
            d.sha256_checksum, d.created_at,
            s.permission, s.created_at AS shared_at, s.updated_at AS share_updated_at
     FROM document_shares s
     JOIN documents d ON d.id = s.document_id
     JOIN users u ON u.id = d.owner_id
     WHERE s.user_id = $1 AND d.deleted_at IS NULL
     ORDER BY s.updated_at DESC`,
    [userId]
  );
  return res.rows;
}

async function listDocumentShares(documentId) {
  const res = await query(
    `SELECT s.id, s.document_id, s.user_id, u.name AS user_name, u.email AS user_email,
            s.permission, s.granted_by, s.created_at, s.updated_at
     FROM document_shares s
     JOIN users u ON u.id = s.user_id
     WHERE s.document_id = $1
     ORDER BY s.updated_at DESC`,
    [documentId]
  );
  return res.rows;
}

async function shareDocument({ actor, document, targetEmail, permission }) {
  const cleanEmail =
    typeof targetEmail === "string" ? targetEmail.trim().toLowerCase() : "";

  if (!cleanEmail) {
    throw createHttpError(400, "Target user email is required");
  }
  if (permission !== "view" && permission !== "download") {
    throw createHttpError(400, "Permission must be 'view' or 'download'");
  }

  return withTransaction(async (client) => {
    const userRes = await client.query(
      "SELECT id, email, name FROM users WHERE email = $1",
      [cleanEmail]
    );
    if (userRes.rows.length === 0) {
      throw createHttpError(404, "Target user not found");
    }
    const targetUser = userRes.rows[0];

    if (targetUser.id === document.owner_id) {
      throw createHttpError(400, "Document owner already has full access");
    }

    const shareId = crypto.randomUUID();
    const shareRes = await client.query(
      `INSERT INTO document_shares (id, document_id, user_id, permission, granted_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (document_id, user_id)
       DO UPDATE SET
         permission = EXCLUDED.permission,
         granted_by = EXCLUDED.granted_by,
         updated_at = NOW()
       RETURNING id, document_id, user_id, permission, granted_by, created_at, updated_at`,
      [shareId, document.id, targetUser.id, permission, actor.id]
    );
    const share = shareRes.rows[0];

    await writeAuditLog(client, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "SHARE",
      documentId: document.id,
      documentTitle: document.title,
      targetUserId: targetUser.id,
      metadata: {
        targetEmail: targetUser.email,
        permission: share.permission,
      },
    });

    return {
      ...share,
      user_name: targetUser.name,
      user_email: targetUser.email,
    };
  });
}

async function revokeDocumentShare({ actor, document, targetUserId }) {
  if (!targetUserId || !UUID_REGEX.test(targetUserId)) {
    throw createHttpError(400, "A valid target userId is required");
  }

  return withTransaction(async (client) => {
    const delRes = await client.query(
      `DELETE FROM document_shares
       WHERE document_id = $1 AND user_id = $2
       RETURNING id, user_id, permission`,
      [document.id, targetUserId]
    );

    if (delRes.rows.length === 0) {
      throw createHttpError(404, "Active share not found for this user");
    }
    const revoked = delRes.rows[0];

    const targetRes = await client.query("SELECT email FROM users WHERE id = $1", [
      targetUserId,
    ]);
    const targetEmail = targetRes.rows[0] ? targetRes.rows[0].email : null;

    await writeAuditLog(client, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "REVOKE",
      documentId: document.id,
      documentTitle: document.title,
      targetUserId,
      metadata: {
        targetEmail,
        previousPermission: revoked.permission,
      },
    });

    return {
      revoked: true,
      documentId: document.id,
      userId: targetUserId,
      previousPermission: revoked.permission,
    };
  });
}

async function readDocumentContentWithAudit({
  actor,
  documentId,
  effectivePermission,
  mode,
}) {
  const action = mode === "download" ? "DOWNLOAD" : "VIEW";

  return withTransaction(async (client) => {
    const docRes = await client.query(
      `SELECT id, owner_id, title, original_filename, mime_type,
              size_bytes, sha256_checksum, content
       FROM documents
       WHERE id = $1 AND deleted_at IS NULL`,
      [documentId]
    );
    if (docRes.rows.length === 0) {
      throw createHttpError(404, "Document not found");
    }
    const doc = docRes.rows[0];

    // Re-verify active share inside the same transaction to eliminate TOCTOU races on revoke
    if (effectivePermission !== "owner" && effectivePermission !== "admin") {
      const shareRes = await client.query(
        `SELECT permission
         FROM document_shares
         WHERE document_id = $1 AND user_id = $2`,
        [doc.id, actor.id]
      );

      if (shareRes.rows.length === 0) {
        await writeAuditLog(client, {
          actorId: actor.id,
          actorEmail: actor.email,
          action: "ACCESS_DENIED",
          documentId: doc.id,
          documentTitle: doc.title,
          metadata: { mode, reason: "revoked_during_read" },
        });
        throw createHttpError(403, "Forbidden: access has been revoked");
      }

      const livePerm = shareRes.rows[0].permission;
      if (mode === "download" && livePerm !== "download") {
        await writeAuditLog(client, {
          actorId: actor.id,
          actorEmail: actor.email,
          action: "ACCESS_DENIED",
          documentId: doc.id,
          documentTitle: doc.title,
          metadata: { mode, grantedPermission: livePerm, reason: "view_only_cannot_download" },
        });
        throw createHttpError(403, "Forbidden: view-only permission cannot download");
      }
    }

    await writeAuditLog(client, {
      actorId: actor.id,
      actorEmail: actor.email,
      action,
      documentId: doc.id,
      documentTitle: doc.title,
      metadata: {
        permission: effectivePermission,
        mimeType: doc.mime_type,
        sizeBytes: doc.size_bytes,
      },
    });

    return doc;
  });
}

async function softDeleteDocument({ actor, document }) {
  return withTransaction(async (client) => {
    const updateRes = await client.query(
      `UPDATE documents
       SET deleted_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id, title, deleted_at`,
      [document.id]
    );
    if (updateRes.rows.length === 0) {
      throw createHttpError(404, "Document not found");
    }

    const shareCleanup = await client.query(
      "DELETE FROM document_shares WHERE document_id = $1",
      [document.id]
    );

    await writeAuditLog(client, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "DELETE",
      documentId: document.id,
      documentTitle: document.title,
      metadata: {
        revokedSharesCount: shareCleanup.rowCount,
      },
    });

    return {
      deleted: true,
      id: document.id,
      deletedAt: updateRes.rows[0].deleted_at,
    };
  });
}

async function getDocumentAuditTrail(documentId, limit = 100) {
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const res = await query(
    `SELECT seq, actor_id, actor_email, action, document_id, document_title,
            target_user_id, metadata, prev_hash, entry_hash, created_at
     FROM audit_logs
     WHERE document_id = $1
     ORDER BY seq DESC
     LIMIT $2`,
    [documentId, safeLimit]
  );
  return res.rows;
}

async function getScopedAuditLogs(user, limit = 100) {
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);

  if (user.role === "admin") {
    const res = await query(
      `SELECT seq, actor_id, actor_email, action, document_id, document_title,
              target_user_id, metadata, prev_hash, entry_hash, created_at
       FROM audit_logs
       ORDER BY seq DESC
       LIMIT $1`,
      [safeLimit]
    );
    return res.rows;
  }

  // Ordinary users see logs only for documents they own plus their own account auth events
  const res = await query(
    `SELECT a.seq, a.actor_id, a.actor_email, a.action, a.document_id, a.document_title,
            a.target_user_id, a.metadata, a.prev_hash, a.entry_hash, a.created_at
     FROM audit_logs a
     LEFT JOIN documents d ON d.id = a.document_id
     WHERE d.owner_id = $1
        OR (a.document_id IS NULL AND a.actor_id = $1)
     ORDER BY a.seq DESC
     LIMIT $2`,
    [user.id, safeLimit]
  );
  return res.rows;
}

module.exports = {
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
  getScopedAuditLogs,
};