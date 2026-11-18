"use server";
import { formRedirect, recoverFormAction } from "./form-result";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  createQuoteSeries,
  createQuoteRevision,
  editDraftQuote,
  addQuoteItem,
  editQuoteItem,
  removeDraftQuoteItem,
  sendQuote,
  rejectQuote,
  cancelQuote,
  acceptQuoteManual,
  convertRequest,
  revokeCapability,
} from "@/server/customers-sales/quote-commands";
import { presentedQuote } from "@/server/customers-sales/quote-queries";
import { replayOutbox } from "@/server/platform/outbox";
import { requiredClientOperationId } from "./operation-id";
import { field, brlInput, parseCivilInput } from "./quote-input";
async function management(form: FormData) {
  await assertSameOriginAction();
  const session = await requireVerifiedSession(),
    pool = getApplicationPool(),
    slug = field(form, "slug"),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role !== "OWNER" && org.role !== "MANAGER")
    redirect(`/o/${encodeURIComponent(slug)}?error=forbidden`);
  const back = `/o/${org.slug}/quotes`,
    identity = {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId: requiredClientOperationId(form, back),
      correlationId: randomUUID(),
    };
  return { pool, org, identity, back };
}
async function run<T>(back: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(error.message)
        ? error.message
        : "COMMAND_FAILED";
    formRedirect(`${back}?error=${encodeURIComponent(code)}`);
  }
}
function item(form: FormData) {
  const unit = field(form, "unit");
  const quantityScale = ["UN", "M", "KG", "H"].includes(unit)
    ? unit === "UN"
      ? 0
      : unit === "H"
        ? 2
        : 3
    : Number(field(form, "quantityScale"));
  if (
    !unit ||
    !Number.isInteger(quantityScale) ||
    quantityScale < 0 ||
    quantityScale > 6
  )
    throw Error("INVALID_QUANTITY");
  return {
    position: Number(field(form, "position")),
    description: field(form, "description"),
    unit,
    quantityScale,
    quantity: field(form, "quantity").replace(",", "."),
    unitPriceMinor: brlInput(field(form, "unitPrice")),
    discountMinor: brlInput(field(form, "discount") || "0"),
  };
}
export async function createQuoteAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, org, identity, back } = await management(form);
    const result = await run(back, () =>
      createQuoteSeries(pool, {
        ...identity,
        customerId: field(form, "customerId"),
        templateVersion: "quote-v1",
        terms: field(form, "terms"),
      }),
    );
    formRedirect(`/o/${org.slug}/quotes/${result.quoteId}`);
  });
}
export async function convertRequestToQuoteAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, org, identity, back } = await management(form);
    const result = await run(back, () =>
      convertRequest(pool, {
        ...identity,
        requestId: field(form, "requestId"),
        ...(field(form, "customerId")
          ? { customerId: field(form, "customerId") }
          : {}),
        expectedVersion: field(form, "expectedVersion"),

        templateVersion: "quote-v1",
      }),
    );
    formRedirect(`/o/${org.slug}/quotes/${result.quoteId}`);
  });
}
export async function createRevisionAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, org, identity, back } = await management(form);
    const result = await run(back, () =>
      createQuoteRevision(pool, {
        ...identity,
        seriesId: field(form, "seriesId"),
        expectedVersion: field(form, "seriesVersion"),
      }),
    );
    formRedirect(`/o/${org.slug}/quotes/${result.quoteId}`);
  });
}
export async function editQuoteAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    await run(target, () =>
      editDraftQuote(pool, {
        ...identity,
        quoteId,
        expectedVersion: field(form, "expectedVersion"),
        terms: field(form, "terms"),
        customerNameSnapshot: field(form, "customerName"),
        customerDocumentSnapshot: field(form, "customerDocument") || null,
        customerAddressSnapshot: field(form, "customerAddress") || null,
        templateVersion: "quote-v1",
      }),
    );
    formRedirect(target);
  });
}
export async function addQuoteItemAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    await run(target, async () =>
      addQuoteItem(pool, {
        ...identity,
        quoteId,
        expectedVersion: field(form, "expectedVersion"),
        ...item(form),
      }),
    );
    formRedirect(target);
  });
}
export async function editQuoteItemAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    await run(target, async () =>
      editQuoteItem(pool, {
        ...identity,
        quoteId,
        expectedVersion: field(form, "expectedVersion"),
        itemId: field(form, "itemId"),
        expectedItemVersion: field(form, "itemVersion"),
        ...item(form),
      }),
    );
    formRedirect(target);
  });
}
export async function removeQuoteItemAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    await run(target, () =>
      removeDraftQuoteItem(pool, {
        ...identity,
        quoteId,
        expectedVersion: field(form, "expectedVersion"),
        itemId: field(form, "itemId"),
        expectedItemVersion: field(form, "itemVersion"),
      }),
    );
    formRedirect(target);
  });
}
export async function sendQuoteAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, org, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    await run(target, async () =>
      sendQuote(pool, {
        ...identity,
        quoteId,
        expectedVersion: field(form, "expectedVersion"),
        validUntil: parseCivilInput(field(form, "validUntil"), org.timezone),
      }),
    );
    formRedirect(target);
  });
}
export async function rejectQuoteAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    await run(target, () =>
      rejectQuote(pool, {
        ...identity,
        quoteId,
        expectedVersion: field(form, "expectedVersion"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(target);
  });
}
export async function cancelQuoteAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    await run(target, () =>
      cancelQuote(pool, {
        ...identity,
        quoteId,
        expectedVersion: field(form, "expectedVersion"),
        reason: field(form, "reason"),
      }),
    );
    formRedirect(target);
  });
}
export async function acceptQuoteManualAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    await run(target, () =>
      acceptQuoteManual(pool, {
        ...identity,
        quoteId,
        expectedVersion: field(form, "expectedVersion"),
        acceptorName: field(form, "acceptorName"),
        acceptorReference: field(form, "acceptorReference") || null,
      }),
    );
    formRedirect(target);
  });
}
export async function retryQuotePdfAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, org, identity, back } = await management(form),
      quoteId = field(form, "quoteId"),
      target = `${back}/${quoteId}`;
    if (org.role !== "OWNER") formRedirect(`${target}?error=FORBIDDEN`);
    await run(target, async () => {
      const q = await presentedQuote(pool, { ...identity, quoteId });
      if (!q?.outbox_id || !q.outbox_version) throw Error("QUOTE_NOT_FOUND");
      await replayOutbox(pool, {
        ...identity,
        id: q.outbox_id,
        expectedVersion: q.outbox_version,
        reason: "Nova tentativa solicitada para o PDF do orçamento",
      });
    });
    formRedirect(target);
  });
}

export async function revokeQuoteLinkAction(form: FormData) {
  return recoverFormAction(async () => {
    const { pool, identity, back } = await management(form),
      target = back + "/" + field(form, "quoteId");
    await run(target, () =>
      revokeCapability(pool, {
        ...identity,
        capabilityId: field(form, "capabilityId"),
        expectedVersion: field(form, "capabilityVersion"),
        reason: "Link revogado pela gestão",
      }),
    );
    formRedirect(target);
  });
}
