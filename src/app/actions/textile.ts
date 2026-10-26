"use server";
import { finishFormAction } from "./form-result";
import { textileCorrectionReview } from "@/server/execution/textile-readiness";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  createProductionOrder,
  addProductionItem,
  editDraftProductionItem,
  releaseProductionOrder,
  assignOperation,
  type TextileResult,
} from "@/server/execution/textile-commands";
import {
  startProductionOrder,
  holdProductionOrder,
  startOperation,
  completeOperation,
  skipOperation,
} from "@/server/execution/textile-lifecycle";
import {
  recordQuantity,
  type ProcessingKind,
} from "@/server/execution/textile-quantity";
import {
  reduceScope,
  recordFinalLoss,
  recordDelivery,
  compensateQuantity,
  markReadyForDelivery,
  deliverOrder,
  cancelProductionOrder,
} from "@/server/execution/textile-delivery";
import {
  convertRequestToTextile,
  convertAcceptedQuoteToTextile,
} from "@/server/execution/textile-conversion";
import {
  quantityHistory,
  quantityEventsByIds,
  assignedOperations,
} from "@/server/execution/textile-queries";
import {
  reserveTextileUpload,
  finalizeTextileUpload,
  rejectTextileUpload,
  textileObjectMetadata,
} from "@/server/execution/textile-files";
import { supabaseStorageProvider } from "@/server/files/storage-provider";
import { createSupabaseServerClient } from "@/server/auth/supabase";
import type { FileMime } from "@/server/files/file-inspection";
import { requiredClientOperationId } from "./operation-id";
import { field } from "./quote-input";
async function context(form: FormData, worker = false) {
  await assertSameOriginAction();
  const session = await requireVerifiedSession(),
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(
      pool,
      session.userId,
      field(form, "slug"),
    );
  if (!org) redirect("/organizations?error=membership_required");
  if (!worker && org.role === "WORKER")
    redirect(`/o/${org.slug}/orders?error=FORBIDDEN`);
  const back = field(form, "orderId")
    ? `/o/${org.slug}/orders/${encodeURIComponent(field(form, "orderId"))}`
    : `/o/${org.slug}/orders`;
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
type ActionContext = Awaited<ReturnType<typeof context>>;
function errorCode(e: unknown) {
  if (e instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.message))
    return e.message;
  if (
    typeof e === "object" &&
    e !== null &&
    "code" in e &&
    typeof e.code === "string" &&
    /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.code)
  )
    return e.code;
  return "COMMAND_FAILED";
}
async function mutate(
  form: FormData,
  worker: boolean,
  work: (c: ActionContext) => Promise<TextileResult>,
) {
  const c = await context(form, worker);
  let result: TextileResult;
  try {
    result = await work(c);
  } catch (e) {
    return { error: errorCode(e) };
  }
  revalidatePath(`/o/${c.org.slug}/orders`);
  revalidatePath(`/o/${c.org.slug}/orders/${result.orderId}`);
  revalidatePath(`/o/${c.org.slug}`);
  revalidatePath(`/o/${c.org.slug}/attention`);
  return finishFormAction(`/o/${c.org.slug}/orders/${result.orderId}`);
}
function item(form: FormData) {
  return {
    position: Number(field(form, "position") || "1"),
    description: field(form, "description"),
    unit: field(form, "unit"),
    quantityScale: Number(field(form, "quantityScale")),
    plannedQuantity: field(form, "quantity"),
  };
}
function route(form: FormData) {
  return field(form, "operations")
    .split(/\r?\n/u)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((name, index) => ({
      sequenceNo: index + 1,
      name,
      required: true,
      ...(field(form, "membershipId")
        ? { responsibleMembershipId: field(form, "membershipId") }
        : {}),
    }));
}
function processingKind(value: string): ProcessingKind {
  switch (value) {
    case "GOOD":
    case "LOSS":
    case "REWORK_OPEN":
    case "REWORK_PASS":
    case "REWORK_RESOLVE":
      return value;
    default:
      throw Error("INVALID_QUANTITY_KIND");
  }
}
export async function createProductionOrderAction(form: FormData) {
  return mutate(form, false, (c) =>
    createProductionOrder(c.pool, {
      ...c.identity,
      customerId: field(form, "customerId"),
      title: field(form, "title"),
      dueDate: field(form, "dueDate"),
      templateVersion: "textile-v1",
      items: [item(form)],
      operations: route(form),
    }),
  );
}
export async function addProductionItemAction(form: FormData) {
  return mutate(form, false, (c) =>
    addProductionItem(c.pool, {
      ...c.identity,
      ...item(form),
      orderId: field(form, "orderId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function editDraftProductionItemAction(form: FormData) {
  return mutate(form, false, (c) =>
    editDraftProductionItem(c.pool, {
      ...c.identity,
      ...item(form),
      itemId: field(form, "itemId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function releaseProductionOrderAction(form: FormData) {
  return mutate(form, false, (c) =>
    releaseProductionOrder(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function startProductionOrderAction(form: FormData) {
  return mutate(form, false, (c) =>
    startProductionOrder(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function holdProductionOrderAction(form: FormData) {
  return mutate(form, false, (c) =>
    holdProductionOrder(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: field(form, "reason"),
    }),
  );
}
export async function assignOperationAction(form: FormData) {
  return mutate(form, false, (c) =>
    assignOperation(c.pool, {
      ...c.identity,
      operationId: field(form, "operationId"),
      membershipId: field(form, "membershipId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function startOperationAction(form: FormData) {
  return mutate(form, true, (c) =>
    startOperation(c.pool, {
      ...c.identity,
      operationId: field(form, "operationId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function completeOperationAction(form: FormData) {
  return mutate(form, true, (c) =>
    completeOperation(c.pool, {
      ...c.identity,
      operationId: field(form, "operationId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function skipOperationAction(form: FormData) {
  return mutate(form, false, (c) =>
    skipOperation(c.pool, {
      ...c.identity,
      operationId: field(form, "operationId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: field(form, "reason"),
      skipEffect: "BYPASS_NO_OUTPUT",
    }),
  );
}
export async function recordQuantityAction(form: FormData) {
  return mutate(form, true, (c) =>
    recordQuantity(c.pool, {
      ...c.identity,
      operationId: field(form, "operationId"),
      itemId: field(form, "itemId"),
      expectedVersion: field(form, "expectedVersion"),
      quantity: field(form, "quantity"),
      kind: processingKind(field(form, "kind")),
      ...(field(form, "reason") ? { reason: field(form, "reason") } : {}),
    }),
  );
}
export async function reduceScopeAction(form: FormData) {
  return mutate(form, false, (c) =>
    reduceScope(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      itemId: field(form, "itemId"),
      expectedVersion: field(form, "expectedVersion"),
      quantity: field(form, "quantity"),
      reason: field(form, "reason"),
    }),
  );
}
export async function recordFinalLossAction(form: FormData) {
  return mutate(form, false, (c) =>
    recordFinalLoss(c.pool, {
      ...c.identity,
      operationId: field(form, "operationId"),
      itemId: field(form, "itemId"),
      expectedVersion: field(form, "expectedVersion"),
      quantity: field(form, "quantity"),
      reason: field(form, "reason"),
      ...(field(form, "scopeReductionQuantity")
        ? {
            scopeReductionQuantity: field(form, "scopeReductionQuantity"),
            scopeOperationExpectedVersion: field(
              form,
              "scopeOperationExpectedVersion",
            ),
          }
        : {}),
    }),
  );
}
export async function recordDeliveryAction(form: FormData) {
  return mutate(form, false, (c) =>
    recordDelivery(c.pool, {
      ...c.identity,
      operationId: field(form, "operationId"),
      itemId: field(form, "itemId"),
      expectedVersion: field(form, "expectedVersion"),
      quantity: field(form, "quantity"),
      ...(field(form, "reason") ? { reason: field(form, "reason") } : {}),
    }),
  );
}
export async function correctionCandidatesAction(form: FormData) {
  const c = await context(form);
  try {
    const offset = field(form, "offset");
    if (!/^[0-9]{1,6}$/u.test(offset)) throw Error("INVALID_OFFSET");
    const rows = await quantityHistory(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      limit: 100,
      offset: Number(offset),
    });
    return {
      ok: true as const,
      rows: rows.map((e) => ({
        id: e.id,
        itemId: e.item_id,
        operationId: e.operation_id,
        version: e.operation_version,
        kind: e.kind,
        quantity: e.effective_quantity,
        unit: e.unit,
      })),
    };
  } catch (e) {
    return { ok: false as const, error: errorCode(e) };
  }
}
export async function compensateQuantityAction(form: FormData) {
  const c = await context(form);
  try {
    const eventIds: string[] = [];
    for (const [key, value] of form.entries()) {
      if (key.startsWith("correction-")) {
        if (typeof value !== "string" || !value.trim())
          throw Error("INVALID_COMPENSATION_ORIGIN");
        const id = key.slice("correction-".length);
        if (eventIds.includes(id)) throw Error("INVALID_COMPENSATION_ORIGIN");
        eventIds.push(id);
      }
    }
    const rows = await quantityEventsByIds(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      eventIds,
    });
    const compensations = rows.map((e) => ({
      originalEventId: e.id,
      quantity: field(form, `correction-${e.id}`),
    }));
    const replacements: NonNullable<
      Parameters<typeof compensateQuantity>[1]["replacements"]
    > = [];
    const operationVersions: Record<string, string> = {};
    const first = (
      await assignedOperations(c.pool, {
        ...c.identity,
        orderId: field(form, "orderId"),
        limit: 1,
      })
    )[0];
    for (const e of rows) {
      operationVersions[e.operation_id] = field(
        form,
        `version-${e.operation_id}`,
      );
      const kind = field(form, `replacement-${e.id}`);
      if (kind) {
        let replacementKind: (typeof replacements)[number]["kind"];
        if (
          kind === "FINAL_LOSS" ||
          kind === "DELIVERY" ||
          kind === "SCOPE_REDUCTION"
        )
          replacementKind = kind;
        else replacementKind = processingKind(kind);
        replacements.push({
          itemId: e.item_id,
          operationId: e.operation_id,
          kind: replacementKind,
          quantity: field(form, `replacementQuantity-${e.id}`),
        });
      }
      if (field(form, `scope-${e.id}`)) {
        if (!first) throw Error("OPERATION_NOT_FOUND");
        const expected = field(form, "scopeVersion");
        if (
          operationVersions[first.id] &&
          operationVersions[first.id] !== expected
        )
          throw Error("STALE_VERSION");
        operationVersions[first.id] = expected;
        replacements.push({
          itemId: e.item_id,
          operationId: first.id,
          kind: "SCOPE_REDUCTION",
          quantity: field(form, `scope-${e.id}`),
        });
      }
    }
    await compensateQuantity(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      compensations,
      replacements,
      operationVersions,
      reason: field(form, "reason"),
      ...(field(form, "deliveryCorrectionEvidence")
        ? {
            deliveryCorrectionEvidence: field(
              form,
              "deliveryCorrectionEvidence",
            ),
          }
        : {}),
    });
    revalidatePath(c.back);
    revalidatePath(`/o/${c.org.slug}/orders`);
    revalidatePath(`/o/${c.org.slug}`);
    revalidatePath(`/o/${c.org.slug}/attention`);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: errorCode(e) };
  }
}
export async function markReadyForDeliveryAction(form: FormData) {
  return mutate(form, false, (c) =>
    markReadyForDelivery(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function deliverOrderAction(form: FormData) {
  return mutate(form, false, (c) =>
    deliverOrder(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      expectedVersion: field(form, "expectedVersion"),
    }),
  );
}
export async function cancelProductionOrderAction(form: FormData) {
  return mutate(form, false, (c) =>
    cancelProductionOrder(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: field(form, "reason"),
    }),
  );
}
export async function convertRequestToTextileAction(form: FormData) {
  return mutate(form, false, (c) =>
    convertRequestToTextile(c.pool, {
      ...c.identity,
      requestId: field(form, "requestId"),
      expectedVersion: field(form, "expectedVersion"),
      ...(field(form, "customerId")
        ? { customerId: field(form, "customerId") }
        : {}),
      title: field(form, "title"),
      dueDate: field(form, "dueDate"),
      templateVersion: "textile-v1",
      items: [item(form)],
      operations: route(form),
    }),
  );
}
export async function convertAcceptedQuoteToTextileAction(form: FormData) {
  return mutate(form, false, (c) =>
    convertAcceptedQuoteToTextile(c.pool, {
      ...c.identity,
      acceptanceId: field(form, "acceptanceId"),
      expectedVersion: field(form, "expectedVersion"),
      title: field(form, "title"),
      dueDate: field(form, "dueDate"),
      templateVersion: "textile-v1",
      operations: route(form),
    }),
  );
}
function storage() {
  const url = process.env.SUPABASE_URL,
    publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY,
    inspectionKey = process.env.STORAGE_ADMIN_KEY;
  if (!url || !publishableKey || !inspectionKey)
    throw Error("STORAGE_CONFIGURATION_MISSING");
  return supabaseStorageProvider({ url, publishableKey, inspectionKey });
}
export async function reserveTextileUploadAction(form: FormData) {
  const c = await context(form, true);
  try {
    const mimes: FileMime[] = [
        "image/png",
        "image/jpeg",
        "image/webp",
        "application/pdf",
      ],
      declaredMime = mimes.find((x) => x === field(form, "mime")),
      purpose = field(form, "purpose");
    if (!declaredMime || (purpose !== "EVIDENCE" && purpose !== "REFERENCE"))
      throw Error("INVALID_UPLOAD_RESERVATION");
    const r = await reserveTextileUpload(c.pool, {
        ...c.identity,
        orderId: field(form, "orderId"),
        ...(field(form, "operationId")
          ? { operationId: field(form, "operationId") }
          : {}),
        expectedVersion: field(form, "expectedVersion"),
        declaredMime,
        reservedBytes: field(form, "bytes"),
        purpose,
      }),
      o = await textileObjectMetadata(c.pool, {
        ...c.identity,
        objectId: r.entityId,
      });
    if (o.status !== "PENDING") throw Error("INVALID_OBJECT_RESERVATION");
    const auth = await createSupabaseServerClient(),
      verified = await auth.auth.getUser(),
      session = await auth.auth.getSession();
    if (
      verified.error ||
      verified.data.user?.id !== c.identity.verifiedUserId ||
      session.error ||
      !session.data.session
    )
      throw Error("UNAUTHENTICATED");
    const url = process.env.SUPABASE_URL,
      key = process.env.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) throw Error("STORAGE_CONFIGURATION_MISSING");
    return {
      ok: true as const,
      objectId: o.id,
      version: o.version,
      url: `${new URL(url).origin}/storage/v1/object/${o.bucket}/${o.object_key}`,
      key,
      accessToken: session.data.session.access_token,
    };
  } catch (e) {
    return { ok: false as const, error: errorCode(e) };
  }
}
export async function finalizeTextileUploadAction(form: FormData) {
  const c = await context(form, true);
  try {
    await finalizeTextileUpload(
      c.pool,
      {
        ...c.identity,
        objectId: field(form, "objectId"),
        expectedVersion: field(form, "expectedVersion"),
      },
      storage(),
    );
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: errorCode(e) };
  }
}
export async function rejectTextileUploadAction(form: FormData) {
  const c = await context(form, true);
  try {
    await rejectTextileUpload(c.pool, {
      ...c.identity,
      objectId: field(form, "objectId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: "Reserva descartada pelo responsável",
    });
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: errorCode(e) };
  }
}
export async function discardTextileReservationAction(form: FormData) {
  const c = await context(form, true);
  try {
    await rejectTextileUpload(c.pool, {
      ...c.identity,
      objectId: field(form, "objectId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: "Reserva descartada pelo responsável",
    });
  } catch (e) {
    redirect(`${c.back}?error=${errorCode(e)}`);
  }
  redirect(c.back);
}

export async function reviewTextileCorrectionAction(form: FormData) {
  const c = await context(form);
  try {
    const parsed: unknown = JSON.parse(field(form, "selectedEventIds"));
    if (!Array.isArray(parsed)) throw Error("INVALID_COMPENSATION_ORIGIN");
    const eventIds: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "string") throw Error("INVALID_COMPENSATION_ORIGIN");
      eventIds.push(entry);
    }
    const review = await textileCorrectionReview(c.pool, {
      ...c.identity,
      orderId: field(form, "orderId"),
      eventIds,
    });
    if (!review) return { ok: false as const, error: "ORDER_NOT_FOUND" };
    return {
      ok: true as const,
      firstVersion: review.firstVersion,
      rows: review.rows.map((e) => ({
        id: e.id,
        itemId: e.item_id,
        operationId: e.operation_id,
        version: e.operation_version,
        kind: e.kind,
        quantity: e.effective_quantity,
        unit: e.unit,
      })),
    };
  } catch (error) {
    return { ok: false as const, error: errorCode(error) };
  }
}
