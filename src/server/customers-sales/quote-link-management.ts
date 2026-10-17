import "server-only";
import { randomUUID } from "node:crypto";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "../auth/session";
import { resolveOrganizationBySlug } from "../access/organization-context";
import { getApplicationPool } from "../db/pool";
import { presentedQuote } from "./quote-queries";
import { issueQuoteCapability } from "./quote-commands";
export type CapabilityLinkState = { path: string | null; error: string | null };
// Only inline Server Action encrypted closures call this adapter. No caller-supplied raw-token RPC.
export async function issueManagementQuoteLink(input: {
  slug: string;
  quoteId: string;
  token: string;
  operation: string;
  action: "VIEW_QUOTE" | "ACCEPT_QUOTE";
  expiresAt: string;
}): Promise<CapabilityLinkState> {
  await assertSameOriginAction();
  const session = await requireVerifiedSession(),
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, input.slug);
  if (!org || !["OWNER", "MANAGER"].includes(org.role))
    return { path: null, error: "Acesso indisponível." };
  try {
    const identity = {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId: input.operation,
      correlationId: randomUUID(),
    };
    const q = await presentedQuote(pool, {
      ...identity,
      quoteId: input.quoteId,
    });
    if (
      !q ||
      q.status !== "SENT" ||
      q.pdf_status !== "READY" ||
      !q.valid_until ||
      q.valid_until.getTime() <= Date.now()
    )
      return {
        path: null,
        error: "Esta revisão não está disponível para compartilhar.",
      };
    await issueQuoteCapability(pool, {
      ...identity,
      quoteId: q.id,
      token: input.token,
      action: input.action,
      expiresAt: input.expiresAt,
    });
    return { path: `/q/${input.token}`, error: null };
  } catch {
    return {
      path: null,
      error: "Não foi possível gerar o link. Atualize e tente novamente.",
    };
  }
}
