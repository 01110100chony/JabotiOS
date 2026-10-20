import "server-only";
import type { PoolClient } from "pg";
import {
  metric,
  divide,
  type Metric,
  type MetricId,
  type QueryParameters,
} from "./model";
export async function fieldMetrics(
  c: PoolClient,
  p: QueryParameters,
  ids: readonly MetricId[],
): Promise<Metric[]> {
  // RLS scopes job/visit IDs. Membership filtering below additionally prevents
  // a visit-only worker from receiving another assigned technician's workload.
  const r = (
    await c.query<{
      open: string;
      completed: string;
      scheduled: string;
      visits: string;
      noshow: string;
      first: string;
      warranty: string;
      returns: string;
      cycles: string;
      cycle_microseconds: string;
      median: string | null;
    }>(
      `WITH j AS(SELECT * FROM app.jobs WHERE created_at<=$4),v AS(SELECT * FROM app.visits WHERE created_at<=$4),
 cycles AS(SELECT extract(epoch FROM completed_at-ready_at)*1000000 us FROM j WHERE status='COMPLETED' AND completed_at>=$1 AND completed_at<$2 AND completed_at<=$4 AND ready_at<=completed_at),
 ranked AS(SELECT us,row_number() OVER(ORDER BY us) rn,count(*) OVER() n FROM cycles)
 SELECT (SELECT count(*) FROM j WHERE status IN ('DRAFT','READY','IN_PROGRESS','ON_HOLD'))::text open,
 (SELECT count(*) FROM j WHERE status='COMPLETED' AND completed_at>=$1 AND completed_at<$2 AND completed_at<=$4)::text completed,
 (SELECT count(*) FROM v WHERE status IN ('SCHEDULED','IN_PROGRESS') AND scheduled_start>=$1 AND scheduled_start<$2)::text scheduled,
 (SELECT count(*) FROM v WHERE status='COMPLETED' AND completed_at>=$1 AND completed_at<$2 AND completed_at<=$4)::text visits,
 (SELECT count(*) FROM v WHERE status='NO_SHOW' AND closed_at>=$1 AND closed_at<$2 AND closed_at<=$4)::text noshow,
 (SELECT count(*) FROM v WHERE status='COMPLETED' AND kind='FIRST' AND completed_at>=$1 AND completed_at<$2 AND completed_at<=$4)::text first,
 (SELECT count(*) FROM v JOIN j ON j.organization_id=v.organization_id AND j.id=v.job_id WHERE v.status='COMPLETED' AND v.kind='FIRST' AND v.completed_at>=$1 AND v.completed_at<$2 AND v.completed_at<=$4 AND j.previous_job_id IS NOT NULL)::text warranty,
 (SELECT count(*) FROM v WHERE status='COMPLETED' AND kind='RETURN' AND completed_at>=$1 AND completed_at<$2 AND completed_at<=$4)::text returns,
 (SELECT count(*) FROM cycles)::text cycles,coalesce((SELECT trunc(sum(us)) FROM cycles),0)::text cycle_microseconds,
 (SELECT avg(us)/1000000 FROM ranked WHERE rn IN((n+1)/2,(n+2)/2))::text median
 WHERE $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL`,
      p,
    )
  ).rows[0];
  if (!r) throw Error("ANALYTICS_QUERY_FAILED");
  const base = [
    metric("MC-016", r.open),
    metric("MC-017", r.completed),
    metric("MC-018", r.scheduled),
    metric("MC-019", r.visits),
    metric("MC-020", r.noshow),
    metric("MC-021", r.first, { warranty_jobs: r.warranty }),
    metric("MC-022", r.returns),
    metric(
      "MC-023",
      divide(r.cycle_microseconds, String(BigInt(r.cycles) * 1000000n), 6),
      {
        median_seconds: r.median,
        sample_count: r.cycles,
        total_microseconds: r.cycle_microseconds,
      },
    ),
  ];
  if (!ids.includes("MC-024")) return base;
  const workload = (
    await c.query<{
      membership_id: string;
      label: string;
      seconds: string;
      visits: string;
    }>(
      `
 WITH v AS(SELECT * FROM app.visits WHERE created_at<=$4 AND status IN ('SCHEDULED','IN_PROGRESS') AND scheduled_start<$2 AND scheduled_end>$1),
 pairs AS(SELECT v.id visit_id,a.membership_id FROM v JOIN app.visit_assignments a ON a.organization_id=v.organization_id AND a.visit_id=v.id WHERE a.revoked_at IS NULL
 UNION SELECT v.id,a.membership_id FROM v JOIN app.job_assignments a ON a.organization_id=v.organization_id AND a.job_id=v.job_id WHERE a.revoked_at IS NULL),
 active AS(SELECT p.*,m.display_name label FROM pairs p JOIN app.memberships m ON m.id=p.membership_id AND m.organization_id=app_private.context_org() WHERE m.status='ACTIVE' AND (NOT $6 OR m.user_id=app_private.context_user()))
 SELECT a.membership_id,a.label, sum(extract(epoch FROM least(v.scheduled_end,$2::timestamptz)-greatest(v.scheduled_start,$1::timestamptz)))::text seconds,count(*)::text visits
 FROM active a JOIN v ON v.id=a.visit_id WHERE $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL GROUP BY a.membership_id,a.label ORDER BY a.membership_id
 `,
      p,
    )
  ).rows;
  // Keep parameter types explicit even for statements where only some apply.
  const meta = (
    await c.query<{ visits: string; unassigned: string }>(
      `
 SELECT count(*)::text visits,count(*) FILTER(WHERE NOT EXISTS(
 SELECT 1 FROM app.visit_assignments a JOIN app.memberships m ON m.organization_id=a.organization_id AND m.id=a.membership_id AND m.status='ACTIVE' WHERE a.organization_id=v.organization_id AND a.visit_id=v.id AND a.revoked_at IS NULL
 UNION ALL SELECT 1 FROM app.job_assignments a JOIN app.memberships m ON m.organization_id=a.organization_id AND m.id=a.membership_id AND m.status='ACTIVE' WHERE a.organization_id=v.organization_id AND a.job_id=v.job_id AND a.revoked_at IS NULL))::text unassigned
 FROM app.visits v WHERE v.created_at<=$4 AND v.status IN ('SCHEDULED','IN_PROGRESS') AND v.scheduled_start<$2 AND v.scheduled_end>$1
 AND $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL`,
      p,
    )
  ).rows[0];
  // Seconds can contain fractional microseconds; sum in PostgreSQL, not JS.
  const total = (
    await c.query<{ seconds: string }>(
      `WITH v AS(SELECT * FROM app.visits WHERE created_at<=$4 AND status IN ('SCHEDULED','IN_PROGRESS') AND scheduled_start<$2 AND scheduled_end>$1),pairs AS(SELECT v.id,a.membership_id FROM v JOIN app.visit_assignments a ON a.organization_id=v.organization_id AND a.visit_id=v.id WHERE a.revoked_at IS NULL UNION SELECT v.id,a.membership_id FROM v JOIN app.job_assignments a ON a.organization_id=v.organization_id AND a.job_id=v.job_id WHERE a.revoked_at IS NULL)
 SELECT coalesce(sum(extract(epoch FROM least(v.scheduled_end,$2::timestamptz)-greatest(v.scheduled_start,$1::timestamptz))),0)::text seconds FROM pairs a JOIN v ON v.id=a.id JOIN app.memberships m ON m.organization_id=v.organization_id AND m.id=a.membership_id WHERE m.status='ACTIVE' AND (NOT $6 OR m.user_id=app_private.context_user()) AND $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL`,
      p,
    )
  ).rows[0];
  return [
    ...base,
    metric(
      "MC-024",
      total?.seconds ?? "0",
      {
        visits: meta?.visits ?? "0",
        unassigned: meta?.unassigned ?? "0",
        display_unit: "pessoa-segundos; dividir por 3600 para pessoa-hora",
      },
      workload,
    ),
  ];
}
