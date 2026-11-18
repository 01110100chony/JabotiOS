import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import {
  correctionPool,
  financeFixture,
  financeIdentity as identity,
  obligation,
  pay,
  proof,
} from "../support/corrections";
import { analyticsReport } from "../../src/server/analytics/report";
import type { MetricId } from "../../src/server/analytics/model";
import {
  writeOffReceivable,
  reverseAdjustment,
  creditAdjustment,
  cancelReceivable,
} from "../../src/server/finance/adjustments";
import {
  reversePayment,
  restorePayment,
} from "../../src/server/finance/payment-effects";
import { voidDuplicatePayment } from "../../src/server/finance/corrections";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  seedAnalytics,
  common,
  commonColumns,
  literal,
} from "../support/analytics";
const pool = correctionPool();
afterAll(() => pool.end());
async function report(
  f: Awaited<ReturnType<typeof financeFixture>>,
  ids?: readonly MetricId[],
) {
  return analyticsReport(pool, {
    ...identity(f),
    group: "finance",
    ...(ids ? { metricIds: ids } : {}),
  });
}
function get(r: Awaited<ReturnType<typeof analyticsReport>>, id: MetricId) {
  const m = r.metrics.find((m) => m.id === id);
  if (!m) throw Error(id);
  return m;
}
test("MC-001 principal10000 CREDIT2000 WRITE_OFF1000 gives billed8000, components remain separate", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f);
  await creditAdjustment(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "2000",
  });
  await writeOffReceivable(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "1000",
  });
  expect(get(await report(f), "MC-001")).toMatchObject({
    value: "8000",
    components: { principal: "10000", credits: "2000" },
  });
  seedAnalytics(
    f,
    `UPDATE app.receivables SET issued_at='2026-08-01T00:00:00Z' WHERE id=${literal(d)};`,
  );
  await cancelReceivable(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "7000",
  });
  expect(get(await report(f), "MC-001").value).toBe("-9000");
});
test("MC-003 MC-004 MC-005 refund3000 restoration1000 fee300 are separate facts and fee head supersedes", async () => {
  const f = await financeFixture(pool),
    p = await pay(pool, f),
    fee = randomUUID();
  seedAnalytics(
    f,
    `INSERT INTO app.payment_observations(${commonColumns},payment_id,kind,observed_at,effective_at,fee_minor,evidence_reference) VALUES(${common(f, fee)},${literal(p.paymentId)},'FEE_KNOWN',now(),now(),300,'known-fee');`,
  );
  const rev = await reversePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    amountMinor: "3000",
    kind: "REFUND",
    withdrawals: [],
  });
  let r = await report(f);
  expect(get(r, "MC-003")).toMatchObject({
    value: "3000",
    components: { gross_reversals: "3000", restorations: "0", refund: "3000" },
  });
  expect(get(r, "MC-004").value).toBe("7000");
  expect(get(r, "MC-005")).toMatchObject({
    value: "6700",
    components: {
      known_subtotal: "6700",
      coverage_count: "1",
      cohort_count: "1",
    },
  });
  await restorePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    reversalId: rev.entityId,
    amountMinor: "1000",
  });
  r = await report(f);
  expect(get(r, "MC-003")).toMatchObject({
    value: "2000",
    components: { gross_reversals: "3000", restorations: "1000" },
  });
  expect(get(r, "MC-004").value).toBe("8000");
  seedAnalytics(
    f,
    `INSERT INTO app.payment_observations(${commonColumns},payment_id,kind,observed_at,effective_at,fee_minor,evidence_reference,supersedes_id) VALUES(${common(f, randomUUID())},${literal(p.paymentId)},'FEE_KNOWN',now(),now(),250,'corrected-fee',${literal(fee)});`,
  );
  expect(get(await report(f), "MC-005").value).toBe("7750");
});
test("MC-005 missing fee is not zero: known2000 explicit fee0 plus unknown10000 gives coverage1/2", async () => {
  const f = await financeFixture(pool),
    p = await pay(pool, f, "2000");
  await pay(pool, f);
  seedAnalytics(
    f,
    `INSERT INTO app.payment_observations(${commonColumns},payment_id,kind,observed_at,effective_at,fee_minor,evidence_reference) VALUES(${common(f, randomUUID())},${literal(p.paymentId)},'FEE_KNOWN',now(),now(),0,'explicit-zero');`,
  );
  expect(get(await report(f), "MC-005")).toMatchObject({
    value: null,
    components: {
      coverage_count: "1",
      cohort_count: "2",
      coverage_amount: "2000",
      cohort_amount: "12000",
      known_subtotal: "2000",
    },
  });
});
test("MC-006 payment7000 writeoff1000 leaves2000; refund3000 reopens5000; restoration does not reallocate", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "7000", [{ receivableId: d, amountMinor: "7000" }]),
    a = p.allocationIds[0];
  if (!a) throw Error("fixture");
  await writeOffReceivable(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "1000",
  });
  expect(get(await report(f), "MC-006").value).toBe("2000");
  const rev = await reversePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    amountMinor: "3000",
    kind: "REFUND",
    withdrawals: [{ allocationId: a, amountMinor: "3000" }],
  });
  expect(get(await report(f), "MC-006").value).toBe("5000");
  await restorePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    reversalId: rev.entityId,
    amountMinor: "3000",
  });
  expect(get(await report(f), "MC-006").value).toBe("5000");
});
test("MC-007 São Paulo midnight inclusive T distinguishes due today from overdue", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f);
  seedAnalytics(
    f,
    `UPDATE app.receivables SET issued_at='2026-09-01T00:00:00Z',due_date='2026-09-15' WHERE id=${literal(d)};`,
  );
  const opts = {
    ...identity(f),
    group: "finance" as const,
    start: "2026-09-01",
    end: "2026-10-01",
  };
  expect(
    get(
      await analyticsReport(pool, {
        ...opts,
        snapshotAt: "2026-09-16T02:30:00Z",
      }),
      "MC-007",
    ).value,
  ).toBe("0");
  expect(
    get(
      await analyticsReport(pool, {
        ...opts,
        snapshotAt: "2026-09-16T03:00:00Z",
      }),
      "MC-007",
    ).value,
  ).toBe("10000");
});
test("MC-008 writeoff2500 reversal500 gives2000 and never adds received", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    w = await writeOffReceivable(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "2500",
    });
  await reverseAdjustment(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "500",
    originalAdjustmentId: w.entityId,
  });
  const r = await report(f);
  expect(get(r, "MC-008")).toMatchObject({
    value: "2000",
    components: { gross_writeoff: "2500", reversals: "500" },
  });
  expect(get(r, "MC-002").value).toBe("0");
});
test("MC-002 historical K and restated duplicate correction differ from T snapshot with explicit bridge", async () => {
  const f = await financeFixture(pool),
    canonical = await pay(pool, f),
    duplicate = await pay(pool, f);
  const v = await voidDuplicatePayment(pool, {
    ...identity(f),
    ...proof,
    kind: "VOID_DUPLICATE",
    amountMinor: "10000",
    paymentId: duplicate.paymentId,
    canonicalPaymentId: canonical.paymentId,
  });
  seedAnalytics(
    f,
    `UPDATE app.payments SET created_at='2026-08-01T00:00:00Z',confirmed_at='2026-08-10T10:00:00Z' WHERE id IN(${literal(canonical.paymentId)},${literal(duplicate.paymentId)});UPDATE app.financial_corrections SET created_at='2026-09-10T10:00:00Z',effective_at='2026-09-10T10:00:00Z' WHERE id=${literal(v.entityId)};`,
  );
  const options = {
    ...identity(f),
    group: "finance" as const,
    start: "2026-08-01",
    end: "2026-09-01",
    snapshotAt: "2026-08-31T23:00:00Z",
  };
  expect(
    get(
      await analyticsReport(pool, {
        ...options,
        knowledgeAt: "2026-08-31T23:00:00Z",
      }),
      "MC-002",
    ).value,
  ).toBe("20000");
  const restated = await analyticsReport(pool, options);
  expect(get(restated, "MC-002")).toMatchObject({
    value: "10000",
    components: { nonmonetary_correction_bridge: "10000" },
  });
  const unrelated = await analyticsReport(pool, {
    ...options,
    start: "2026-07-01",
    end: "2026-08-01",
    snapshotAt: "2026-07-31T23:00:00Z",
  });
  expect(get(unrelated, "MC-002")).toMatchObject({
    value: "0",
    components: { nonmonetary_correction_bridge: "0" },
  });
});
test("MC-005 historical fee head uses only observations created AND observed by K", async () => {
  const f = await financeFixture(pool),
    p = await pay(pool, f),
    root = randomUUID();
  seedAnalytics(
    f,
    `UPDATE app.payments SET created_at='2026-08-01T00:00:00Z',confirmed_at='2026-08-10T10:00:00Z' WHERE id=${literal(p.paymentId)};
 INSERT INTO app.payment_observations(${commonColumns},payment_id,kind,observed_at,effective_at,fee_minor,evidence_reference) VALUES(${common(f, root)},${literal(p.paymentId)},'FEE_KNOWN','2026-08-12','2026-08-12',300,'fee-root');
 INSERT INTO app.payment_observations(${commonColumns},payment_id,kind,observed_at,effective_at,fee_minor,evidence_reference,supersedes_id) VALUES(${common(f, randomUUID(), "2026-09-10T00:00:00Z")},${literal(p.paymentId)},'FEE_KNOWN','2026-09-10','2026-09-10',250,'fee-head',${literal(root)});`,
  );
  const opts = {
    ...identity(f),
    group: "finance" as const,
    start: "2026-08-01",
    end: "2026-09-01",
  };
  expect(
    get(
      await analyticsReport(pool, {
        ...opts,
        knowledgeAt: "2026-08-31T23:00:00Z",
      }),
      "MC-005",
    ).value,
  ).toBe("9700");
  expect(get(await analyticsReport(pool, opts), "MC-005").value).toBe("9750");
});
test("MC-027 MC-028 debtor and third-party payer retain separate identities", async () => {
  const f = await financeFixture(pool),
    other = (
      await createCustomer(pool, {
        ...identity(f),
        displayName: "Devedor",
        kind: "PERSON",
      })
    ).entityId;
  const d = await obligation(pool, { ...f, customerId: other });
  await pay(pool, f, "10000", [
    {
      receivableId: d,
      amountMinor: "10000",
      thirdPartyReason: "Pagamento autorizado pelo terceiro",
      thirdPartyEvidence: "comprovante-autorizacao",
    },
  ]);
  const r = await report(f, ["MC-027", "MC-028"]);
  expect(
    get(r, "MC-027").rows.find((r) => r.customer_id === other)?.amount,
  ).toBe("10000");
  expect(
    get(r, "MC-028").rows.find((r) => r.customer_id === f.customerId)?.amount,
  ).toBe("10000");
  expect(
    get(r, "MC-028").rows.find((r) => r.customer_id === other)?.amount,
  ).toBe("0");
});
