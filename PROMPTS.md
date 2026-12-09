# PROMPTS.md — AI Collaboration & Verification Log

This log documents how AI tools were used while building TrustVault, where generated suggestions had gaps or bugs, and how each issue was verified and fixed.

## Entry 1 — Storage & Revocation Architecture
- **Initial direction considered:** Storing uploaded files on local server disk (`/uploads`) or using signed JWTs carrying document permissions.
- **What was wrong / risky:** Free cloud containers have ephemeral filesystems that wipe uploads on restart, static upload folders risk bypassing authorization (G1), and permissions embedded in JWTs stay valid until token expiry—breaking immediate revocation (G2).
- **What I changed:** Designed PostgreSQL `BYTEA` blob storage in Neon paired with server-side opaque session tokens hashed in `sessions` and live database lookups on every access.

## Entry 2 — Protecting Audit Logs Against Deletion
- **Risk caught during schema design:** Using `ON DELETE CASCADE` on `audit_logs.document_id` would erase historical audit entries whenever an owner deletes a document, breaking G5.
- **What I changed:** Removed cascading deletion from `audit_logs`, added soft-delete (`deleted_at`) on `documents`, and added a PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger (`trg_audit_logs_immutable`) plus a SHA-256 hash chain.