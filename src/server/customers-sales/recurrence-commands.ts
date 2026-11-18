import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";
import {
  fieldId,
  fieldText,
  checkVersion,
  insertJob,
  type FieldIdentity,
} from "../execution/field-commands";
import {
  insertProductionOrder,
  type ProductionItemInput,
  type ProductionOperationInput,
} from "../execution/textile-commands";
import { enqueueEffect } from "../platform/outbox";
import {
  addCivilDays,
  nominalDates,
  recurrenceDate,
  type IntervalUnit,
} from "./recurrence-calendar";

export type RecurrenceIdentity = FieldIdentity;
type RecurrenceProvenance = Pick<
  RecurrenceIdentity,
  "organizationId" | "clientOperationId" | "correlationId"
>;
export type RuleValues = {
  description: string;
  intervalUnit: IntervalUnit;
  intervalCount: number;
  anchorDate: string;
  effectiveFrom: string;
};
export type RuleRow = {
  id: string;
  version: string;
  customer_id: string;
  service_location_id: string | null;
  catalog_item_id: string | null;
  description: string;
  interval_unit: IntervalUnit;
  interval_count: number;
  anchor_date: string;
  timezone: string;
  status: "ACTIVE" | "DISABLED";
  revision_no: number;
  effective_from: string;
  generated_through: string | null;
};
export const ruleColumns =
  "id,version,customer_id,service_location_id,catalog_item_id,description,interval_unit,interval_count,anchor_date::text,timezone,status,revision_no,effective_from::text,generated_through::text";
export type OccurrenceRow = {
  id: string;
  version: string;
  rule_id: string;
  rule_revision_no: number;
  customer_id: string;
  nominal_due_date: string;
  timezone: string;
  description_snapshot: string;
  status: "DUE" | "SNOOZED" | "CONVERTED" | "DISMISSED";
  snoozed_until: string | null;
  converted_request_id: string | null;
  converted_job_id: string | null;
  converted_order_id: string | null;
};
export const occurrenceColumns =
  "id,version,rule_id,rule_revision_no,customer_id,nominal_due_date::text,timezone,description_snapshot,status,snoozed_until::text,converted_request_id,converted_job_id,converted_order_id";
type Result = { entityId: string; resultIds: string[]; replayed: boolean };
type Effect = {
  entityId: string;
  ids?: string[];
  after: Record<string, unknown>;
  before?: Record<string, unknown>;
  reason?: string;
};
export async function recordRecurrence(
  c: PoolClient,
  input: RecurrenceProvenance,
  hash: Buffer,
  effect: Effect,
) {
  const policy = (
    await c.query<{ id: string }>(
      "SELECT id FROM app.retention_policies WHERE data_class='AUDIT' ORDER BY policy_version DESC LIMIT 1",
    )
  ).rows[0]?.id;
  if (!policy) throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
  await c.query(
    "SELECT app_private.append_audit($1,'RECURRENCE',$2,'RECURRENCE_COMMAND',$3::jsonb,$4::jsonb,$5,$6,$7,$8)",
    [
      randomUUID(),
      effect.entityId,
      effect.before ? JSON.stringify(effect.before) : null,
      JSON.stringify(effect.after),
      effect.reason ?? null,
      policy,
      input.correlationId,
      input.clientOperationId,
    ],
  );
  const ids = effect.ids ?? [effect.entityId];
  await c.query(
    "SELECT app_private.record_command_result($1,$2,$3,'RECURRENCE',$4::uuid[],$5)",
    [randomUUID(), input.clientOperationId, hash, ids, input.correlationId],
  );
  return { entityId: effect.entityId, resultIds: ids, replayed: false };
}
async function command(
  pool: Pool,
  input: RecurrenceIdentity,
  name: string,
  payload: Record<string, unknown>,
  work: (c: PoolClient) => Promise<Effect>,
): Promise<Result> {
  fieldId(input.clientOperationId);
  fieldId(input.correlationId);
  const hash = hashCommandRequest({ command: name, ...payload });
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: name,
    },
    async (c) => {
      if (
        (
          await c.query<{ ok: boolean }>(
            "SELECT app_private.recurrence_management() ok",
          )
        ).rows[0]?.ok !== true
      )
        throw new DomainCommandError("FORBIDDEN");
      await c.query("SELECT app_private.lock_organization()");
      const prior = (
        await c.query<{ request_hash: Buffer; result_ids: string[] }>(
          "SELECT request_hash,result_ids FROM app_private.lookup_command_result($1)",
          [input.clientOperationId],
        )
      ).rows[0];
      if (prior) {
        if (!prior.request_hash.equals(hash))
          throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
        const entityId = prior.result_ids[0];
        if (!entityId) throw Error("INVALID_COMMAND_RECEIPT");
        return { entityId, resultIds: prior.result_ids, replayed: true };
      }
      return recordRecurrence(c, input, hash, await work(c));
    },
  );
}
function values(input: RuleValues) {
  const v = {
    description: fieldText(input.description),
    intervalUnit: input.intervalUnit,
    intervalCount: input.intervalCount,
    anchorDate: recurrenceDate(input.anchorDate),
    effectiveFrom: recurrenceDate(input.effectiveFrom),
  };
  nominalDates({ ...v, from: v.effectiveFrom, through: v.effectiveFrom });
  return v;
}
export async function lockRule(c: PoolClient, id: string): Promise<RuleRow> {
  const row = (
    await c.query<RuleRow>(
      `SELECT ${ruleColumns} FROM app.recurrence_rules WHERE id=$1 FOR UPDATE`,
      [fieldId(id)],
    )
  ).rows[0];
  if (!row) throw new DomainCommandError("RECURRENCE_RULE_NOT_FOUND");
  return row;
}
async function queueGeneration(
  c: PoolClient,
  input: RecurrenceIdentity,
  rule: RuleRow,
) {
  const today = (
    await c.query<{ today: string }>(
      "SELECT (clock_timestamp() AT TIME ZONE $1)::date::text today",
      [rule.timezone],
    )
  ).rows[0]?.today;
  if (!today) throw Error("INVALID_TIMEZONE");
  const throughDate = addCivilDays(
    today > rule.effective_from ? today : rule.effective_from,
    90,
  );
  await enqueueEffect(c, {
    organizationId: input.organizationId,
    messageType: "RECURRENCE_GENERATE",
    payloadVersion: 1,
    payload: { ruleId: rule.id, revisionNo: rule.revision_no, throughDate },
    idempotencyKey: `recurrence:${rule.id}:${rule.revision_no}:${throughDate}`,
    correlationId: input.correlationId,
    clientOperationId: input.clientOperationId,
  });
}
export async function createRecurrenceRule(
  pool: Pool,
  input: RecurrenceIdentity &
    RuleValues & {
      customerId: string;
      serviceLocationId?: string;
      catalogItemId?: string;
    },
) {
  const v = values(input),
    customerId = fieldId(input.customerId),
    location = input.serviceLocationId
      ? fieldId(input.serviceLocationId)
      : null,
    catalog = input.catalogItemId ? fieldId(input.catalogItemId) : null;
  return command(
    pool,
    input,
    "CreateRecurrenceRule",
    { ...v, customerId, location, catalog },
    async (c) => {
      if (
        !(
          await c.query(
            "SELECT id FROM app.customers WHERE id=$1 AND status='ACTIVE'",
            [customerId],
          )
        ).rowCount
      )
        throw new DomainCommandError("CUSTOMER_NOT_FOUND");
      if (
        location &&
        !(
          await c.query(
            "SELECT id FROM app.service_locations WHERE id=$1 AND customer_id=$2 AND status='ACTIVE'",
            [location, customerId],
          )
        ).rowCount
      )
        throw new DomainCommandError("LOCATION_NOT_FOUND");
      if (
        catalog &&
        !(
          await c.query(
            "SELECT id FROM app.catalog_items WHERE id=$1 AND status='ACTIVE'",
            [catalog],
          )
        ).rowCount
      )
        throw new DomainCommandError("CATALOG_ITEM_NOT_FOUND");
      const id = randomUUID();
      const row = (
        await c.query<RuleRow>(
          `INSERT INTO app.recurrence_rules(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,service_location_id,catalog_item_id,description,interval_unit,interval_count,anchor_date,timezone,status,revision_no,effective_from) SELECT $1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,$10,$11,timezone,'ACTIVE',1,$12 FROM app.organizations WHERE id=$2 RETURNING ${ruleColumns}`,
          [
            id,
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            customerId,
            location,
            catalog,
            v.description,
            v.intervalUnit,
            v.intervalCount,
            v.anchorDate,
            v.effectiveFrom,
          ],
        )
      ).rows[0];
      if (!row) throw Error("RECURRENCE_CREATION_FAILED");
      await queueGeneration(c, input, row);
      return { entityId: id, after: { ...v, customerId } };
    },
  );
}
export async function editFutureRecurrenceRule(
  pool: Pool,
  input: RecurrenceIdentity &
    RuleValues & { ruleId: string; expectedVersion: string },
) {
  const v = values(input),
    ruleId = fieldId(input.ruleId);
  return command(
    pool,
    input,
    "EditFutureRecurrenceRule",
    { ...v, ruleId, expectedVersion: input.expectedVersion },
    async (c) => {
      const old = await lockRule(c, ruleId);
      checkVersion(old.version, input.expectedVersion);
      const row = (
        await c.query<RuleRow>(
          `UPDATE app.recurrence_rules SET description=$2,interval_unit=$3,interval_count=$4,anchor_date=$5,effective_from=$6,generated_through=$6::date-1,revision_no=revision_no+1,status='ACTIVE',version=version+1 WHERE id=$1 RETURNING ${ruleColumns}`,
          [
            ruleId,
            v.description,
            v.intervalUnit,
            v.intervalCount,
            v.anchorDate,
            v.effectiveFrom,
          ],
        )
      ).rows[0];
      if (!row) throw Error("RECURRENCE_UPDATE_FAILED");
      await queueGeneration(c, input, row);
      return {
        entityId: ruleId,
        before: { revision: old.revision_no },
        after: { ...v, revision: row.revision_no },
      };
    },
  );
}
export async function disableRecurrenceRule(
  pool: Pool,
  input: RecurrenceIdentity & { ruleId: string; expectedVersion: string },
) {
  return command(
    pool,
    input,
    "DisableRecurrenceRule",
    { ruleId: fieldId(input.ruleId), expectedVersion: input.expectedVersion },
    async (c) => {
      const row = await lockRule(c, input.ruleId);
      checkVersion(row.version, input.expectedVersion);
      if (row.status !== "DISABLED")
        await c.query(
          "UPDATE app.recurrence_rules SET status='DISABLED',version=version+1 WHERE id=$1",
          [row.id],
        );
      return { entityId: row.id, after: { status: "DISABLED" } };
    },
  );
}
export async function generateOnClient(
  c: PoolClient,
  input: RecurrenceProvenance,
  row: RuleRow,
  throughDate: string,
): Promise<Effect> {
  recurrenceDate(throughDate);
  if (row.status !== "ACTIVE")
    return { entityId: row.id, after: { disabled: true } };
  const from =
    row.generated_through && row.generated_through >= row.effective_from
      ? addCivilDays(row.generated_through, 1)
      : row.effective_from;
  const dates = nominalDates({
    anchorDate: row.anchor_date,
    intervalUnit: row.interval_unit,
    intervalCount: row.interval_count,
    from,
    through: throughDate,
  });
  const ids: string[] = [];
  for (const date of dates) {
    const id = (
      await c.query<{ id: string }>(
        "INSERT INTO app.recurrence_occurrences(id,organization_id,provenance_source,correlation_id,client_operation_id,rule_id,rule_revision_no,customer_id,nominal_due_date,timezone,description_snapshot,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'DUE') ON CONFLICT(organization_id,rule_id,nominal_due_date) DO NOTHING RETURNING id",
        [
          randomUUID(),
          input.organizationId,
          (
            await c.query<{ mode: string }>(
              "SELECT app_private.context_mode() mode",
            )
          ).rows[0]?.mode === "SYSTEM"
            ? "SYSTEM"
            : "USER_ENTRY",
          input.correlationId,
          input.clientOperationId,
          row.id,
          row.revision_no,
          row.customer_id,
          date,
          row.timezone,
          row.description,
        ],
      )
    ).rows[0]?.id;
    if (id) ids.push(id);
  }
  if (!row.generated_through || throughDate > row.generated_through)
    await c.query(
      "UPDATE app.recurrence_rules SET generated_through=$2,version=version+1 WHERE id=$1",
      [row.id, throughDate],
    );
  await c.query(
    "UPDATE app.recurrence_occurrences SET status='DUE',snoozed_until=NULL,version=version+1 WHERE rule_id=$1 AND status='SNOOZED' AND snoozed_until<=(clock_timestamp() AT TIME ZONE timezone)::date",
    [row.id],
  );
  return {
    entityId: row.id,
    ids: [row.id, ...ids],
    after: { throughDate, generatedCount: ids.length },
  };
}
export async function generateOccurrences(
  pool: Pool,
  input: RecurrenceIdentity & { ruleId: string; throughDate: string },
) {
  const ruleId = fieldId(input.ruleId),
    throughDate = recurrenceDate(input.throughDate);
  return command(
    pool,
    input,
    "GenerateOccurrences",
    { ruleId, throughDate },
    async (c) =>
      generateOnClient(c, input, await lockRule(c, ruleId), throughDate),
  );
}
async function lockOccurrence(c: PoolClient, id: string) {
  const row = (
    await c.query<OccurrenceRow>(
      `SELECT ${occurrenceColumns} FROM app.recurrence_occurrences WHERE id=$1 FOR UPDATE`,
      [fieldId(id)],
    )
  ).rows[0];
  if (!row) throw new DomainCommandError("OCCURRENCE_NOT_FOUND");
  return row;
}
export async function snoozeOccurrence(
  pool: Pool,
  input: RecurrenceIdentity & {
    occurrenceId: string;
    expectedVersion: string;
    snoozedUntil: string;
  },
) {
  const date = recurrenceDate(input.snoozedUntil);
  return command(
    pool,
    input,
    "SnoozeOccurrence",
    {
      occurrenceId: fieldId(input.occurrenceId),
      expectedVersion: input.expectedVersion,
      date,
    },
    async (c) => {
      const row = await lockOccurrence(c, input.occurrenceId);
      checkVersion(row.version, input.expectedVersion);
      if (!["DUE", "SNOOZED"].includes(row.status))
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      if (date < row.nominal_due_date)
        throw new DomainCommandError("INVALID_SNOOZE_DATE");
      await c.query(
        "UPDATE app.recurrence_occurrences SET status='SNOOZED',snoozed_until=$2,version=version+1 WHERE id=$1",
        [row.id, date],
      );
      return { entityId: row.id, after: { snoozedUntil: date } };
    },
  );
}
export async function dismissOccurrence(
  pool: Pool,
  input: RecurrenceIdentity & {
    occurrenceId: string;
    expectedVersion: string;
    reason: string;
  },
) {
  const reason = fieldText(input.reason);
  return command(
    pool,
    input,
    "DismissOccurrence",
    {
      occurrenceId: fieldId(input.occurrenceId),
      expectedVersion: input.expectedVersion,
      reason,
    },
    async (c) => {
      const row = await lockOccurrence(c, input.occurrenceId);
      checkVersion(row.version, input.expectedVersion);
      if (!["DUE", "SNOOZED"].includes(row.status))
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      await c.query(
        "UPDATE app.recurrence_occurrences SET status='DISMISSED',snoozed_until=NULL,dismissed_at=transaction_timestamp(),dismiss_reason=$2,version=version+1 WHERE id=$1",
        [row.id, reason],
      );
      return { entityId: row.id, after: { status: "DISMISSED" }, reason };
    },
  );
}
export type OccurrenceTarget =
  | { kind: "REQUEST" }
  | { kind: "FIELD"; addressSnapshot?: string; serviceLocationId?: string }
  | {
      kind: "TEXTILE";
      dueDate: string;
      templateVersion: string;
      items: ProductionItemInput[];
      operations: ProductionOperationInput[];
    };
export async function convertOccurrence(
  pool: Pool,
  input: RecurrenceIdentity & {
    occurrenceId: string;
    expectedVersion: string;
    target: OccurrenceTarget;
  },
) {
  return command(
    pool,
    input,
    "ConvertOccurrence",
    {
      occurrenceId: fieldId(input.occurrenceId),
      expectedVersion: input.expectedVersion,
      target: input.target,
    },
    async (c) => {
      const row = await lockOccurrence(c, input.occurrenceId);
      if (row.status === "CONVERTED") {
        const destination =
          input.target.kind === "REQUEST"
            ? row.converted_request_id
            : input.target.kind === "FIELD"
              ? row.converted_job_id
              : row.converted_order_id;
        if (!destination)
          throw new DomainCommandError("DESTINATION_ALREADY_CONVERTED");
        return {
          entityId: row.id,
          ids: [row.id, destination],
          after: { destination },
        };
      }
      checkVersion(row.version, input.expectedVersion);
      if (!["DUE", "SNOOZED"].includes(row.status))
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      let destination: string;
      const target = input.target;
      if (target.kind === "REQUEST") {
        destination = randomUUID();
        await c.query(
          "INSERT INTO app.service_requests(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,description,source,status,recurrence_occurrence_id) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,'RECURRENCE','OPEN',$7)",
          [
            destination,
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            row.customer_id,
            row.description_snapshot,
            row.id,
          ],
        );
      } else if (target.kind === "FIELD")
        destination = await insertJob(
          c,
          {
            ...input,
            ...target,
            customerId: row.customer_id,
            title: row.description_snapshot.slice(0, 200),
            description: row.description_snapshot,
          },
          null,
          null,
          null,
          randomUUID(),
          row.id,
        );
      else if (target.kind === "TEXTILE")
        destination = await insertProductionOrder(
          c,
          {
            ...input,
            ...target,
            customerId: row.customer_id,
            title: row.description_snapshot.slice(0, 200),
          },
          null,
          randomUUID(),
          row.id,
        );
      else throw new DomainCommandError("INVALID_CONVERSION_TARGET");
      await c.query(
        "UPDATE app.recurrence_occurrences SET status='CONVERTED',snoozed_until=NULL,converted_at=transaction_timestamp(),converted_request_id=$2,converted_job_id=$3,converted_order_id=$4,version=version+1 WHERE id=$1",
        [
          row.id,
          target.kind === "REQUEST" ? destination : null,
          target.kind === "FIELD" ? destination : null,
          target.kind === "TEXTILE" ? destination : null,
        ],
      );
      return {
        entityId: row.id,
        ids: [row.id, destination],
        after: { target: target.kind, destination },
      };
    },
  );
}
