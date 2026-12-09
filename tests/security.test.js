const crypto = require("crypto");
const request = require("supertest");
const app = require("../src/app");
const { query, closePool } = require("../src/config/db");

jest.setTimeout(30000);

const RUN_ID = crypto.randomBytes(4).toString("hex");
const PASSWORD = "VaultTestPassword!2026";
const SECRET_CONTENT = `CONFIDENTIAL-MERGER-MEMO-${RUN_ID}`;

const aliceEmail = `alice.${RUN_ID}@test.trustvault.local`;
const bobEmail = `bob.${RUN_ID}@test.trustvault.local`;
const charlieEmail = `charlie.${RUN_ID}@test.trustvault.local`;

describe("TrustVault Security Hard Gates (G1–G5)", () => {
  const aliceAgent = request.agent(app);
  const bobAgent = request.agent(app);
  const charlieAgent = request.agent(app);

  let aliceUser;
  let bobUser;
  let charlieUser;
  let docId;

  beforeAll(async () => {
    // Attempt privilege escalation during signup; server must force role='user'
    const aliceRes = await aliceAgent.post("/api/auth/signup").send({
      name: "Alice Owner",
      email: aliceEmail,
      password: PASSWORD,
      role: "admin",
    });
    expect(aliceRes.status).toBe(201);
    expect(aliceRes.body.user.role).toBe("user");
    aliceUser = aliceRes.body.user;

    const bobRes = await bobAgent.post("/api/auth/signup").send({
      name: "Bob Colleague",
      email: bobEmail,
      password: PASSWORD,
    });
    expect(bobRes.status).toBe(201);
    bobUser = bobRes.body.user;

    const charlieRes = await charlieAgent.post("/api/auth/signup").send({
      name: "Charlie Outsider",
      email: charlieEmail,
      password: PASSWORD,
    });
    expect(charlieRes.status).toBe(201);
    charlieUser = charlieRes.body.user;
  });

  afterAll(async () => {
    await closePool();
  });

  test("Auth: unauthenticated requests are rejected with 401 and logout immediately invalidates sessions", async () => {
    const unauthRes = await request(app).get("/api/documents/mine");
    expect(unauthRes.status).toBe(401);

    const tempAgent = request.agent(app);
    const tempEmail = `temp.${RUN_ID}@test.trustvault.local`;
    const signupRes = await tempAgent.post("/api/auth/signup").send({
      name: "Temp User",
      email: tempEmail,
      password: PASSWORD,
    });
    expect(signupRes.status).toBe(201);

    const meBefore = await tempAgent.get("/api/auth/me");
    expect(meBefore.status).toBe(200);

    const logoutRes = await tempAgent.post("/api/auth/logout");
    expect(logoutRes.status).toBe(200);

    const meAfter = await tempAgent.get("/api/auth/me");
    expect(meAfter.status).toBe(401);
  });

  test("Upload hardening: blocks active web content (HTML/SVG) to prevent stored XSS on inline /view", async () => {
    const htmlRes = await aliceAgent
      .post("/api/documents")
      .field("title", "XSS Attempt")
      .attach("file", Buffer.from("<script>alert(1)</script>"), {
        filename: "evil.html",
        contentType: "text/html",
      });
    expect(htmlRes.status).toBe(415);

    const svgRes = await aliceAgent
      .post("/api/documents")
      .field("title", "SVG XSS Attempt")
      .attach("file", Buffer.from("<svg onload=alert(1)></svg>"), {
        filename: "evil.svg",
        contentType: "image/svg+xml",
      });
    expect(svgRes.status).toBe(415);
  });

  test("G1: uploaded document is private by default and unreachable by unshared users or ID guessing", async () => {
    const uploadRes = await aliceAgent
      .post("/api/documents")
      .field("title", `Confidential Deal ${RUN_ID}`)
      .attach("file", Buffer.from(SECRET_CONTENT, "utf8"), {
        filename: "deal-memo.txt",
        contentType: "text/plain",
      });

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.document.id).toBeDefined();
    docId = uploadRes.body.document.id;

    // Owner sees it in /mine
    const mineRes = await aliceAgent.get("/api/documents/mine");
    expect(mineRes.status).toBe(200);
    expect(mineRes.body.documents.some((d) => d.id === docId)).toBe(true);

    // Bob (unshared) is refused on metadata, view, and download
    const metaRes = await bobAgent.get(`/api/documents/${docId}`);
    expect(metaRes.status).toBe(403);

    const viewRes = await bobAgent.get(`/api/documents/${docId}/view`);
    expect(viewRes.status).toBe(403);

    const downloadRes = await bobAgent.get(`/api/documents/${docId}/download`);
    expect(downloadRes.status).toBe(403);

    // Unauthenticated direct URL hit is refused with 401
    const anonView = await request(app).get(`/api/documents/${docId}/view`);
    expect(anonView.status).toBe(401);

    // Non-existent UUID and malformed ID return 404
    const fakeUuidRes = await bobAgent.get(
      `/api/documents/${crypto.randomUUID()}/view`
    );
    expect(fakeUuidRes.status).toBe(404);

    const badIdRes = await bobAgent.get("/api/documents/not-a-uuid/view");
    expect(badIdRes.status).toBe(404);
  });

  test("G3: view-only share allows inline /view with no-store headers but refuses /download on the server", async () => {
    const shareRes = await aliceAgent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: bobEmail, permission: "view" });
    expect(shareRes.status).toBe(201);
    expect(shareRes.body.share.permission).toBe("view");

    // Appears in Bob's /shared list
    const sharedList = await bobAgent.get("/api/documents/shared");
    expect(sharedList.status).toBe(200);
    expect(sharedList.body.documents.some((d) => d.id === docId)).toBe(true);

    // Bob can view inline
    const viewRes = await bobAgent.get(`/api/documents/${docId}/view`);
    expect(viewRes.status).toBe(200);
    expect(viewRes.text).toBe(SECRET_CONTENT);
    expect(viewRes.headers["content-disposition"]).toMatch(/^inline;/);
    expect(viewRes.headers["cache-control"]).toContain("no-store");
    expect(viewRes.headers["x-content-type-options"]).toBe("nosniff");

    // Bob CANNOT download directly via API
    const dlRes = await bobAgent.get(`/api/documents/${docId}/download`);
    expect(dlRes.status).toBe(403);

    // Upgrade Bob to download -> now /download succeeds with attachment header
    const upgradeRes = await aliceAgent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: bobEmail, permission: "download" });
    expect(upgradeRes.status).toBe(201);
    expect(upgradeRes.body.share.permission).toBe("download");

    const dlAllowed = await bobAgent.get(`/api/documents/${docId}/download`);
    expect(dlAllowed.status).toBe(200);
    expect(dlAllowed.text).toBe(SECRET_CONTENT);
    expect(dlAllowed.headers["content-disposition"]).toMatch(/^attachment;/);
    expect(dlAllowed.headers["cache-control"]).toContain("no-store");
  });

  test("G4: only the owner (or admin) can share, list shares, revoke, read audit logs, or delete", async () => {
    // Bob currently has 'download' permission, yet still cannot manage the document
    const bobShareAttempt = await bobAgent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: charlieEmail, permission: "view" });
    expect(bobShareAttempt.status).toBe(403);

    const bobListShares = await bobAgent.get(`/api/documents/${docId}/shares`);
    expect(bobListShares.status).toBe(403);

    const bobRevokeAttempt = await bobAgent.delete(
      `/api/documents/${docId}/shares/${bobUser.id}`
    );
    expect(bobRevokeAttempt.status).toBe(403);

    const bobAuditAttempt = await bobAgent.get(`/api/documents/${docId}/audit`);
    expect(bobAuditAttempt.status).toBe(403);

    const bobDeleteAttempt = await bobAgent.delete(`/api/documents/${docId}`);
    expect(bobDeleteAttempt.status).toBe(403);

    // Unshared outsider Charlie is also blocked from deleting or sharing
    const charlieDelete = await charlieAgent.delete(`/api/documents/${docId}`);
    expect(charlieDelete.status).toBe(403);
  });

  test("G2: revoking access immediately blocks metadata, /view, and /download on previously working URLs", async () => {
    const revokeRes = await aliceAgent.delete(
      `/api/documents/${docId}/shares/${bobUser.id}`
    );
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.revoked).toBe(true);

    // Every path fails immediately
    const metaAfter = await bobAgent.get(`/api/documents/${docId}`);
    expect(metaAfter.status).toBe(403);

    const viewAfter = await bobAgent.get(`/api/documents/${docId}/view`);
    expect(viewAfter.status).toBe(403);

    const dlAfter = await bobAgent.get(`/api/documents/${docId}/download`);
    expect(dlAfter.status).toBe(403);

    // Document is gone from Bob's /shared list
    const sharedAfter = await bobAgent.get("/api/documents/shared");
    expect(sharedAfter.status).toBe(200);
    expect(sharedAfter.body.documents.some((d) => d.id === docId)).toBe(false);
  });

  test("Soft-delete revokes all remaining shares while keeping the document audit trail readable by owner", async () => {
    // Share with Charlie, confirm access, then owner deletes document
    const shareCharlie = await aliceAgent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: charlieEmail, permission: "download" });
    expect(shareCharlie.status).toBe(201);

    const charlieBefore = await charlieAgent.get(
      `/api/documents/${docId}/download`
    );
    expect(charlieBefore.status).toBe(200);

    const delRes = await aliceAgent.delete(`/api/documents/${docId}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    // Charlie immediately loses access
    const charlieAfter = await charlieAgent.get(
      `/api/documents/${docId}/download`
    );
    expect(charlieAfter.status).toBe(404);

    // Owner can still inspect full audit trail of the deleted document (G5)
    const auditAfterDelete = await aliceAgent.get(
      `/api/documents/${docId}/audit`
    );
    expect(auditAfterDelete.status).toBe(200);
    expect(auditAfterDelete.body.deletedAt).not.toBeNull();
    expect(
      auditAfterDelete.body.logs.some((entry) => entry.action === "DELETE")
    ).toBe(true);
  });

  test("G5: audit trail captures every action, rejects HTTP mutations, enforces DB immutability trigger, and passes SHA-256 chain verification", async () => {
    const auditRes = await aliceAgent.get(`/api/documents/${docId}/audit`);
    expect(auditRes.status).toBe(200);

    const actions = new Set(auditRes.body.logs.map((row) => row.action));
    for (const expectedAction of [
      "UPLOAD",
      "SHARE",
      "VIEW",
      "DOWNLOAD",
      "REVOKE",
      "DELETE",
      "ACCESS_DENIED",
    ]) {
      expect(actions.has(expectedAction)).toBe(true);
    }

    // Every entry has actor, action, document_id, timestamp, and hashes
    const sample = auditRes.body.logs[0];
    expect(sample.actor_email).toBeTruthy();
    expect(sample.document_id).toBe(docId);
    expect(sample.created_at).toBeTruthy();
    expect(sample.prev_hash).toHaveLength(64);
    expect(sample.entry_hash).toHaveLength(64);

    // No HTTP edit or delete routes exist on /api/audit
    const delAuditHttp = await aliceAgent.delete(`/api/audit/${sample.seq}`);
    expect(delAuditHttp.status).toBe(404);

    const patchAuditHttp = await aliceAgent
      .patch(`/api/audit/${sample.seq}`)
      .send({ action: "VIEW" });
    expect(patchAuditHttp.status).toBe(404);

    // Database-layer immutability trigger blocks direct SQL UPDATE and DELETE
    await expect(
      query("UPDATE audit_logs SET action = 'VIEW' WHERE seq = $1", [
        sample.seq,
      ])
    ).rejects.toThrow(/append-only/i);

    await expect(
      query("DELETE FROM audit_logs WHERE seq = $1", [sample.seq])
    ).rejects.toThrow(/append-only/i);

    // Full cryptographic hash-chain verification succeeds
    const verifyRes = await aliceAgent.get("/api/audit/verify");
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.valid).toBe(true);
    expect(verifyRes.body.brokenAtSeq).toBeNull();
    expect(verifyRes.body.totalEntries).toBeGreaterThanOrEqual(8);

    // Silence unused variable warning while ensuring Charlie's user exists
    expect(charlieUser.id).toBeDefined();
  });
});