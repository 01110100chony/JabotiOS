import "server-only";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import {
  withTransactionContext,
  type TransactionWork,
} from "../db/transaction-context";
import {
  ruleColumns,
  occurrenceColumns,
  type RuleRow,
  type OccurrenceRow,
} from "./recurrence-commands";
import { nominalDates, recurrenceDate } from "./recurrence-calendar";
import { fieldId } from "../execution/field-commands";
type Identity = { organizationId: string; verifiedUserId: string };
async function query<T>(
  pool: Pool,
  input: Identity,
  name: string,
  work: TransactionWork<T>,
) {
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
      return work(c);
    },
  );
}
export function recurrenceRules(
  pool: Pool,
  input: Identity & { afterId?: string },
) {
  return query(
    pool,
    input,
    "RecurrenceRules",
    async (c) =>
      (
        await c.query<RuleRow>(
          `SELECT ${ruleColumns} FROM app.recurrence_rules WHERE ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT 51`,
          [input.afterId ? fieldId(input.afterId) : null],
        )
      ).rows,
  );
}
export function upcomingNominalDates(
  pool: Pool,
  input: Identity & { ruleId: string; throughDate: string },
) {
  return query(pool, input, "UpcomingNominalDates", async (c) => {
    const row = (
      await c.query<RuleRow>(
        `SELECT ${ruleColumns} FROM app.recurrence_rules WHERE id=$1`,
        [fieldId(input.ruleId)],
      )
    ).rows[0];
    if (!row) throw new DomainCommandError("RECURRENCE_RULE_NOT_FOUND");
    return row.status === "DISABLED"
      ? []
      : nominalDates({
          anchorDate: row.anchor_date,
          intervalUnit: row.interval_unit,
          intervalCount: row.interval_count,
          from: row.effective_from,
          through: recurrenceDate(input.throughDate),
        });
  });
}
export function dueRecurrences(
  pool: Pool,
  input: Identity & { throughDate: string; afterId?: string },
) {
  return query(
    pool,
    input,
    "DueRecurrences",
    async (c) =>
      (
        await c.query<OccurrenceRow>(
          `SELECT ${occurrenceColumns} FROM app.recurrence_occurrences WHERE status IN ('DUE','SNOOZED') AND coalesce(snoozed_until,nominal_due_date)<=$1::date AND ($2::uuid IS NULL OR (coalesce(snoozed_until,nominal_due_date),id)>(SELECT coalesce(cursor.snoozed_until,cursor.nominal_due_date),cursor.id FROM app.recurrence_occurrences cursor WHERE cursor.id=$2)) ORDER BY coalesce(snoozed_until,nominal_due_date),id LIMIT 51`,
          [
            recurrenceDate(input.throughDate),
            input.afterId ? fieldId(input.afterId) : null,
          ],
        )
      ).rows,
  );
}
export type LineageRow = {
  occurrence_id: string;
  rule_id: string;
  customer_id: string;
  nominal_due_date: string;
  status: string;
  converted_request_id: string | null;
  converted_job_id: string | null;
  converted_order_id: string | null;
  request_ids: string[];
  series_ids: string[];
  job_ids: string[];
  order_ids: string[];
  receivable_ids: string[];
};
export function occurrenceLineage(
  pool: Pool,
  input: Identity & { occurrenceId: string },
) {
  return query(pool, input, "OccurrenceLineage", async (c) => {
    const row = (
      await c.query<LineageRow>(
        "SELECT occurrence_id,rule_id,customer_id,nominal_due_date::text,status,converted_request_id,converted_job_id,converted_order_id,request_ids,series_ids,job_ids,order_ids,receivable_ids FROM app_read.recurrence_lineage WHERE occurrence_id=$1",
        [fieldId(input.occurrenceId)],
      )
    ).rows[0];
    if (!row) throw new DomainCommandError("OCCURRENCE_NOT_FOUND");
    return row;
  });
}

/** Exact authorized lookup, independent of the current list page. */
export function pendingOccurrenceById(
  pool: Pool,
  input: Identity & { occurrenceId: string },
): Promise<OccurrenceRow | null> {
  return query(
    pool,
    input,
    "DueRecurrences",
    async (c) =>
      (
        await c.query<OccurrenceRow>(
          "SELECT " +
            occurrenceColumns +
            " FROM app.recurrence_occurrences WHERE id=$1 AND status IN ('DUE','SNOOZED')",
          [fieldId(input.occurrenceId)],
        )
      ).rows[0] ?? null,
  );
}

export function occurrenceById(
  pool: Pool,
  input: Identity & { occurrenceId: string },
): Promise<OccurrenceRow | null> {
  return query(
    pool,
    input,
    "DueRecurrences",
    async (c) =>
      (
        await c.query<OccurrenceRow>(
          "SELECT " +
            occurrenceColumns +
            " FROM app.recurrence_occurrences WHERE id=$1",
          [fieldId(input.occurrenceId)],
        )
      ).rows[0] ?? null,
  );
}
