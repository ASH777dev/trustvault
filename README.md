# TrustVault — Secure Document Sharing & Tamper-Evident Audit System

TrustVault is a single-origin Node.js + Express + PostgreSQL secure document-sharing application where every document stays private by default, all access and permission checks are enforced strictly on the server, revocation takes effect immediately, and every security-relevant action is recorded in an append-only, SHA-256 hash-chained audit log.

## Live Deployment & Deliverables
- **Live Application:** `https://trustvault-d9gs.onrender.com` 
- **Threat Model & Proof Matrix:** [`THREATS.md`](./THREATS.md)
- **AI Collaboration & Verification Log:** [`PROMPTS.md`](./PROMPTS.md)

---

## Architecture & Hard-Gate Enforcement

| Guarantee | Enforcement in TrustVault |
| :--- | :--- |
| **G1 — No Unauthorized Access** | Random UUIDv4 document IDs; files stored in PostgreSQL `BYTEA` (no public `/uploads` folder); `requireAuth` + `authorizeDocument` guard every route. |
| **G2 — Immediate Revocation** | Zero permissions stored in JWTs or cookies; live `document_shares` query on every request + transactional re-check on read + `Cache-Control: no-store`. |
| **G3 — Server-Side Permission Levels** | Separate `/view` (`inline`, allows `view` or `download`) and `/download` (`attachment`, requires `download`, `owner`, or `admin`) endpoints. |
| **G4 — Owners Only** | Share, list shares, revoke, delete, and document audit routes require `doc.owner_id === req.user.id \|\| req.user.role === 'admin'`. Signup hardcodes `role = 'user'`. |
| **G5 — Tamper-Evident Audit Trail** | ACID-paired writes for `SIGNUP`, `LOGIN`, `LOGOUT`, `UPLOAD`, `SHARE`, `REVOKE`, `VIEW`, `DOWNLOAD`, `DELETE`, `ACCESS_DENIED`; PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`trg_audit_logs_immutable`); serialized SHA-256 hash chain (`pg_advisory_xact_lock`) + `/api/audit/verify`. |

---

## API Reference

| Method | Endpoint | Auth / Guard | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Verifies database connectivity |
| `POST` | `/api/auth/signup` | Public | Creates account (`role='user'`), hashes password (`scrypt`), sets `HttpOnly` cookie, logs `SIGNUP` |
| `POST` | `/api/auth/login` | Public | Verifies password (`timingSafeEqual`), creates DB session, logs `LOGIN` |
| `POST` | `/api/auth/logout` | `requireAuth` | Deletes DB session row immediately, clears cookie, logs `LOGOUT` |
| `GET` | `/api/auth/me` | `requireAuth` | Returns current authenticated user |
| `POST` | `/api/documents` | `requireAuth` | Uploads private document (max 5 MB, safe MIME allowlist) into Postgres `BYTEA`, logs `UPLOAD` |
| `GET` | `/api/documents/mine` | `requireAuth` | Lists active documents owned by current user |
| `GET` | `/api/documents/shared` | `requireAuth` | Lists active documents shared with current user |
| `GET` | `/api/documents/:id` | `authorizeDocument("view")` | Returns metadata (plus active shares for owners/admins) |
| `GET` | `/api/documents/:id/view` | `authorizeDocument("view")` | Streams file `inline` (`no-store`), logs `VIEW` |
| `GET` | `/api/documents/:id/download` | `authorizeDocument("download")` | Streams file as `attachment` (`no-store`), logs `DOWNLOAD` |
| `GET` | `/api/documents/:id/shares` | `authorizeDocument("owner")` | Lists active collaborators on a document |
| `POST` | `/api/documents/:id/shares` | `authorizeDocument("owner")` | Grants or updates `view` or `download` access, logs `SHARE` |
| `DELETE` | `/api/documents/:id/shares/:userId` | `authorizeDocument("owner")` | Revokes access immediately, logs `REVOKE` |
| `DELETE` | `/api/documents/:id` | `authorizeDocument("owner")` | Soft-deletes document, deletes active shares, preserves audit logs, logs `DELETE` |
| `GET` | `/api/documents/:id/audit` | `authorizeDocument("audit")` | Returns full append-only audit trail for a document (including soft-deleted) |
| `GET` | `/api/audit` | `requireAuth` | Returns scoped audit logs (owned documents + own account events; all logs for admins) |
| `GET` | `/api/audit/verify` | `requireAuth` | Recomputes the full SHA-256 hash chain from genesis and reports integrity |

---

## Repository Structure