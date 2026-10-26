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
import {
  createRecurrenceRule,
  editFutureRecurrenceRule,
  disableRecurrenceRule,
  generateOccurrences,
  snoozeOccurrence,
  dismissOccurrence,
  convertOccurrence,
  type RuleValues,
} from "@/server/customers-sales/recurrence-commands";
import { field } from "./quote-input";
import { requiredClientOperationId } from "./operation-id";
import { finishFormAction } from "./form-result";

type Action =
  "create" | "edit" | "disable" | "generate" | "snooze" | "dismiss" | "convert";
async function run(form: FormData, action: Action): Promise<{ error: string }> {
  await assertSameOriginAction();
  const session = await requireVerifiedSession(),
    pool = getApplicationPool();
  const org = await resolveOrganizationBySlug(
    pool,
    session.userId,
    field(form, "slug"),
  );
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  const base = `/o/${org.slug}/recurrence`;
  let destination = base;
  try {
    const allowed: Record<Action, string[]> = {
      create: [
        "customerId",
        "description",
        "intervalUnit",
        "intervalCount",
        "anchorDate",
        "effectiveFrom",
      ],
      edit: [
        "ruleId",
        "expectedVersion",
        "description",
        "intervalUnit",
        "intervalCount",
        "anchorDate",
        "effectiveFrom",
      ],
      disable: ["ruleId", "expectedVersion"],
      generate: ["ruleId", "throughDate"],
      snooze: ["occurrenceId", "expectedVersion", "snoozedUntil"],
      dismiss: ["occurrenceId", "expectedVersion", "reason"],
      convert: ["occurrenceId", "expectedVersion"],
    };
    for (const [key, value] of form.entries())
      if (
        !key.startsWith("$ACTION_") &&
        (!["slug", "clientOperationId", ...allowed[action]].includes(key) ||
          typeof value !== "string" ||
          form.getAll(key).length !== 1)
      )
        throw Error("INVALID_FORM_PAYLOAD");
    const identity = {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId: requiredClientOperationId(form, base),
      correlationId: randomUUID(),
    };
    const expectedVersion = field(form, "expectedVersion"),
      ruleId = field(form, "ruleId"),
      occurrenceId = field(form, "occurrenceId");
    if (
      ["edit", "disable", "snooze", "dismiss", "convert"].includes(action) &&
      !/^[1-9][0-9]{0,18}$/u.test(expectedVersion)
    )
      throw Error("INVALID_VERSION");
    if (action === "create" || action === "edit") {
      const unit = field(form, "intervalUnit");
      if (unit !== "DAY" && unit !== "WEEK" && unit !== "MONTH")
        throw Error("INVALID_RECURRENCE_INTERVAL");
      if (!/^[1-9][0-9]{0,9}$/u.test(field(form, "intervalCount")))
        throw Error("INVALID_RECURRENCE_INTERVAL");
      const values: RuleValues = {
        description: field(form, "description"),
        intervalUnit: unit,
        intervalCount: Number(field(form, "intervalCount")),
        anchorDate: field(form, "anchorDate"),
        effectiveFrom: field(form, "effectiveFrom"),
      };
      if (action === "create")
        await createRecurrenceRule(pool, {
          ...identity,
          ...values,
          customerId: field(form, "customerId"),
        });
      else
        await editFutureRecurrenceRule(pool, {
          ...identity,
          ...values,
          ruleId,
          expectedVersion,
        });
    } else if (action === "disable")
      await disableRecurrenceRule(pool, {
        ...identity,
        ruleId,
        expectedVersion,
      });
    else if (action === "generate")
      await generateOccurrences(pool, {
        ...identity,
        ruleId,
        throughDate: field(form, "throughDate"),
      });
    else if (action === "snooze")
      await snoozeOccurrence(pool, {
        ...identity,
        occurrenceId,
        expectedVersion,
        snoozedUntil: field(form, "snoozedUntil"),
      });
    else if (action === "dismiss")
      await dismissOccurrence(pool, {
        ...identity,
        occurrenceId,
        expectedVersion,
        reason: field(form, "reason"),
      });
    else if (action === "convert") {
      const converted = await convertOccurrence(pool, {
        ...identity,
        occurrenceId,
        expectedVersion,
        target: { kind: "REQUEST" },
      });
      const requestId = converted.resultIds[1];
      if (!requestId) throw Error("CONVERSION_RESULT_MISSING");
      destination = `/o/${org.slug}/intake?request=${requestId}`;
    }
    revalidatePath(base);
    revalidatePath(`/o/${org.slug}`);
    revalidatePath(`/o/${org.slug}/attention`);
  } catch (error) {
    return {
      error:
        error instanceof Error && /^[A-Z][A-Z0-9_]{0,99}$/u.test(error.message)
          ? error.message
          : "COMMAND_FAILED",
    };
  }
  return finishFormAction(
    `${destination}${destination.includes("?") ? "&" : "?"}result=recorded`,
    true,
  );
}
export async function createRecurrenceRuleAction(form: FormData) {
  return run(form, "create");
}
export async function editFutureRecurrenceRuleAction(form: FormData) {
  return run(form, "edit");
}
export async function disableRecurrenceRuleAction(form: FormData) {
  return run(form, "disable");
}
export async function generateOccurrencesAction(form: FormData) {
  return run(form, "generate");
}
export async function snoozeOccurrenceAction(form: FormData) {
  return run(form, "snooze");
}
export async function dismissOccurrenceAction(form: FormData) {
  return run(form, "dismiss");
}
export async function convertOccurrenceAction(form: FormData) {
  return run(form, "convert");
}
