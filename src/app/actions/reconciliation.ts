"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { rejectInvalidEvidence } from "@/server/finance/reconciliation";
import { replayInbox } from "@/server/platform/inbox";
import { field } from "./quote-input";
import { requiredClientOperationId } from "./operation-id";

type ReconciliationActionResult = {
  error: string;
  nextOperationId?: string;
  redirectTo?: string;
};

async function context(form: FormData, ownerOnly = false) {
  await assertSameOriginAction();
  const session = await requireVerifiedSession();
  const pool = getApplicationPool();
  const org = await resolveOrganizationBySlug(
    pool,
    session.userId,
    field(form, "slug"),
  );
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  if (ownerOnly && org.role !== "OWNER")
    redirect(`/o/${org.slug}?error=owner_required`);
  const base = `/o/${org.slug}/reconciliation`;
  return {
    pool,
    base,
    identity: {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId: requiredClientOperationId(form, base),
      correlationId: randomUUID(),
    },
  };
}

function validateFields(form: FormData, allowed: readonly string[]) {
  for (const [name, value] of form.entries()) {
    if (name.startsWith("$ACTION_")) continue;
    if (
      !allowed.includes(name) ||
      typeof value !== "string" ||
      form.getAll(name).length !== 1
    )
      throw Error("INVALID_FORM_PAYLOAD");
  }
  if (!/^[1-9][0-9]{0,18}$/u.test(field(form, "expectedVersion")))
    throw Error("INVALID_VERSION");
}

function failure(error: unknown): ReconciliationActionResult {
  return {
    error:
      error instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(error.message)
        ? error.message
        : "COMMAND_FAILED",
  };
}

export async function rejectInvalidEvidenceAction(
  form: FormData,
): Promise<ReconciliationActionResult> {
  const c = await context(form);
  try {
    validateFields(form, [
      "slug",
      "clientOperationId",
      "caseId",
      "expectedVersion",
      "evidenceReference",
      "resolutionNote",
    ]);
    await rejectInvalidEvidence(c.pool, {
      ...c.identity,
      caseId: field(form, "caseId"),
      expectedVersion: field(form, "expectedVersion"),
      evidenceReference: field(form, "evidenceReference"),
      resolutionNote: field(form, "resolutionNote"),
    });
    revalidatePath(c.base);
    return {
      error: "",
      nextOperationId: randomUUID(),
      redirectTo: `${c.base}?result=rejected`,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function replayInboxAction(
  form: FormData,
): Promise<ReconciliationActionResult> {
  const c = await context(form, true);
  try {
    validateFields(form, [
      "slug",
      "clientOperationId",
      "inboxId",
      "expectedVersion",
      "reason",
    ]);
    await replayInbox(c.pool, {
      ...c.identity,
      inboxId: field(form, "inboxId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: field(form, "reason"),
    });
    revalidatePath(c.base);
    return {
      error: "",
      nextOperationId: randomUUID(),
      redirectTo: `${c.base}?result=replayed`,
    };
  } catch (error) {
    return failure(error);
  }
}
