"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  requireVerifiedSession,
  assertSameOriginAction,
} from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  recordEffectiveReversal,
  restorePayment,
} from "@/server/finance/payment-effects";
import { requiredClientOperationId } from "./operation-id";
import { field } from "./quote-input";
import type { CorrectionFormState } from "./finance-corrections";
async function context(form: FormData) {
  await assertSameOriginAction();
  const session = await requireVerifiedSession(),
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(
      pool,
      session.userId,
      field(form, "slug"),
    );
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  return {
    pool,
    org,
    identity: {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId: requiredClientOperationId(
        form,
        `/o/${org.slug}/payments`,
      ),
      correlationId: randomUUID(),
    },
  };
}
function payload(form: FormData) {
  const time = field(form, "effectiveAt");
  if (time && !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/u.test(time))
    throw Error("INVALID_EFFECTIVE_DATE");
  return {
    paymentId: field(form, "paymentId"),
    currency: "BRL",
    amountMinor: field(form, "amountMinor"),
    reason: field(form, "reason"),
    evidenceReference: field(form, "evidenceReference"),
    ...(time ? { effectiveAt: `${time}:00Z` } : {}),
  };
}
function failure(e: unknown) {
  return {
    error:
      e instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.message)
        ? e.message
        : "COMMAND_FAILED",
  };
}
export async function recordEffectiveReversalAction(
  _state: CorrectionFormState,
  form: FormData,
): Promise<CorrectionFormState> {
  const c = await context(form);
  try {
    const kind = field(form, "kind");
    if (
      kind !== "REFUND" &&
      kind !== "CHARGEBACK" &&
      kind !== "PRINCIPAL_REVERSAL"
    )
      throw Error("INVALID_REVERSAL_KIND");
    const withdrawals = form.getAll("withdrawalId").map((id) => {
      if (typeof id !== "string") throw Error("INVALID_WITHDRAWALS");
      return {
        allocationId: id,
        amountMinor: field(form, `withdrawalAmount:${id}`),
      };
    });
    await recordEffectiveReversal(c.pool, {
      ...c.identity,
      ...payload(form),
      kind,
      withdrawals,
    });
    revalidatePath(`/o/${c.org.slug}`, "layout");
    return { error: "", ok: true, nextOperationId: randomUUID() };
  } catch (e) {
    return failure(e);
  }
}
export async function restorePaymentAction(
  _state: CorrectionFormState,
  form: FormData,
): Promise<CorrectionFormState> {
  const c = await context(form);
  try {
    await restorePayment(c.pool, {
      ...c.identity,
      ...payload(form),
      reversalId: field(form, "reversalId"),
    });
    revalidatePath(`/o/${c.org.slug}`, "layout");
    return { error: "", ok: true, nextOperationId: randomUUID() };
  } catch (e) {
    return failure(e);
  }
}
