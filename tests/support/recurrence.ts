import type { Pool } from "pg";
import { textileFixture, textileIdentity } from "./textile";
import {
  createRecurrenceRule,
  generateOccurrences,
} from "../../src/server/customers-sales/recurrence-commands";
export { textileIdentity as recurrenceIdentity };
export async function recurrenceFixture(pool: Pool) {
  const f = await textileFixture(pool);
  const rule = await createRecurrenceRule(pool, {
    ...textileIdentity(f),
    customerId: f.customerId,
    description: "Revisão mensal",
    intervalUnit: "MONTH",
    intervalCount: 1,
    anchorDate: "2027-01-31",
    effectiveFrom: "2027-01-01",
  });
  const generated = await generateOccurrences(pool, {
    ...textileIdentity(f),
    ruleId: rule.entityId,
    throughDate: "2027-04-30",
  });
  const occurrenceId = generated.resultIds[1];
  if (!occurrenceId) throw Error("MISSING_OCCURRENCE_FIXTURE");
  return { ...f, ruleId: rule.entityId, occurrenceId, generated };
}
