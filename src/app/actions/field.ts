"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  createJob,
  prepareJob,
  assignJob,
  revokeJobAssignment,
  assignVisit,
  revokeVisitAssignment,
  instantiateChecklist,
  scheduleVisit,
} from "@/server/execution/field-commands";
import {
  startJob,
  holdJob,
  startVisit,
  completeVisit,
  markNoShow,
  cancelVisit,
  rescheduleVisit,
  convertRequestToField,
  convertAcceptedQuoteToField,
} from "@/server/execution/field-lifecycle";
import { requiredClientOperationId } from "./operation-id";
import { field, parseCivilInput } from "./quote-input";

async function fieldActionContext(form: FormData, worker = false) {
  await assertSameOriginAction();
  const session = await requireVerifiedSession(),
    pool = getApplicationPool(),
    slug = field(form, "slug"),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (!worker && org.role === "WORKER")
    redirect(`/o/${org.slug}/jobs?error=FORBIDDEN`);
  const back = field(form, "jobId")
    ? `/o/${org.slug}/jobs/${encodeURIComponent(field(form, "jobId"))}`
    : `/o/${org.slug}/jobs`;
  return {
    pool,
    org,
    back,
    identity: {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId: requiredClientOperationId(form, back),
      correlationId: randomUUID(),
    },
  };
}
async function runFieldAction<T>(
  back: string,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (e) {
    const code =
      e instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.message)
        ? e.message
        : "COMMAND_FAILED";
    redirect(`${back}?error=${encodeURIComponent(code)}`);
  }
}
export async function createJobAction(form: FormData) {
  const { pool, org, identity, back } = await fieldActionContext(form);
  const r = await runFieldAction(back, () =>
    createJob(pool, {
      ...identity,
      customerId: field(form, "customerId"),
      title: field(form, "title"),
      description: field(form, "description"),
      addressSnapshot: field(form, "addressSnapshot"),
      evidenceRequiredCount: Number(
        field(form, "evidenceRequiredCount") || "0",
      ),
    }),
  );
  redirect(`/o/${org.slug}/jobs/${r.jobId}`);
}
export async function prepareJobAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    prepareJob(pool, {
      ...identity,
      jobId: field(form, "jobId"),
      expectedVersion: field(form, "expectedVersion"),
      noVisitExceptionReason: field(form, "noVisitExceptionReason"),
    }),
  );
  redirect(back);
}
export async function startJobAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    startJob(pool, {
      ...identity,
      jobId: field(form, "jobId"),
      expectedVersion: field(form, "expectedVersion"),
      noVisitExceptionReason: field(form, "noVisitExceptionReason"),
    }),
  );
  redirect(back);
}
export async function holdJobAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    holdJob(pool, {
      ...identity,
      jobId: field(form, "jobId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: field(form, "reason"),
    }),
  );
  redirect(back);
}
export async function scheduleVisitAction(form: FormData) {
  const { pool, org, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    scheduleVisit(pool, {
      ...identity,
      jobId: field(form, "jobId"),
      expectedVersion: field(form, "expectedVersion"),
      scheduledStart: parseCivilInput(
        field(form, "scheduledStart"),
        org.timezone,
      ),
      scheduledEnd: parseCivilInput(field(form, "scheduledEnd"), org.timezone),
      addressSnapshot: field(form, "addressSnapshot"),
    }),
  );
  redirect(back);
}
export async function assignJobAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    assignJob(pool, {
      ...identity,
      jobId: field(form, "jobId"),
      expectedVersion: field(form, "expectedVersion"),
      membershipId: field(form, "membershipId"),
    }),
  );
  redirect(back);
}
export async function revokeJobAssignmentAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    revokeJobAssignment(pool, {
      ...identity,
      assignmentId: field(form, "assignmentId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
  redirect(back);
}
export async function assignVisitAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    assignVisit(pool, {
      ...identity,
      visitId: field(form, "visitId"),
      membershipId: field(form, "membershipId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
  redirect(back);
}
export async function revokeVisitAssignmentAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    revokeVisitAssignment(pool, {
      ...identity,
      assignmentId: field(form, "assignmentId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
  redirect(back);
}
export async function instantiateChecklistAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    instantiateChecklist(pool, {
      ...identity,
      jobId: field(form, "jobId"),
      expectedVersion: field(form, "expectedVersion"),
      templateVersion: "manual-v1",
      items: [
        {
          position: Number(field(form, "position")),
          label: field(form, "label"),
          required: form.get("required") === "on",
          ...(field(form, "visitId")
            ? { visitId: field(form, "visitId") }
            : {}),
        },
      ],
    }),
  );
  redirect(back);
}
export async function startVisitAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form, true);
  await runFieldAction(back, () =>
    startVisit(pool, {
      ...identity,
      visitId: field(form, "visitId"),
      expectedVersion: field(form, "expectedVersion"),
      ...(form.has("operationalNote")
        ? { operationalNote: field(form, "operationalNote") }
        : {}),
    }),
  );
  redirect(back);
}
export async function completeVisitAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form, true);
  await runFieldAction(back, () =>
    completeVisit(pool, {
      ...identity,
      visitId: field(form, "visitId"),
      expectedVersion: field(form, "expectedVersion"),
      outcomeNote: field(form, "outcomeNote"),
      ...(form.has("operationalNote")
        ? { operationalNote: field(form, "operationalNote") }
        : {}),
    }),
  );
  redirect(back);
}
export async function markNoShowAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    markNoShow(pool, {
      ...identity,
      visitId: field(form, "visitId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: field(form, "reason"),
    }),
  );
  redirect(back);
}
export async function cancelVisitAction(form: FormData) {
  const { pool, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    cancelVisit(pool, {
      ...identity,
      visitId: field(form, "visitId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: field(form, "reason"),
    }),
  );
  redirect(back);
}
export async function rescheduleVisitAction(form: FormData) {
  const { pool, org, identity, back } = await fieldActionContext(form);
  await runFieldAction(back, () =>
    rescheduleVisit(pool, {
      ...identity,
      visitId: field(form, "visitId"),
      expectedVersion: field(form, "expectedVersion"),
      scheduledStart: parseCivilInput(
        field(form, "scheduledStart"),
        org.timezone,
      ),
      scheduledEnd: parseCivilInput(field(form, "scheduledEnd"), org.timezone),
      addressSnapshot: field(form, "addressSnapshot"),
      reason: field(form, "reason"),
    }),
  );
  redirect(back);
}
export async function convertRequestToFieldAction(form: FormData) {
  const { pool, org, identity, back } = await fieldActionContext(form);
  const r = await runFieldAction(back, () =>
    convertRequestToField(pool, {
      ...identity,
      requestId: field(form, "requestId"),
      expectedVersion: field(form, "expectedVersion"),
      ...(field(form, "customerId")
        ? { customerId: field(form, "customerId") }
        : {}),
      title: field(form, "title"),
      addressSnapshot: field(form, "addressSnapshot"),
    }),
  );
  redirect(`/o/${org.slug}/jobs/${r.jobId}`);
}
export async function convertAcceptedQuoteToFieldAction(form: FormData) {
  const { pool, org, identity, back } = await fieldActionContext(form);
  const r = await runFieldAction(back, () =>
    convertAcceptedQuoteToField(pool, {
      ...identity,
      acceptanceId: field(form, "acceptanceId"),
      expectedVersion: field(form, "expectedVersion"),
      ...(field(form, "title") ? { title: field(form, "title") } : {}),
      ...(field(form, "description")
        ? { description: field(form, "description") }
        : {}),
    }),
  );
  redirect(`/o/${org.slug}/jobs/${r.jobId}`);
}
