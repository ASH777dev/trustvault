const crypto = require("crypto");
const { query, withTransaction } = require("../config/db");

const GENESIS_HASH = "0".repeat(64);
const AUDIT_LOCK_KEY = 73910421;

function canonicalize(value) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  const sorted = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] !== undefined) {
      sorted[key] = canonicalize(value[key]);
    }
  }
  return sorted;
}

function computeEntryHash({
  actorId,
  actorEmail,
  action,
  documentId,
  documentTitle,
  targetUserId,
  metadata,
  createdAt,
  prevHash,
}) {
  const payload = JSON.stringify({
    actorId: actorId || null,
    actorEmail,
    action,
    documentId: documentId || null,
    documentTitle: documentTitle || null,
    targetUserId: targetUserId || null,
    metadata: canonicalize(metadata || {}),
    createdAt,
    prevHash,
  });

  return crypto.createHash("sha256").update(payload).digest("hex");
}

/**
 * Writes one append-only, hash-chained audit entry inside an active transaction.
 * Uses pg_advisory_xact_lock (transaction-scoped, safe under Neon PgBouncer pooling)
 * so concurrent requests never fork the hash chain.
 */
async function writeAuditLog(
  client,
  {
    actorId = null,
    actorEmail,
    action,
    documentId = null,
    documentTitle = null,
    targetUserId = null,
    metadata = {},
  }
) {
  await client.query("SELECT pg_advisory_xact_lock($1)", [AUDIT_LOCK_KEY]);

  const prevRes = await client.query(
    "SELECT entry_hash FROM audit_logs ORDER BY seq DESC LIMIT 1"
  );
  const prevHash = prevRes.rows.length > 0 ? prevRes.rows[0].entry_hash : GENESIS_HASH;

  const createdAt = new Date().toISOString();
  const normalizedMetadata = canonicalize(metadata || {});
  const entryHash = computeEntryHash({
    actorId,
    actorEmail,
    action,
    documentId,
    documentTitle,
    targetUserId,
    metadata: normalizedMetadata,
    createdAt,
    prevHash,
  });

  const insertRes = await client.query(
    `INSERT INTO audit_logs (
       actor_id, actor_email, action, document_id, document_title,
       target_user_id, metadata, prev_hash, entry_hash, created_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::timestamptz)
     RETURNING seq, actor_id, actor_email, action, document_id, document_title,
               target_user_id, metadata, prev_hash, entry_hash, created_at`,
    [
      actorId,
      actorEmail,
      action,
      documentId,
      documentTitle,
      targetUserId,
      JSON.stringify(normalizedMetadata),
      prevHash,
      entryHash,
      createdAt,
    ]
  );

  return insertRes.rows[0];
}

/**
 * Convenience wrapper for standalone audit events (such as ACCESS_DENIED)
 * that are not already inside a caller transaction.
 */
async function recordAuditEvent(entry) {
  return withTransaction((client) => writeAuditLog(client, entry));
}

/**
 * Walks the entire audit log in sequence order and recomputes every SHA-256 link.
 * Detects any out-of-band DB row modification, insertion, or deletion.
 */
async function verifyAuditChain() {
  const res = await query(
    `SELECT seq, actor_id, actor_email, action, document_id, document_title,
            target_user_id, metadata, prev_hash, entry_hash, created_at
     FROM audit_logs
     ORDER BY seq ASC`
  );

  let expectedPrevHash = GENESIS_HASH;

  for (const row of res.rows) {
    if (row.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        headHash: expectedPrevHash,
        brokenAtSeq: Number(row.seq),
        reason: "prev_hash_mismatch",
      };
    }

    const recomputed = computeEntryHash({
      actorId: row.actor_id,
      actorEmail: row.actor_email,
      action: row.action,
      documentId: row.document_id,
      documentTitle: row.document_title,
      targetUserId: row.target_user_id,
      metadata: row.metadata || {},
      createdAt: new Date(row.created_at).toISOString(),
      prevHash: row.prev_hash,
    });

    if (recomputed !== row.entry_hash) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        headHash: expectedPrevHash,
        brokenAtSeq: Number(row.seq),
        reason: "entry_hash_mismatch",
      };
    }

    expectedPrevHash = row.entry_hash;
  }

  return {
    valid: true,
    totalEntries: res.rows.length,
    headHash: res.rows.length > 0 ? expectedPrevHash : GENESIS_HASH,
    brokenAtSeq: null,
    reason: null,
  };
}

module.exports = {
  GENESIS_HASH,
  computeEntryHash,
  writeAuditLog,
  recordAuditEvent,
  verifyAuditChain,
};