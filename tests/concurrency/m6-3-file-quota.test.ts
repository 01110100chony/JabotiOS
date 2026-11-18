import sharp from "sharp";
import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { fieldFixture, fieldIdentity } from "../support/field";
import { runTestSql } from "../support/postgres";
import { setAdministrativeAccess } from "../../src/server/access/organization-commands";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import {
  reserveFieldUpload,
  finalizeFieldUpload,
} from "../../src/server/execution/field-files";
import { prepareJob } from "../../src/server/execution/field-commands";
import {
  startJob,
  startVisit,
} from "../../src/server/execution/field-lifecycle";
const user = runtimePool("user"),
  system = runtimePool("system");
afterAll(async () => {
  await Promise.all([user.end(), system.end()]);
});
test("ordinary evidence finalization rechecks changed tenant quota and rolls back receipt/audit before exact retry", async () => {
  const f = await fieldFixture(user),
    bytes = await sharp({
      create: { width: 8, height: 8, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
  const o = await reserveFieldUpload(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "1",
    declaredMime: "image/png",
    reservedBytes: String(bytes.length),
    purpose: "EVIDENCE",
  });
  const quota = runTestSql(
    `SELECT object_quota_bytes FROM app.organizations WHERE id='${f.organizationId}'`,
  );
  const admin = (expectedVersion: string, objectQuotaBytes: string) =>
    setAdministrativeAccess(system, {
      ...fieldIdentity(f),
      expectedVersion,
      planLabel: "TEST",
      memberLimit: 10,
      accessState: "ENABLED",
      objectQuotaBytes,
      reason: "Quota changed during external inspection",
    });
  const input = {
    ...fieldIdentity(f),
    objectId: o.entityId,
    expectedVersion: "1",
  };
  let inspected = false;
  const storage = {
    async inspectBytes() {
      if (!inspected) {
        await admin("1", "1");
        inspected = true;
      }
      return bytes;
    },
    async upload() {},
    async signDownload() {
      return "unused";
    },
  };
  await expect(finalizeFieldUpload(user, input, storage)).rejects.toThrow(
    "OBJECT_QUOTA_EXCEEDED",
  );
  expect(
    runTestSql(
      `SELECT status FROM app.stored_objects WHERE id='${o.entityId}'`,
    ),
  ).toBe("PENDING");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("0");
  await admin("2", quota);
  await finalizeFieldUpload(user, input, storage);
  expect(
    runTestSql(
      `SELECT status FROM app.stored_objects WHERE id='${o.entityId}'`,
    ),
  ).toBe("READY");
});
test("actual runtime CancelJob context cannot fabricate completion of an in-progress visit through SQL", async () => {
  const f = await fieldFixture(user);
  await prepareJob(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "1",
  });
  await startJob(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "2",
  });
  await startVisit(user, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    expectedVersion: "1",
  });
  await expect(
    withTransactionContext(
      user,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "CancelJob",
      },
      async (c) => {
        await c.query(
          "UPDATE app.visits SET status='COMPLETED',completed_at=now(),closed_at=now(),version=version+1 WHERE id=$1",
          [f.visitId],
        );
      },
    ),
  ).rejects.toThrow("INVALID_VISIT_TRANSITION");
  expect(
    runTestSql(`SELECT status FROM app.visits WHERE id='${f.visitId}'`),
  ).toBe("IN_PROGRESS");
});
