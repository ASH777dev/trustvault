# PROMPTS.md — AI Collaboration & Verification Log

This log documents how AI tools were used while building TrustVault, where generated suggestions had gaps or bugs, and how each issue was verified and fixed.

## Entry 1 — Storage & Revocation Architecture
- **Initial direction considered:** Storing uploaded files on local server disk (`/uploads`) or using signed JWTs carrying document permissions.
- **What was wrong / risky:** Free cloud containers have ephemeral filesystems that wipe uploads on restart, static upload folders risk bypassing authorization (G1), and permissions embedded in JWTs stay valid until token expiry—breaking immediate revocation (G2).
- **What I changed:** Designed PostgreSQL `BYTEA` blob storage in Neon paired with server-side opaque session tokens hashed in `sessions` and live database lookups on every access.

## Entry 2 — Protecting Audit Logs Against Deletion
- **Risk caught during schema design:** Using `ON DELETE CASCADE` on `audit_logs.document_id` would erase historical audit entries whenever an owner deletes a document, breaking G5.
- **What I changed:** Removed cascading deletion from `audit_logs`, added soft-delete (`deleted_at`) on `documents`, and added a PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger (`trg_audit_logs_immutable`) plus a SHA-256 hash chain.

## Entry 3 — Audit Hash-Chain Stability & Neon Connection Pooling
- **Subtle bugs prevented during Phase 2:**
  1. PostgreSQL `JSONB` reorders object keys internally, and `NOW()` stores microsecond precision while JavaScript `Date.toISOString()` outputs milliseconds—either discrepancy causes false `entry_hash_mismatch` failures on verification.
  2. Session-level advisory locks (`pg_advisory_lock`) are unsafe behind Neon's PgBouncer transaction pooler, and switching Neon connection strings to `sslmode=verify-full` eliminated the `pg` TLS downgrade warning.
- **What I implemented:** Added recursive key sorting (`canonicalize`), passed explicit millisecond-precision ISO timestamps into `audit_logs`, used transaction-scoped `pg_advisory_xact_lock`, and enforced strict TLS verification in `src/config/db.js`.

## Entry 4 — Preventing Stored XSS on Inline `/view` and TOCTOU Gaps on Revocation
- **Risks caught while building Phase 3 document routes:**
  1. Serving arbitrary uploaded MIME types (`text/html`, `image/svg+xml`) with `Content-Disposition: inline` on a same-origin `/view` endpoint creates a stored XSS vector that could execute scripts under the TrustVault origin.
  2. Checking `document_shares` in middleware and reading `BYTEA` content in a separate query leaves a narrow time-of-check/time-of-use (TOCTOU) window if an owner revokes access concurrently.
- **What I implemented:** Restricted `multer` uploads to a strict safe MIME allowlist (`ALLOWED_MIME_TYPES`), added `X-Content-Type-Options: nosniff` and sanitized filenames for `Content-Disposition`, and re-verified active `document_shares` inside the same ACID transaction that reads `BYTEA` content and appends the `VIEW`/`DOWNLOAD` audit entry.

## Entry 5 — Designing Non-Destructive Security Tests Against an Append-Only Database
- **Problem caught when writing automated tests:** Standard integration test suites often run `TRUNCATE` or `DELETE` between test runs. Because TrustVault enforces a PostgreSQL `BEFORE UPDATE OR DELETE` trigger on `audit_logs`, naive test cleanup would either fail or require disabling the very security control being verified.
- **What I implemented:** Isolated each Jest integration run using random per-run user emails (`tests/security.test.js`) so tests verify real `trg_audit_logs_immutable` rejection and live hash-chain integrity against Neon without mutating historical logs, while adding a separate unit suite (`tests/auditChain.test.js`) to simulate out-of-band tampering (`entry_hash_mismatch` and `prev_hash_mismatch`).

## Entry 6 — Strict CSP Compliance & Safe Client-Side Rendering
- **Issues prevented while building the TrustVault UI:**
  1. Using inline `<script>` tags or `onclick="..."` attributes would violate Helmet's strict `script-src 'self'` CSP, and inserting document titles, filenames, or email addresses via `innerHTML` would expose a DOM XSS vector.
  2. Triggering downloads via raw `<a href="/api/documents/:id/download">` links causes ugly raw JSON error pages if a document is revoked mid-session.
- **What I implemented:** Built the single-origin UI in `public/app.js` using external event delegation, `document.createElement` + `textContent` for all dynamic values, `fetch`-based download handling that surfaces `403` revocation errors cleanly, and `URL.revokeObjectURL()` cleanup when closing the inline viewer.