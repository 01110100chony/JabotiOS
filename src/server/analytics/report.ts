import "server-only";
import type { Pool } from "pg";
import { withTransactionContext } from "../db/transaction-context";
import { recurrenceDate } from "../customers-sales/recurrence-calendar";
import { DomainCommandError } from "../access/organization-commands";
import {
  metricCatalog,
  pilotMetricIds,
  workerMetricIds,
  type MetricId,
  type Metric,
  type QueryParameters,
  type MetricGroup,
} from "./model";
import { financeMetrics } from "./finance";
import { commercialMetrics } from "./commercial";
import { fieldMetrics } from "./field";
import { customerMetrics } from "./customers";
import { recurrenceMetrics } from "./recurrence";
import { textileMetrics } from "./textile";
export type ReportInput = {
  organizationId: string;
  verifiedUserId: string;
  start?: string | undefined;
  end?: string | undefined;
  snapshotAt?: string | undefined;
  knowledgeAt?: string | undefined;
  timezone?: string | undefined;
  group?: MetricGroup | "pilot" | "all";
  metricIds?: readonly MetricId[];
};
export type AnalyticsReport = Readonly<{
  parameters: {
    start: string;
    end: string;
    startAt: string;
    endAt: string;
    snapshotAt: string;
    knowledgeAt: string;
    timezone: string;
    generatedAt: string;
    operationalSnapshotAt: string;
    scope: "ORGANIZATION" | "ASSIGNED";
    currency: "BRL";
  };
  metrics: readonly Metric[];
}>;
const groups: readonly string[] = [
  "pilot",
  "all",
  "finance",
  "commercial",
  "field",
  "customers",
  "recurrence",
  "textile",
];
const historicalIds: readonly MetricId[] = [
  "MC-009",
  "MC-010",
  "MC-011",
  "MC-013",
  "MC-014",
  "MC-015",
  "MC-017",
  "MC-019",
  "MC-020",
  "MC-021",
  "MC-022",
  "MC-023",
  "MC-032",
  "MC-033",
  "MC-039",
  "MC-042",
  "MC-043",
  "MC-044",
  "MC-001",
  "MC-002",
  "MC-003",
  "MC-004",
  "MC-005",
  "MC-006",
  "MC-007",
  "MC-008",
  "MC-025",
  "MC-026",
  "MC-027",
  "MC-028",
  "MC-029",
  "MC-030",
  "MC-034",
  "MC-035",
];
function timestamp(v: string | undefined): string | undefined {
  if (v === undefined) return;
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u.test(v) ||
    !Number.isFinite(Date.parse(v))
  )
    throw new DomainCommandError("INVALID_ANALYTICS_PARAMETERS");
  recurrenceDate(v.slice(0, 10));
  return v;
}
/** Transport accepts only report parameters, never tenant/user IDs. */
export function reportOptions(
  query: Readonly<Record<string, string | string[] | undefined>>,
): Omit<ReportInput, "organizationId" | "verifiedUserId"> {
  const allowed = ["start", "end", "t", "k", "z", "group"];
  for (const [key, value] of Object.entries(query))
    if (!allowed.includes(key) || Array.isArray(value))
      throw new DomainCommandError("INVALID_ANALYTICS_PARAMETERS");
  const group = query.group;
  if (
    group !== undefined &&
    (typeof group !== "string" || !groups.includes(group))
  )
    throw new DomainCommandError("INVALID_ANALYTICS_PARAMETERS");
  // Narrow using literal equality instead of trusting an external type assertion.
  return {
    start: typeof query.start === "string" ? query.start : undefined,
    end: typeof query.end === "string" ? query.end : undefined,
    snapshotAt: typeof query.t === "string" ? query.t : undefined,
    knowledgeAt: typeof query.k === "string" ? query.k : undefined,
    timezone: typeof query.z === "string" ? query.z : undefined,
    group:
      group === "all" ||
      group === "finance" ||
      group === "commercial" ||
      group === "field" ||
      group === "customers" ||
      group === "recurrence" ||
      group === "textile"
        ? group
        : "pilot",
  };
}
export async function analyticsReport(
  pool: Pool,
  input: ReportInput,
): Promise<AnalyticsReport> {
  const snapshot = timestamp(input.snapshotAt),
    knowledge = timestamp(input.knowledgeAt);
  if (input.start) recurrenceDate(input.start);
  if (input.end) recurrenceDate(input.end);
  if (input.group !== undefined && !groups.includes(input.group))
    throw new DomainCommandError("INVALID_ANALYTICS_PARAMETERS");
  if (input.metricIds?.some((id) => !Object.hasOwn(metricCatalog, id)))
    throw new DomainCommandError("INVALID_ANALYTICS_PARAMETERS");
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "AnalyticsReport",
    },
    async (c) => {
      const org = (
        await c.query<{
          role: string | null;
          timezone: string;
          field_enabled: boolean;
          textile_enabled: boolean;
        }>(
          "SELECT app_private.active_role() role,timezone,field_enabled,textile_enabled FROM app.organizations WHERE id=app_private.context_org() AND app_private.active_role() IS NOT NULL AND app_private.organization_is_operational()",
        )
      ).rows[0];
      if (!org || !["OWNER", "MANAGER", "WORKER"].includes(org.role ?? ""))
        throw new DomainCommandError("FORBIDDEN");
      const worker = org.role === "WORKER",
        zone = input.timezone ?? org.timezone;
      if (
        zone.length > 100 ||
        !(
          await c.query("SELECT 1 FROM pg_timezone_names WHERE name=$1", [zone])
        ).rowCount
      )
        throw new DomainCommandError("INVALID_ANALYTICS_PARAMETERS");
      const group = input.group ?? "pilot";
      const defaultIds: readonly MetricId[] = worker
        ? ["MC-016", "MC-018", "MC-036"]
        : !org.field_enabled && org.textile_enabled
          ? pilotMetricIds.map((id) => (id === "MC-016" ? "MC-036" : id))
          : pilotMetricIds;
      const ids =
        input.metricIds ??
        (group === "pilot"
          ? defaultIds
          : Object.keys(metricCatalog)
              .filter((id): id is MetricId => Object.hasOwn(metricCatalog, id))
              .filter((id) => group === "all" || metricCatalog[id][0] === group)
              .filter(
                (id) =>
                  !worker ||
                  (group !== "field" && group !== "textile") ||
                  workerMetricIds.includes(id),
              ));
      if (
        !ids.length ||
        ids.length > 44 ||
        (worker && ids.some((id) => !workerMetricIds.includes(id)))
      )
        throw new DomainCommandError("FORBIDDEN");
      if (knowledge && ids.some((id) => !historicalIds.includes(id)))
        throw new DomainCommandError("ANALYTICS_CURRENT_SNAPSHOT_REQUIRED");
      const d = (
        await c.query<{ start: string; end: string }>(
          `SELECT coalesce($1::date,date_trunc('month',transaction_timestamp() AT TIME ZONE $3)::date)::text start,coalesce($2::date,(date_trunc('month',transaction_timestamp() AT TIME ZONE $3)+interval '1 month')::date)::text end`,
          [input.start ?? null, input.end ?? null, zone],
        )
      ).rows[0];
      if (!d) throw Error("ANALYTICS_QUERY_FAILED");
      const bounds = (
        await c.query<{
          start_at: string;
          end_at: string;
          snapshot_at: string;
          knowledge_at: string;
          generated_at: string;
          valid: boolean;
        }>(
          `
 SELECT to_char(($1::date::timestamp AT TIME ZONE $3) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') start_at,to_char(($2::date::timestamp AT TIME ZONE $3) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end_at,
 to_char(coalesce($4::timestamptz,transaction_timestamp()) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') snapshot_at,to_char(coalesce($5::timestamptz,transaction_timestamp()) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') knowledge_at,to_char(transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') generated_at,
 ($2::date>$1::date AND $2::date-$1::date<=366 AND coalesce($4::timestamptz,transaction_timestamp())<=transaction_timestamp() AND coalesce($5::timestamptz,transaction_timestamp())<=transaction_timestamp()) valid`,
          [d.start, d.end, zone, snapshot ?? null, knowledge ?? null],
        )
      ).rows[0];
      if (!bounds?.valid)
        throw new DomainCommandError("INVALID_ANALYTICS_PARAMETERS");
      await c.query("SET LOCAL statement_timeout='8s'");
      const p: QueryParameters = [
        bounds.start_at,
        bounds.end_at,
        bounds.snapshot_at,
        bounds.knowledge_at,
        zone,
        worker,
      ];
      const selected = new Set(ids.map((id) => metricCatalog[id][0]));
      let metrics: Metric[] = [];
      // Sequential reads share exactly one repeatable-read snapshot/handle.
      if (selected.has("finance"))
        metrics.push(...(await financeMetrics(c, p)));
      if (selected.has("commercial"))
        metrics.push(...(await commercialMetrics(c, p)));
      if (selected.has("field"))
        metrics.push(...(await fieldMetrics(c, p, ids)));
      if (selected.has("customers"))
        metrics.push(...(await customerMetrics(c, p)));
      if (selected.has("recurrence"))
        metrics.push(...(await recurrenceMetrics(c, p, ids)));
      if (selected.has("textile"))
        metrics.push(...(await textileMetrics(c, p, ids)));
      metrics = metrics
        .filter((m) => ids.includes(m.id))
        .sort((a, b) => a.id.localeCompare(b.id));
      if (new Set(metrics.map((m) => m.id)).size !== new Set(ids).size)
        throw Error("ANALYTICS_CONTRACT_MISSING");
      const itemIds = [
        ...new Set(
          metrics.flatMap((m) =>
            m.rows.flatMap((r) =>
              typeof r.item_id === "string" ? [r.item_id] : [],
            ),
          ),
        ),
      ];
      if (itemIds.length) {
        const labels = (
          await c.query<{ id: string; label: string }>(
            "SELECT i.id,o.title || ' · ' || i.description label FROM app.production_items i JOIN app.production_orders o ON o.organization_id=i.organization_id AND o.id=i.order_id WHERE i.id=ANY($1::uuid[])",
            [itemIds],
          )
        ).rows;
        const names = new Map(labels.map((r) => [r.id, r.label]));
        const operationIds = [
          ...new Set(
            metrics.flatMap((m) =>
              m.rows.flatMap((r) =>
                typeof r.operation_id === "string" ? [r.operation_id] : [],
              ),
            ),
          ),
        ];
        const operations = (
          await c.query<{ id: string; name: string; sequence_no: number }>(
            "SELECT id,name,sequence_no FROM app.production_operations WHERE id=ANY($1::uuid[])",
            [operationIds],
          )
        ).rows;
        const operationNames = new Map(
          operations.map((o) => [o.id, `${o.sequence_no} · ${o.name}`]),
        );
        metrics = metrics.map((m) => ({
          ...m,
          rows: m.rows.map((r) =>
            typeof r.item_id === "string"
              ? {
                  ...r,
                  label: names.get(r.item_id) ?? "Item",
                  ...(typeof r.operation_id === "string"
                    ? {
                        operation_label:
                          operationNames.get(r.operation_id) ?? "Etapa",
                      }
                    : {}),
                }
              : r,
          ),
        }));
      }
      return {
        parameters: {
          start: d.start,
          end: d.end,
          startAt: bounds.start_at,
          endAt: bounds.end_at,
          snapshotAt: bounds.snapshot_at,
          knowledgeAt: bounds.knowledge_at,
          timezone: zone,
          generatedAt: bounds.generated_at,
          operationalSnapshotAt: bounds.generated_at,
          scope: worker ? "ASSIGNED" : "ORGANIZATION",
          currency: "BRL",
        },
        metrics,
      };
    },
    "REPEATABLE_READ_READ_ONLY",
  );
}
