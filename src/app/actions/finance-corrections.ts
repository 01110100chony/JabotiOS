"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  requireVerifiedSession,
  assertSameOriginAction,
} from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  adjustReceivable,
  type Adjustment,
} from "@/server/finance/adjustments";
import {
  correctPaymentRecord,
  type Correction,
} from "@/server/finance/corrections";
import { requiredClientOperationId } from "./operation-id";
import { field } from "./quote-input";
export type CorrectionFormState = {
  error: string;
  ok?: boolean;
  nextOperationId?: string;
};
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
function failure(e: unknown): CorrectionFormState {
  return {
    error:
      e instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.message)
        ? e.message
        : "COMMAND_FAILED",
  };
}
export async function adjustReceivableAction(
  _previous: CorrectionFormState,
  form: FormData,
): Promise<CorrectionFormState> {
  const c = await context(form);
  try {
    const base = {
        receivableId: field(form, "receivableId"),
        currency: "BRL",
        amountMinor: field(form, "amountMinor"),
        reason: field(form, "reason"),
        evidenceReference: field(form, "evidenceReference"),
      },
      kind = field(form, "kind");
    let adjustment: Adjustment;
    if (kind === "ADJUSTMENT_REVERSAL")
      adjustment = {
        ...base,
        kind,
        originalAdjustmentId: field(form, "originalAdjustmentId"),
      };
    else if (
      kind === "DEBIT" ||
      kind === "CREDIT" ||
      kind === "CANCEL" ||
      kind === "WRITE_OFF"
    )
      adjustment = { ...base, kind };
    else throw Error("INVALID_ADJUSTMENT_KIND");
    const releaseOrigin = field(form, "releaseOrigin");
    if (releaseOrigin) {
      const [paymentId, allocationId, ...extra] = releaseOrigin.split(":");
      if (!paymentId || !allocationId || extra.length)
        throw Error("INVALID_ADJUSTMENT_RELEASE");
      adjustment.releases = [
        {
          ...base,
          kind: "RELEASE_ALLOCATION",
          paymentId,
          amountMinor: field(form, "releaseAmountMinor"),
          withdrawals: [
            { allocationId, amountMinor: field(form, "releaseAmountMinor") },
          ],
        },
      ];
    }
    await adjustReceivable(c.pool, { ...c.identity, ...adjustment });
    revalidatePath(`/o/${c.org.slug}`, "layout");
    return { error: "", ok: true, nextOperationId: randomUUID() };
  } catch (e) {
    return failure(e);
  }
}
export async function correctPaymentAction(
  _previous: CorrectionFormState,
  form: FormData,
): Promise<CorrectionFormState> {
  const c = await context(form);
  try {
    const base = {
        paymentId: field(form, "paymentId"),
        currency: "BRL",
        amountMinor: field(form, "amountMinor"),
        reason: field(form, "reason"),
        evidenceReference: field(form, "evidenceReference"),
      },
      kind = field(form, "kind"),
      withdrawals = [
        {
          allocationId: field(form, "allocationId"),
          amountMinor: base.amountMinor,
        },
      ],
      target = field(form, "destinationReceivableId"),
      allocations = target
        ? [
            {
              receivableId: target,
              amountMinor:
                kind === "VOID_DUPLICATE"
                  ? field(form, "allocationAmountMinor")
                  : base.amountMinor,
              thirdPartyReason: field(form, "thirdPartyReason"),
              thirdPartyEvidence: field(form, "thirdPartyEvidence"),
            },
          ]
        : [];
    let correction: Correction;
    if (kind === "REALLOCATE")
      correction = { ...base, kind, withdrawals, allocations };
    else if (kind === "RELEASE_ALLOCATION")
      correction = { ...base, kind, withdrawals };
    else if (kind === "VOID_DUPLICATE")
      correction = {
        ...base,
        kind,
        canonicalPaymentId: field(form, "canonicalPaymentId"),
        allocations,
      };
    else throw Error("INVALID_CORRECTION_KIND");
    await correctPaymentRecord(c.pool, { ...c.identity, ...correction });
    revalidatePath(`/o/${c.org.slug}`, "layout");
    return { error: "", ok: true, nextOperationId: randomUUID() };
  } catch (e) {
    return failure(e);
  }
}
