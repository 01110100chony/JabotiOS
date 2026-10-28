"use server";
import { formRedirect, recoverFormAction } from "./form-result";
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
import {
  completeChecklistItem,
  undoChecklistItem,
  recordMaterialUsage,
  voidMaterialUsage,
  completeJob,
  cancelJob,
  createReturnJob,
} from "@/server/execution/field-completion";
import { generateJobPdfRequest } from "@/server/execution/field-pdf";
import {
  reserveFieldUpload,
  finalizeFieldUpload,
  rejectFieldUpload,
  fieldObjectMetadata,
} from "@/server/execution/field-files";
import { createSupabaseServerClient } from "@/server/auth/supabase";
import { supabaseStorageProvider } from "@/server/files/storage-provider";
import type { FileMime } from "@/server/files/file-inspection";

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
    formRedirect(`${back}?error=${encodeURIComponent(code)}`);
  }
}
export async function createJobAction(form: FormData) {
  return recoverFormAction(async () => {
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
    formRedirect(`/o/${org.slug}/jobs/${r.jobId}`);
  });
}
export async function prepareJobAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      prepareJob(pool, {
        ...identity,
        jobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
        noVisitExceptionReason: field(form, "noVisitExceptionReason"),
      }),
    );
    formRedirect(back);
  });
}
export async function startJobAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      startJob(pool, {
        ...identity,
        jobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
        noVisitExceptionReason: field(form, "noVisitExceptionReason"),
      }),
    );
    formRedirect(back);
  });
}
export async function holdJobAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      holdJob(pool, {
        ...identity,
        jobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(back);
  });
}
export async function scheduleVisitAction(form: FormData) {
  return recoverFormAction(async () => {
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
        scheduledEnd: parseCivilInput(
          field(form, "scheduledEnd"),
          org.timezone,
        ),
        addressSnapshot: field(form, "addressSnapshot"),
      }),
    );
    formRedirect(back);
  });
}
export async function assignJobAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      assignJob(pool, {
        ...identity,
        jobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
        membershipId: field(form, "membershipId"),
      }),
    );
    formRedirect(back);
  });
}
export async function revokeJobAssignmentAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      revokeJobAssignment(pool, {
        ...identity,
        assignmentId: field(form, "assignmentId"),
        expectedVersion: field(form, "expectedVersion"),
      }),
    );
    formRedirect(back);
  });
}
export async function assignVisitAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      assignVisit(pool, {
        ...identity,
        visitId: field(form, "visitId"),
        membershipId: field(form, "membershipId"),
        expectedVersion: field(form, "expectedVersion"),
      }),
    );
    formRedirect(back);
  });
}
export async function revokeVisitAssignmentAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      revokeVisitAssignment(pool, {
        ...identity,
        assignmentId: field(form, "assignmentId"),
        expectedVersion: field(form, "expectedVersion"),
      }),
    );
    formRedirect(back);
  });
}
export async function instantiateChecklistAction(form: FormData) {
  return recoverFormAction(async () => {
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
    formRedirect(back);
  });
}
export async function startVisitAction(form: FormData) {
  return recoverFormAction(async () => {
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
    formRedirect(back);
  });
}
export async function completeVisitAction(form: FormData) {
  return recoverFormAction(async () => {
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
    formRedirect(back);
  });
}
export async function markNoShowAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      markNoShow(pool, {
        ...identity,
        visitId: field(form, "visitId"),
        expectedVersion: field(form, "expectedVersion"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(back);
  });
}
export async function cancelVisitAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      cancelVisit(pool, {
        ...identity,
        visitId: field(form, "visitId"),
        expectedVersion: field(form, "expectedVersion"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(back);
  });
}
export async function rescheduleVisitAction(form: FormData) {
  return recoverFormAction(async () => {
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
        scheduledEnd: parseCivilInput(
          field(form, "scheduledEnd"),
          org.timezone,
        ),
        addressSnapshot: field(form, "addressSnapshot"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(back);
  });
}
export async function convertRequestToFieldAction(form: FormData) {
  return recoverFormAction(async () => {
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
    formRedirect(`/o/${org.slug}/jobs/${r.jobId}`);
  });
}
export async function convertAcceptedQuoteToFieldAction(form: FormData) {
  return recoverFormAction(async () => {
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
    formRedirect(`/o/${org.slug}/jobs/${r.jobId}`);
  });
}
export async function completeChecklistAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form, true);
    await runFieldAction(back, () =>
      completeChecklistItem(pool, {
        ...identity,
        checklistItemId: field(form, "checklistItemId"),
        expectedVersion: field(form, "expectedVersion"),
        note: field(form, "note"),
      }),
    );
    formRedirect(back);
  });
}
export async function undoChecklistAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form, true);
    await runFieldAction(back, () =>
      undoChecklistItem(pool, {
        ...identity,
        checklistItemId: field(form, "checklistItemId"),
        expectedVersion: field(form, "expectedVersion"),
        note: field(form, "note"),
      }),
    );
    formRedirect(back);
  });
}
export async function recordMaterialAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form, true);
    await runFieldAction(back, () =>
      recordMaterialUsage(pool, {
        ...identity,
        jobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
        ...(field(form, "visitId") ? { visitId: field(form, "visitId") } : {}),
        description: field(form, "description"),
        unit: field(form, "unit"),
        quantity: field(form, "quantity"),
        quantityScale: Number(field(form, "quantityScale")),
        ...(field(form, "costMinor")
          ? { costMinor: field(form, "costMinor") }
          : {}),
      }),
    );
    formRedirect(back);
  });
}
export async function voidMaterialAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form, true);
    await runFieldAction(back, () =>
      voidMaterialUsage(pool, {
        ...identity,
        materialUsageId: field(form, "materialUsageId"),
        expectedVersion: field(form, "expectedVersion"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(back);
  });
}
export async function completeJobAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      completeJob(pool, {
        ...identity,
        jobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
        deliveryAcknowledged: form.get("deliveryAcknowledged") === "on",
        deliveryNote: field(form, "deliveryNote"),
      }),
    );
    formRedirect(back);
  });
}
export async function cancelJobAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      cancelJob(pool, {
        ...identity,
        jobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(back);
  });
}
export async function returnJobAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back, org } = await fieldActionContext(form);
    const result = await runFieldAction(back, () =>
      createReturnJob(pool, {
        ...identity,
        previousJobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(`/o/${org.slug}/jobs/${result.jobId}`);
  });
}
export async function generateJobPdfAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form);
    await runFieldAction(back, () =>
      generateJobPdfRequest(pool, {
        ...identity,
        templateVersion: "job-v2",
        jobId: field(form, "jobId"),
        expectedVersion: field(form, "expectedVersion"),
      }),
    );
    formRedirect(back);
  });
}
function fieldStorage() {
  const url = process.env.SUPABASE_URL,
    publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY,
    inspectionKey = process.env.STORAGE_ADMIN_KEY;
  if (!url || !publishableKey || !inspectionKey)
    throw Error("STORAGE_CONFIGURATION_MISSING");
  return supabaseStorageProvider({ url, publishableKey, inspectionKey });
}
function uploadError(e: unknown) {
  return e instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.message)
    ? e.message
    : "UPLOAD_FAILED";
}
export async function reserveFieldUploadAction(form: FormData) {
  const { pool, identity } = await fieldActionContext(form, true);
  try {
    const mime = field(form, "mime");
    const mimes: FileMime[] = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ];
    const declaredMime = mimes.find((m) => m === mime);
    if (!declaredMime) throw Error("INVALID_UPLOAD_RESERVATION");
    const r = await reserveFieldUpload(pool, {
      ...identity,
      jobId: field(form, "jobId"),
      ...(field(form, "visitId") ? { visitId: field(form, "visitId") } : {}),
      expectedVersion: field(form, "expectedVersion"),
      declaredMime,
      reservedBytes: field(form, "bytes"),
      purpose: "EVIDENCE",
    });
    const object = await fieldObjectMetadata(pool, {
      ...identity,
      objectId: r.entityId,
    });
    if (object.status !== "PENDING") throw Error("INVALID_OBJECT_RESERVATION");
    const supabase = await createSupabaseServerClient(),
      verified = await supabase.auth.getUser(),
      session = await supabase.auth.getSession();
    if (
      verified.error ||
      verified.data.user?.id !== identity.verifiedUserId ||
      session.error ||
      !session.data.session
    )
      throw Error("UNAUTHENTICATED");
    const url = process.env.SUPABASE_URL,
      key = process.env.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) throw Error("STORAGE_CONFIGURATION_MISSING");
    return {
      ok: true as const,
      objectId: object.id,
      version: object.version,
      url: `${new URL(url).origin}/storage/v1/object/${object.bucket}/${object.object_key}`,
      key,
      accessToken: session.data.session.access_token,
    };
  } catch (e) {
    return { ok: false as const, error: uploadError(e) };
  }
}
export async function finalizeFieldUploadAction(form: FormData) {
  const { pool, identity } = await fieldActionContext(form, true);
  try {
    await finalizeFieldUpload(
      pool,
      {
        ...identity,
        objectId: field(form, "objectId"),
        expectedVersion: field(form, "expectedVersion"),
      },
      fieldStorage(),
    );
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: uploadError(e) };
  }
}
export async function rejectFieldUploadAction(form: FormData) {
  const { pool, identity } = await fieldActionContext(form, true);
  try {
    await rejectFieldUpload(pool, {
      ...identity,
      objectId: field(form, "objectId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: "Reserva descartada pelo responsável",
    });
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: uploadError(e) };
  }
}
export async function discardFieldReservationAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await fieldActionContext(form, true);
    await runFieldAction(back, () =>
      rejectFieldUpload(pool, {
        ...identity,
        objectId: field(form, "objectId"),
        expectedVersion: field(form, "expectedVersion"),
        reason: "Reserva descartada pelo responsável",
      }),
    );
    formRedirect(back);
  });
}
