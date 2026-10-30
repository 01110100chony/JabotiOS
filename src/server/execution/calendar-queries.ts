import "server-only";
import type { Pool } from "pg";
import { withTransactionContext } from "../db/transaction-context";
import { DomainCommandError } from "../access/organization-commands";
import { fieldRole } from "./field-commands";
import { recurrenceDate } from "../customers-sales/recurrence-calendar";

export type CalendarEvent = Readonly<{
  id: string;
  kind: "VISIT" | "TEXTILE_DUE" | "RECURRENCE";
  sourceId: string;
  title: string;
  status: string;
  date: string;
  lastDate: string;
  start: string | null;
  end: string | null;
  detail: string | null;
}>;
type Row = {
  id: string;
  source_id: string;
  title: string;
  status: string;
  date: string;
  last_date: string;
  start_at: Date | null;
  end_at: Date | null;
  detail: string | null;
};

/** Current recorded windows/deadlines, including past dates; never an audit replay. */
export async function operationalCalendar(
  pool: Pool,
  input: {
    organizationId: string;
    verifiedUserId: string;
    start: string;
    end: string;
    includeCancelled?: boolean;
  },
): Promise<{ events: CalendarEvent[]; limited: CalendarEvent["kind"][] }> {
  const from = recurrenceDate(input.start),
    until = recurrenceDate(input.end);
  const length = Date.parse(until) - Date.parse(from);
  if (length <= 0 || length > 45 * 86400000)
    throw new DomainCommandError("INVALID_CALENDAR_RANGE");
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "Calendar",
    },
    async (c) => {
      const role = await fieldRole(c);
      if (!["OWNER", "MANAGER", "WORKER"].includes(role))
        throw new DomainCommandError("FORBIDDEN");
      const bounds = (
        await c.query<{ timezone: string; start_at: Date; end_at: Date }>(
          "SELECT timezone,($2::date::timestamp AT TIME ZONE timezone) start_at,($3::date::timestamp AT TIME ZONE timezone) end_at FROM app.organizations WHERE id=$1 AND app_private.organization_is_operational()",
          [input.organizationId, from, until],
        )
      ).rows[0];
      if (!bounds) throw new DomainCommandError("FORBIDDEN");
      const { timezone, start_at: start, end_at: end } = bounds;
      const events: CalendarEvent[] = [],
        limited: CalendarEvent["kind"][] = [];
      function collect(rows: Row[], kind: CalendarEvent["kind"]) {
        if (rows.length > 500) limited.push(kind);
        for (const row of rows.slice(0, 500))
          events.push({
            id: row.id,
            kind,
            sourceId: row.source_id,
            title: row.title,
            status: row.status,
            date: row.date,
            lastDate: row.last_date,
            start: row.start_at?.toISOString() ?? null,
            end: row.end_at?.toISOString() ?? null,
            detail: row.detail,
          });
      }
      collect(
        (
          await c.query<Row>(
            `
      SELECT v.id,v.job_id source_id,coalesce(j.title,'Visita de serviço') title,v.status,
        (v.scheduled_start AT TIME ZONE $4)::date::text date,
        ((v.scheduled_end-interval '1 microsecond') AT TIME ZONE $4)::date::text last_date,
        v.scheduled_start start_at,v.scheduled_end end_at,v.address_snapshot detail
      FROM app.visits v LEFT JOIN app.jobs j ON j.organization_id=v.organization_id AND j.id=v.job_id
      WHERE v.scheduled_start<$2 AND v.scheduled_end>$1 AND ($3::boolean OR v.status<>'CANCELLED')
      ORDER BY v.scheduled_start,v.id LIMIT 501`,
            [start, end, input.includeCancelled === true, timezone],
          )
        ).rows,
        "VISIT",
      );
      if (role !== "WORKER") {
        collect(
          (
            await c.query<Row>(
              `
        SELECT id,id source_id,title,status,due_date::text date,due_date::text last_date,NULL::timestamptz start_at,NULL::timestamptz end_at,public_number detail
        FROM app.production_orders
        WHERE due_date>=$1::date AND due_date<$2::date
        ORDER BY due_date,id LIMIT 501`,
              [from, until],
            )
          ).rows,
          "TEXTILE_DUE",
        );
        const recurrenceAllowed =
          (
            await c.query<{ ok: boolean }>(
              "SELECT app_private.recurrence_management() ok",
            )
          ).rows[0]?.ok === true;
        if (recurrenceAllowed)
          collect(
            (
              await c.query<Row>(
                `
        SELECT id,id source_id,description_snapshot title,status,coalesce(snoozed_until,nominal_due_date)::text date,
          coalesce(snoozed_until,nominal_due_date)::text last_date,
          NULL::timestamptz start_at,NULL::timestamptz end_at,timezone detail
        FROM app.recurrence_occurrences
        WHERE coalesce(snoozed_until,nominal_due_date)>=$1::date
          AND coalesce(snoozed_until,nominal_due_date)<$2::date
        ORDER BY coalesce(snoozed_until,nominal_due_date),id LIMIT 501`,
                [from, until],
              )
            ).rows,
            "RECURRENCE",
          );
      }
      return { events, limited };
    },
  );
}
