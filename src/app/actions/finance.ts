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
  issueReceivable,
  type ReceivableSource,
} from "@/server/finance/receivables";
import { requiredClientOperationId } from "./operation-id";
import { field } from "./quote-input";
export async function issueReceivableAction(form: FormData) {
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
  const back = `/o/${org.slug}/receivables`,
    kind = field(form, "sourceKind");
  let source: ReceivableSource;
  if (kind === "MANUAL") source = { kind, key: field(form, "originKey") };
  else if (kind === "QUOTE" || kind === "JOB" || kind === "PRODUCTION_ORDER")
    source = { kind, id: field(form, "sourceId") };
  else redirect(`${back}?error=INVALID_SOURCE`);
  const failureBack =
    source.kind === "MANUAL"
      ? `${back}?`
      : `${back}?sourceKind=${source.kind}&sourceId=${encodeURIComponent(source.id)}&`;
  const identity = {
    organizationId: org.id,
    verifiedUserId: session.userId,
    clientOperationId: requiredClientOperationId(form, back),
    correlationId: randomUUID(),
  };
  let id: string;
  try {
    const r = await issueReceivable(pool, {
      ...identity,
      source,
      customerId: field(form, "customerId"),
      principalMinor: field(form, "principalMinor"),
      currency: "BRL",
      dueDate: field(form, "dueDate"),
      description: field(form, "description"),
      installmentNo: Number(field(form, "installmentNo")),
      ...(field(form, "installmentAgreementReason")
        ? {
            installmentAgreementReason: field(
              form,
              "installmentAgreementReason",
            ),
          }
        : {}),
    });
    id = r.entityId;
  } catch (e) {
    const code =
      e instanceof Error &&
      "code" in e &&
      typeof e.code === "string" &&
      /^[A-Z][A-Z0-9_]{0,99}$/u.test(e.code)
        ? e.code
        : "COMMAND_FAILED";
    redirect(
      `${failureBack}${source.kind === "MANUAL" ? `originKey=${encodeURIComponent(source.key)}&` : ""}retryOperation=${identity.clientOperationId}&error=${encodeURIComponent(code)}`,
    );
  }
  revalidatePath(back);
  redirect(`${back}?issued=${id}`);
}
