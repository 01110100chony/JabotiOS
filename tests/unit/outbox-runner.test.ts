import { expect, test, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  read: vi.fn(),
  finalize: vi.fn(),
  transaction: vi.fn(),
  open: vi.fn(),
}));
vi.mock("../../src/server/platform/outbox", () => ({
  claimOutbox: mocks.claim,
  readClaimedOutbox: mocks.read,
  finalizeOutbox: mocks.finalize,
}));
vi.mock("../../src/server/db/transaction-context", () => ({
  withTransactionContext: mocks.transaction,
}));
vi.mock(
  "../../src/server/platform/invitation-protection",
  async (original) => ({
    ...(await original<
      typeof import("../../src/server/platform/invitation-protection")
    >()),
    openInvitation: mocks.open,
  }),
);
import { runOutboxBatch } from "../../src/server/platform/outbox-runner";
import { runtimePool } from "../support/outbox";
test("one finalization failure never returns before another in-flight delivery is settled", async () => {
  const pool = runtimePool("system");
  const claims = [
    { id: "one", organizationId: "tenant", token: "t1", generation: "1" },
    { id: "two", organizationId: "tenant", token: "t2", generation: "1" },
  ];
  mocks.claim.mockResolvedValue(claims);
  mocks.read.mockImplementation(async (_pool, claim) => ({
    message_type: "INVITATION_EMAIL",
    payload_version: 1,
    payload: {},
    idempotency_key: claim.id,
    attempts: 1,
    retry_limit: 8,
  }));
  mocks.open.mockReturnValue({
    invitationId: "invite",
    recipientEmail: "a@example.test",
    token: "secret",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  mocks.transaction.mockResolvedValue("SEND");
  mocks.finalize.mockImplementation(async (_pool, claim) => {
    if (claim.id === "one") throw new Error("db finalization failed");
  });
  let release: (() => void) | undefined;
  let pending = false;
  let completed = false;
  const run = runOutboxBatch(pool, async (message) => {
    if (message.idempotencyKey === "two") {
      pending = true;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
  });
  const check = expect(
    run.finally(() => {
      completed = true;
    }),
  ).rejects.toThrow("OUTBOX_FINALIZATION_FAILED");
  try {
    for (let turn = 0; turn < 10 && !pending; turn++) await Promise.resolve();
    expect(pending).toBe(true);
    expect(completed).toBe(false);
    if (!release) throw new Error("missing pending send");
    release();
    await check;
  } finally {
    await pool.end();
  }
});
