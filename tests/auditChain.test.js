jest.mock("../src/config/db", () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
}));

const { query } = require("../src/config/db");
const {
  GENESIS_HASH,
  computeEntryHash,
  verifyAuditChain,
} = require("../src/services/auditService");

function buildValidChain() {
  const t1 = "2026-12-09T10:00:00.000Z";
  const row1 = {
    seq: 1,
    actor_id: "11111111-1111-4111-8111-111111111111",
    actor_email: "alice@example.com",
    action: "UPLOAD",
    document_id: "22222222-2222-4222-8222-222222222222",
    document_title: "Board Deck",
    target_user_id: null,
    metadata: { sizeBytes: 1200, mimeType: "text/plain" },
    created_at: t1,
    prev_hash: GENESIS_HASH,
  };
  row1.entry_hash = computeEntryHash({
    actorId: row1.actor_id,
    actorEmail: row1.actor_email,
    action: row1.action,
    documentId: row1.document_id,
    documentTitle: row1.document_title,
    targetUserId: row1.target_user_id,
    metadata: row1.metadata,
    createdAt: row1.created_at,
    prevHash: row1.prev_hash,
  });

  const t2 = "2026-12-09T10:01:00.000Z";
  const row2 = {
    seq: 2,
    actor_id: "33333333-3333-4333-8333-333333333333",
    actor_email: "bob@example.com",
    action: "DOWNLOAD",
    document_id: "22222222-2222-4222-8222-222222222222",
    document_title: "Board Deck",
    target_user_id: null,
    metadata: { permission: "download" },
    created_at: t2,
    prev_hash: row1.entry_hash,
  };
  row2.entry_hash = computeEntryHash({
    actorId: row2.actor_id,
    actorEmail: row2.actor_email,
    action: row2.action,
    documentId: row2.document_id,
    documentTitle: row2.document_title,
    targetUserId: row2.target_user_id,
    metadata: row2.metadata,
    createdAt: row2.created_at,
    prevHash: row2.prev_hash,
  });

  return [row1, row2];
}

describe("Audit Hash-Chain Tamper Detection (G5)", () => {
  beforeEach(() => {
    query.mockReset();
  });

  test("returns valid=true for an intact hash chain even when JSONB key order differs", async () => {
    const [row1, row2] = buildValidChain();
    // Simulate Postgres JSONB returning keys in a different order than inserted
    row1.metadata = { mimeType: "text/plain", sizeBytes: 1200 };

    query.mockResolvedValueOnce({ rows: [row1, row2] });

    const report = await verifyAuditChain();
    expect(report.valid).toBe(true);
    expect(report.totalEntries).toBe(2);
    expect(report.headHash).toBe(row2.entry_hash);
    expect(report.brokenAtSeq).toBeNull();
  });

  test("detects silent tampering of an existing audit entry (entry_hash_mismatch)", async () => {
    const [row1, row2] = buildValidChain();
    // Attacker with direct DB access alters DOWNLOAD to VIEW
    row2.action = "VIEW";

    query.mockResolvedValueOnce({ rows: [row1, row2] });

    const report = await verifyAuditChain();
    expect(report.valid).toBe(false);
    expect(report.brokenAtSeq).toBe(2);
    expect(report.reason).toBe("entry_hash_mismatch");
  });

  test("detects deletion of an earlier log row (prev_hash_mismatch)", async () => {
    const [, row2] = buildValidChain();
    // Attacker deletes row1; row2's prev_hash no longer matches GENESIS_HASH
    query.mockResolvedValueOnce({ rows: [row2] });

    const report = await verifyAuditChain();
    expect(report.valid).toBe(false);
    expect(report.brokenAtSeq).toBe(2);
    expect(report.reason).toBe("prev_hash_mismatch");
  });
});