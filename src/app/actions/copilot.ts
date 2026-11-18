"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import { createCustomer } from "@/server/customers-sales/crm-commands";
import { getApplicationPool } from "@/server/db/pool";
import {
  pilotEnabled,
  providerId,
  providerConfiguration,
  availableProviders,
  defaultProvider,
} from "@/server/ai/config";
import { runCopilot } from "@/server/ai/orchestrator";
import { createProvider } from "@/server/ai/providers";
import { createTools } from "@/server/ai/tools";
import { verifyProposal } from "@/server/ai/proposals";
import { reserveRequest } from "@/server/ai/budget";
import { AiError } from "@/server/ai/types";
import { runDecisionConsultation } from "@/server/ai/decision";

async function authority(slug: unknown) {
  if (!pilotEnabled()) throw new AiError("AI_DISABLED");
  await assertSameOriginAction();
  const session = await requireVerifiedSession();
  if (
    typeof slug !== "string" ||
    slug.length > 100 ||
    !/^[a-z0-9-]+$/u.test(slug)
  )
    throw new AiError("AI_FORBIDDEN");
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org || (org.role !== "OWNER" && org.role !== "MANAGER"))
    throw new AiError("AI_FORBIDDEN");
  return { pool, org, userId: session.userId };
}
function errorCode(error: unknown): string {
  if (error instanceof AiError) return error.code;
  if (
    error instanceof Error &&
    [
      "FORBIDDEN",
      "UNAUTHENTICATED",
      "INVALID_REQUEST_ORIGIN",
      "COMMAND_ARGUMENT_MISMATCH",
    ].includes(error.message)
  )
    return error.message;
  return "AI_REQUEST_FAILED";
}
export async function copilotAction(
  slug: string,
  prompt: string,
  selectedProvider: string,
) {
  try {
    const { pool, org, userId } = await authority(slug);
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 4000)
      throw new AiError("AI_MESSAGE_INVALID");
    const automatic = selectedProvider === "auto";
    const id = automatic ? defaultProvider() : providerId(selectedProvider),
      provider = createProvider(providerConfiguration(id));
    // Explicit user selection never silently changes provider. Fallback only for the configured primary.
    const fallbackId = process.env.JABOTIOS_AI_FALLBACK;
    const fallback =
      automatic &&
      fallbackId &&
      fallbackId !== id &&
      availableProviders().some((candidate) => candidate === fallbackId)
        ? createProvider(providerConfiguration(providerId(fallbackId)))
        : undefined;
    const release = reserveRequest(`${org.id}:${userId}`);
    try {
      const tools = createTools(pool, userId, org.slug, org.id);
      const result = await runCopilot({
        prompt,
        provider,
        tools,
        ...(fallback ? { fallback } : {}),
      });
      return { ok: true as const, result, proposals: tools.proposals };
    } finally {
      release();
    }
  } catch (error) {
    return { ok: false as const, error: errorCode(error) };
  }
}
export async function approveCopilotCustomerAction(
  slug: string,
  token: string,
  approved: boolean,
) {
  try {
    const { pool, org, userId } = await authority(slug);
    if (approved !== true) throw new AiError("AI_APPROVAL_REQUIRED");
    const scope = { organizationId: org.id, verifiedUserId: userId };
    const proposal = verifyProposal(token, scope);
    const result = await createCustomer(pool, {
      ...scope,
      clientOperationId: proposal.operationId,
      correlationId: randomUUID(),
      displayName: proposal.displayName,
      kind: proposal.kind,
    });
    revalidatePath(`/o/${org.slug}/customers`);
    return {
      ok: true as const,
      href: `/o/${org.slug}/customers/${result.entityId}`,
      replayed: result.replayed,
    };
  } catch (error) {
    return { ok: false as const, error: errorCode(error) };
  }
}

export async function decisionCopilotAction(slug: string, prompt: string) {
  try {
    const { pool, org, userId } = await authority(slug);
    if (typeof prompt !== "string" || prompt.length > 4000)
      throw new AiError("AI_MESSAGE_INVALID");
    const release = reserveRequest(`${org.id}:${userId}`);
    try {
      const result = await runDecisionConsultation(
        prompt,
        createTools(pool, userId, org.slug, org.id),
      );
      return { ok: true as const, result, proposals: [] };
    } finally {
      release();
    }
  } catch (error) {
    return { ok: false as const, error: errorCode(error) };
  }
}
