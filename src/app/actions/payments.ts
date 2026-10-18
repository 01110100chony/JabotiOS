"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  requireVerifiedSession,
  assertSameOriginAction,
} from "@/server/auth/session";
import { createSupabaseServerClient } from "@/server/auth/supabase";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  recordManualPayment,
  allocatePayment,
  type PaymentMethod,
} from "@/server/finance/payments";
import {
  reservePaymentUpload,
  paymentObjectMetadata,
  finalizePaymentUpload,
  rejectPaymentUpload,
} from "@/server/finance/payment-files";
import { supabaseStorageProvider } from "@/server/files/storage-provider";
import type { FileMime } from "@/server/files/file-inspection";
import { requiredClientOperationId } from "./operation-id";
import { field } from "./quote-input";
export type PaymentFormState = {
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
  const base = `/o/${org.slug}/payments`,
    paymentId = field(form, "paymentId"),
    back = paymentId ? `${base}/${encodeURIComponent(paymentId)}` : base;
  return {
    pool,
    org,
    base,
    back,
    identity: {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId: requiredClientOperationId(form, back),
      correlationId: randomUUID(),
    },
  };
}
function code(e: unknown) {
  if (
    e instanceof Error &&
    "code" in e &&
    typeof e.code === "string" &&
    /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.code)
  )
    return e.code;
  if (e instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.message))
    return e.message;
  return "COMMAND_FAILED";
}
function storage() {
  const url = process.env.SUPABASE_URL,
    publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY,
    inspectionKey = process.env.STORAGE_ADMIN_KEY;
  if (!url || !publishableKey || !inspectionKey)
    throw Error("STORAGE_CONFIGURATION_MISSING");
  return supabaseStorageProvider({ url, publishableKey, inspectionKey });
}
export async function recordManualPaymentAction(
  _previous: PaymentFormState,
  form: FormData,
): Promise<PaymentFormState> {
  const c = await context(form);
  let paymentId: string;
  try {
    const methods: PaymentMethod[] = [
        "PIX",
        "CASH",
        "TRANSFER",
        "BOLETO",
        "CARD",
        "OTHER",
      ],
      method = methods.find((m) => m === field(form, "method"));
    if (!method) throw Error("INVALID_PAYMENT_METHOD");
    const confirmation = field(form, "confirmedAt");
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/u.test(confirmation))
      throw Error("INVALID_CONFIRMATION_DATE");
    const r = await recordManualPayment(c.pool, {
      ...c.identity,
      customerId: field(form, "customerId"),
      currency: "BRL",
      grossMinor: field(form, "grossMinor"),
      confirmedAt: `${confirmation}:00.000Z`,
      method,
      payerName: field(form, "payerName"),
      ...(field(form, "manualReference")
        ? { manualReference: field(form, "manualReference") }
        : {}),
    });
    paymentId = r.paymentId;
  } catch (e) {
    return { error: code(e) };
  }
  revalidatePath(c.base);
  redirect(`${c.base}/${paymentId}`);
}
export async function allocatePaymentAction(
  _previous: PaymentFormState,
  form: FormData,
): Promise<PaymentFormState> {
  const c = await context(form);
  try {
    await allocatePayment(c.pool, {
      ...c.identity,
      paymentId: field(form, "paymentId"),
      currency: "BRL",
      allocations: [
        {
          receivableId: field(form, "receivableId"),
          amountMinor: field(form, "amountMinor"),
          ...(field(form, "thirdPartyReason")
            ? { thirdPartyReason: field(form, "thirdPartyReason") }
            : {}),
          ...(field(form, "thirdPartyEvidence")
            ? { thirdPartyEvidence: field(form, "thirdPartyEvidence") }
            : {}),
        },
      ],
    });
  } catch (e) {
    return { error: code(e) };
  }
  revalidatePath(c.back);
  revalidatePath(c.base);
  revalidatePath(`/o/${c.org.slug}/receivables`);
  return { error: "", ok: true, nextOperationId: randomUUID() };
}
export async function reservePaymentUploadAction(form: FormData) {
  const c = await context(form);
  try {
    const mimes: FileMime[] = [
        "image/png",
        "image/jpeg",
        "image/webp",
        "application/pdf",
      ],
      declaredMime = mimes.find((m) => m === field(form, "mime"));
    if (!declaredMime) throw Error("INVALID_UPLOAD_RESERVATION");
    const r = await reservePaymentUpload(c.pool, {
        ...c.identity,
        paymentId: field(form, "paymentId"),
        declaredMime,
        reservedBytes: field(form, "bytes"),
        ...(field(form, "replacementOfId")
          ? { replacementOfId: field(form, "replacementOfId") }
          : {}),
      }),
      o = await paymentObjectMetadata(c.pool, {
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
    return { ok: false as const, error: code(e) };
  }
}
export async function finalizePaymentUploadAction(form: FormData) {
  const c = await context(form);
  try {
    await finalizePaymentUpload(
      c.pool,
      {
        ...c.identity,
        objectId: field(form, "objectId"),
        expectedVersion: field(form, "expectedVersion"),
      },
      storage(),
    );
    revalidatePath(c.back);
    return { ok: true as const };
  } catch (e) {
    console.warn(
      JSON.stringify({
        event: "PAYMENT_RECEIPT_FINALIZATION_FAILED",
        code: code(e),
        correlationId: c.identity.correlationId,
      }),
    );
    return { ok: false as const, error: code(e) };
  }
}
export async function rejectPaymentUploadAction(form: FormData) {
  const c = await context(form);
  try {
    await rejectPaymentUpload(c.pool, {
      ...c.identity,
      objectId: field(form, "objectId"),
      expectedVersion: field(form, "expectedVersion"),
      reason: "Desistência explícita do envio",
    });
    revalidatePath(c.back);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: code(e) };
  }
}
