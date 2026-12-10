# THREATS.md — TrustVault Threat Model & Proof Matrix

This document details the attack paths considered while designing TrustVault, the server-side and database controls that block each vector, the automated tests that verify those controls, and the residual risks beyond the scope of this single-node deployment.

## Security Boundaries & Trust Assumptions
- **Untrusted:** Browser DOM, client JavaScript, HTTP headers, request bodies, query parameters, and URLs. Hiding UI buttons is treated purely as usability, not security.
- **Trusted Enforcement Layer:** Express server (`src/middleware/auth.js`, `src/middleware/authorize.js`, `src/services/*`) and Neon PostgreSQL (`migrations/001_init.sql`).
- **Storage Isolation:** Uploaded files are stored as `BYTEA` blobs inside PostgreSQL (`documents.content`), not in `public/` or on ephemeral container disk. No unauthenticated static URL exists for any document.

---

## Threat & Mitigation Matrix

### 1. Unauthorized Access / IDOR via Guessed IDs or Direct API Calls (G1)
- **Attack Path:** An unauthenticated visitor or logged-in user who was never granted access guesses or copies a document UUID and requests `/api/documents/:id`, `/api/documents/:id/view`, or `/api/documents/:id/download` directly via `curl` or browser navigation.
- **How TrustVault Stops It:**
  1. Document IDs are cryptographically random UUIDv4 values (`crypto.randomUUID()`), eliminating sequential enumeration.
  2. Every `/api/documents/*` route sits behind `requireAuth` (`src/middleware/auth.js`) and `authorizeDocument(...)` (`src/middleware/authorize.js`), which verifies ownership or an active row in `document_shares` on every request.
  3. Malformed or non-existent IDs return `404`; unauthorized access to an existing document returns `403` and appends an `ACCESS_DENIED` audit log entry.
- **Proof in Tests:** `tests/security.test.js` — *"G1: uploaded document is private by default and unreachable by unshared users or ID guessing"* and *"Auth: unauthenticated requests are rejected with 401..."*.

### 2. Post-Revocation Access Replay & Cached File Recovery (G2)
- **Attack Path:** After the owner revokes a user's access, the revoked user replays a previously working `/view` or `/download` URL, or attempts to read the file from browser/proxy cache or a stale stateless token.
- **How TrustVault Stops It:**
  1. Permissions are never embedded inside cookies or JWTs. `authorizeDocument` queries `document_shares` live in PostgreSQL on every request.
  2. `readDocumentContentWithAudit` (`src/services/documentService.js`) re-verifies the active `document_shares` row inside the same ACID transaction that reads `BYTEA` content, closing concurrent time-of-check/time-of-use (TOCTOU) race windows.
  3. Every document response sets `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, and `Expires: 0` (`setNoStoreHeaders`).
- **Proof in Tests:** `tests/security.test.js` — *"G2: revoking access immediately blocks metadata, /view, and /download on previously working URLs"*.

### 3. Permission Escalation from `view` to `download` (G3)
- **Attack Path:** A user granted `view`-only access bypasses the UI (where the download button is absent) and calls `GET /api/documents/:id/download` directly.
- **How TrustVault Stops It:**
  1. `/view` uses `authorizeDocument("view")` and returns `Content-Disposition: inline`.
  2. `/download` uses `authorizeDocument("download")`, which explicitly rejects any non-owner whose `document_shares.permission` is not `'download'` with `403 Forbidden` and logs `ACCESS_DENIED`.
- **Proof in Tests:** `tests/security.test.js` — *"G3: view-only share allows inline /view with no-store headers but refuses /download on the server"*.

### 4. Non-Owner Taking Control of Another User's Document (G4)
- **Attack Path:** A shared collaborator (even with `download` permission) or an unshared user calls `POST /api/documents/:id/shares`, `GET /api/documents/:id/shares`, `DELETE /api/documents/:id/shares/:userId`, `GET /api/documents/:id/audit`, or `DELETE /api/documents/:id`.
- **How TrustVault Stops It:** All management and audit routes require `authorizeDocument("owner")` or `authorizeDocument("audit")`, enforcing `doc.owner_id === req.user.id || req.user.role === 'admin'` strictly on the server.
- **Proof in Tests:** `tests/security.test.js` — *"G4: only the owner (or admin) can share, list shares, revoke, read audit logs, or delete"*.

### 5. Role Escalation on Account Signup (G4)
- **Attack Path:** An attacker sends `{"role": "admin"}` in the JSON body of `POST /api/auth/signup` to gain administrative access across all documents and audit logs.
- **How TrustVault Stops It:** `signupUser` (`src/services/authService.js`) ignores any client-provided `role` property and hardcodes `'user'` in the SQL `INSERT` statement.
- **Proof in Tests:** `tests/security.test.js` — `beforeAll` signup sends `role: "admin"` and asserts `aliceRes.body.user.role === "user"`.

### 6. Audit Trail Erasure via API, SQL, or Document Deletion (G5)
- **Attack Path:** An attacker or malicious owner tries to edit or delete an audit record via HTTP, deletes a document hoping `ON DELETE CASCADE` wipes its history, or executes direct SQL `UPDATE`/`DELETE` against `audit_logs`.
- **How TrustVault Stops It:**
  1. `src/routes/auditRoutes.js` exposes only read-only `GET` endpoints (no `PUT`, `PATCH`, or `DELETE`).
  2. `documents` uses soft-delete (`deleted_at`) while `audit_logs.document_id` has no cascading delete, so document history remains queryable by the owner after deletion.
  3. `migrations/001_init.sql` attaches `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE ON audit_logs`) raising an exception on any mutation attempt.
- **Proof in Tests:** `tests/security.test.js` — *"Soft-delete revokes all remaining shares while keeping the document audit trail readable by owner"* and *"G5: audit trail captures every action, rejects HTTP mutations, enforces DB immutability trigger..."*.

### 7. Silent Out-of-Band Audit Tampering & Concurrent Chain Forking (G5)
- **Attack Path:** Someone with elevated database access temporarily disables triggers and alters an `audit_logs` row (for example, changing `DOWNLOAD` to `VIEW`) or deletes an entry; alternatively, two concurrent requests read the same `prev_hash` and fork the chain.
- **How TrustVault Stops It:**
  1. Every entry stores `prev_hash` and `entry_hash = SHA-256(canonicalPayload)` computed inside `writeAuditLog` (`src/services/auditService.js`).
  2. Writes serialize through transaction-scoped `pg_advisory_xact_lock`, safe under Neon PgBouncer pooling.
  3. Recursive key sorting (`canonicalize`) and explicit millisecond ISO timestamps keep hashes deterministic across PostgreSQL `JSONB` reads.
  4. `GET /api/audit/verify` recomputes the entire chain from genesis (`"0".repeat(64)`) and reports the exact `brokenAtSeq` and mismatch reason (`entry_hash_mismatch` or `prev_hash_mismatch`).
- **Proof in Tests:** `tests/auditChain.test.js` (all 3 unit tests) and `tests/security.test.js` (G5 live `/api/audit/verify` assertion).

### 8. Stored XSS via Inline Document Viewing & DOM XSS in the Console
- **Attack Path:** A user uploads an `.html` or `.svg` file containing `<script>` or `onload` handlers; when a colleague opens `/view` (`Content-Disposition: inline`) on the same origin, the script executes and makes authenticated API calls.
- **How TrustVault Stops It:**
  1. `src/middleware/upload.js` restricts uploads to an explicit safe MIME allowlist (`ALLOWED_MIME_TYPES`), rejecting `text/html`, `image/svg+xml`, and scripts with `415 Unsupported Media Type`.
  2. Responses include `X-Content-Type-Options: nosniff` and Helmet's CSP (`script-src 'self'`, `object-src 'none'`).
  3. `public/app.js` renders all untrusted strings (titles, filenames, emails, metadata) via `textContent` rather than `innerHTML`.
- **Proof in Tests:** `tests/security.test.js` — *"Upload hardening: blocks active web content (HTML/SVG) to prevent stored XSS on inline /view"*.

### 9. Session Hijacking, Cookie Forgery & Post-Logout Replay
- **Attack Path:** Client-side JavaScript tries to steal session tokens, an attacker replays a cookie after logout, or a database read leaks active session tokens.
- **How TrustVault Stops It:**
  1. Passwords use per-user 16-byte random salts with `crypto.scrypt` (`N=16384, r=8, p=1`) and constant-time comparison (`crypto.timingSafeEqual`), including a dummy scrypt check for unknown emails to reduce timing side channels.
  2. Session cookies (`tv_session`) use 256 bits of entropy (`crypto.randomBytes(32)`) with `HttpOnly`, `SameSite=Lax`, and `Secure` in production; only the SHA-256 hash of the token is stored in `sessions`.
  3. `POST /api/auth/logout` deletes the row from `sessions`, invalidating the cookie immediately.
- **Proof in Tests:** `tests/security.test.js` — *"Auth: unauthenticated requests are rejected with 401 and logout immediately invalidates sessions"*.

---

## Known Boundaries & Next-Stage Production Hardening
- **Brute-Force Rate Limiting:** Adding IP + account rate limiting on `/api/auth/login` and `/api/auth/signup` would mitigate credential stuffing under public internet traffic.
- **Screenshot / Copy Deterrence:** Browser-level `view` permission prevents calling `/download`, but no web application can stop a user from photographing or screenshotting pixels rendered on their screen; dynamic per-viewer PDF watermarking would raise traceability for high-sensitivity files.
- **DBA-Level Audit Compromise:** While the SHA-256 chain detects silent tampering, a superuser with full database privileges could rewrite the entire chain from a forged point unless head hashes are periodically anchored externally (for example, to append-only WORM object storage or a separate signing service).
- **Magic-Byte Inspection:** Current upload filtering validates declared `Content-Type` headers; production hardening should also inspect leading file magic bytes to catch spoofed MIME headers.