import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import {
  financeCommand,
  financeId,
  financeText,
  positiveMoney,
  type FinanceIdentity,
  type FinanceAudit,
} from "./receivables";
import { readDebtBalance } from "./payments";
import {
  normalizeCorrection,
  lockCorrectionScope,
  applyCorrection,
  type Correction,
} from "./corrections";

export type Adjustment = {
  receivableId: string;
  currency: string;
  amountMinor: string;
  reason: string;
  evidenceReference: string;
  releases?: Extract<Correction, { kind: "RELEASE_ALLOCATION" }>[];
} & (
  | { kind: "DEBIT" | "CREDIT" | "CANCEL" | "WRITE_OFF" }
  | { kind: "ADJUSTMENT_REVERSAL"; originalAdjustmentId: string }
);
async function adjust(
  pool: Pool,
  input: FinanceIdentity & Adjustment,
  name: string,
) {
  if (
    !["DEBIT", "CREDIT", "CANCEL", "WRITE_OFF", "ADJUSTMENT_REVERSAL"].includes(
      input.kind,
    )
  )
    throw new DomainCommandError("INVALID_ADJUSTMENT_KIND");
  const i = {
    receivableId: financeId(input.receivableId),
    currency: input.currency,
    amountMinor: positiveMoney(input.amountMinor, input.currency),
    reason: financeText(input.reason),
    evidenceReference: financeText(input.evidenceReference, 512),
    kind: input.kind,
    originalAdjustmentId:
      input.kind === "ADJUSTMENT_REVERSAL"
        ? financeId(input.originalAdjustmentId)
        : null,
  };
  if (
    !Array.isArray(input.releases ?? []) ||
    (input.releases?.length ?? 0) > 100
  )
    throw new DomainCommandError("FINANCIAL_SCOPE_LIMIT");
  const releases = (input.releases ?? []).map(normalizeCorrection);
  return financeCommand(pool, input, name, { ...i, releases }, async (c) => {
    await lockCorrectionScope(
      c,
      releases,
      [i.receivableId],
      i.originalAdjustmentId ? [i.originalAdjustmentId] : [],
    );
    const initial = await readDebtBalance(c, i.receivableId);
    if (initial.currency !== i.currency)
      throw new DomainCommandError("CURRENCY_MISMATCH");
    const events: FinanceAudit[] = [],
      ids: string[] = [];
    for (const release of releases) {
      if (release.kind !== "RELEASE_ALLOCATION")
        throw new DomainCommandError("INVALID_CORRECTION_KIND");
      // The composite may release only the obligation explicitly being adjusted.
      const selected = (
        await c.query<{ id: string }>(
          "SELECT id FROM app.payment_allocations WHERE payment_id=$1 AND receivable_id=$2 AND id=ANY($3::uuid[])",
          [
            release.paymentId,
            i.receivableId,
            release.withdrawals.map((w) => w.allocationId),
          ],
        )
      ).rows;
      if (selected.length !== release.withdrawals.length)
        throw new DomainCommandError("INVALID_ADJUSTMENT_RELEASE");
      const r = await applyCorrection(c, input, release);
      ids.push(r.id, ...r.ids);
      events.push(...r.events);
    }
    const before = await readDebtBalance(c, i.receivableId),
      amount = BigInt(i.amountMinor),
      now = (
        await c.query<{ now: string }>("SELECT statement_timestamp()::text now")
      ).rows[0]?.now;
    if (!now) throw new DomainCommandError("CLOCK_UNAVAILABLE");
    if (i.kind === "ADJUSTMENT_REVERSAL") {
      const original = (
        await c.query<{
          kind: string;
          remaining: string;
          effective_at: string;
        }>(
          "SELECT a.kind,a.effective_at::text,(a.amount_minor-coalesce((SELECT sum(v.amount_minor) FROM app.receivable_adjustments v WHERE v.original_adjustment_id=a.id),0))::text remaining FROM app.receivable_adjustments a WHERE a.id=$1 AND a.receivable_id=$2 AND a.currency=$3",
          [i.originalAdjustmentId, i.receivableId, i.currency],
        )
      ).rows[0];
      if (
        !original ||
        original.kind === "ADJUSTMENT_REVERSAL" ||
        amount > BigInt(original.remaining)
      )
        throw new DomainCommandError("ADJUSTMENT_ORIGIN_LIMIT");
      if (
        original.kind === "DEBIT" &&
        amount > BigInt(before.raw_outstanding_minor)
      )
        throw new DomainCommandError("EXCEEDS_OUTSTANDING");
    } else if (i.kind !== "DEBIT") {
      if (amount > BigInt(before.raw_outstanding_minor))
        throw new DomainCommandError("EXCEEDS_OUTSTANDING");
      if (
        i.kind === "CANCEL" &&
        amount !== BigInt(before.raw_outstanding_minor)
      )
        throw new DomainCommandError("CANCEL_REQUIRES_FULL_OUTSTANDING");
    }
    const id = randomUUID();
    await c.query(
      "INSERT INTO app.receivable_adjustments(id,organization_id,provenance_source,correlation_id,client_operation_id,receivable_id,currency,amount_minor,effective_at,kind,original_adjustment_id,reason,evidence_reference) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
      [
        id,
        input.organizationId,
        input.correlationId,
        input.clientOperationId,
        i.receivableId,
        i.currency,
        i.amountMinor,
        now,
        i.kind,
        i.originalAdjustmentId,
        i.reason,
        i.evidenceReference,
      ],
    );
    const after = await readDebtBalance(c, i.receivableId);
    events.push({
      entityId: id,
      kind: "RECEIVABLE_ADJUSTMENT",
      event: i.kind,
      before: { outstandingMinor: before.outstanding_minor },
      after: {
        receivableId: i.receivableId,
        amountMinor: i.amountMinor,
        currency: i.currency,
        originalAdjustmentId: i.originalAdjustmentId,
        evidenceReference: i.evidenceReference,
        outstandingMinor: after.outstanding_minor,
      },
      reason: i.reason,
    });
    return {
      entityId: id,
      kind: "RECEIVABLE_ADJUSTMENT",
      event: i.kind,
      after: { receivableId: i.receivableId },
      additionalIds: ids,
      auditEvents: events,
    };
  });
}
export const adjustReceivable = (p: Pool, i: FinanceIdentity & Adjustment) =>
  adjust(p, i, "AdjustReceivable");
type Base = Omit<Adjustment, "kind" | "originalAdjustmentId">;
export const debitAdjustment = (p: Pool, i: FinanceIdentity & Base) =>
  adjust(p, { ...i, kind: "DEBIT" }, "DebitAdjustment");
export const creditAdjustment = (p: Pool, i: FinanceIdentity & Base) =>
  adjust(p, { ...i, kind: "CREDIT" }, "CreditAdjustment");
export const cancelReceivable = (p: Pool, i: FinanceIdentity & Base) =>
  adjust(p, { ...i, kind: "CANCEL" }, "CancelReceivable");
export const writeOffReceivable = (p: Pool, i: FinanceIdentity & Base) =>
  adjust(p, { ...i, kind: "WRITE_OFF" }, "WriteOffReceivable");
export const reverseAdjustment = (
  p: Pool,
  i: FinanceIdentity & Base & { originalAdjustmentId: string },
) => adjust(p, { ...i, kind: "ADJUSTMENT_REVERSAL" }, "ReverseAdjustment");
