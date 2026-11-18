import "server-only";
import type { PoolClient } from "pg";
import {
  metric,
  divide,
  percentage,
  type Metric,
  type QueryParameters,
} from "./model";
export async function commercialMetrics(
  c: PoolClient,
  p: QueryParameters,
): Promise<Metric[]> {
  const r = (
    await c.query<{
      opportunities: string;
      sent: string;
      accepted: string;
      rejected: string;
      converted: string;
      quote_total: string;
      responded: string;
      response_microseconds: string;
      median: string | null;
    }>(
      `WITH eligible AS(SELECT * FROM app.quotes WHERE created_at<=$4),
 first_sent AS(SELECT DISTINCT ON (organization_id,series_id) organization_id,series_id,sent_at,total_minor FROM eligible WHERE sent_at IS NOT NULL AND sent_at<=$4 ORDER BY organization_id,series_id,sent_at,revision_no),
 last_sent AS(SELECT DISTINCT ON (organization_id,series_id) organization_id,series_id,status,rejected_at FROM eligible WHERE sent_at IS NOT NULL AND sent_at<=$4 ORDER BY organization_id,series_id,revision_no DESC),
 accepts AS(SELECT * FROM app.quote_acceptances WHERE created_at<=$4 AND accepted_at<=$4),
 cohort AS(SELECT * FROM first_sent WHERE sent_at>=$1 AND sent_at<$2),
 response_facts AS(SELECT organization_id,series_id,rejected_at at FROM eligible WHERE rejected_at IS NOT NULL AND rejected_at<=$4 UNION ALL SELECT organization_id,series_id,accepted_at FROM accepts),
 responses AS(SELECT f.series_id,extract(epoch FROM min(r.at)-f.sent_at)*1000000 microseconds FROM cohort f JOIN response_facts r ON r.organization_id=f.organization_id AND r.series_id=f.series_id AND r.at>=f.sent_at GROUP BY f.series_id,f.sent_at),
 ranked AS(SELECT microseconds,row_number() OVER(ORDER BY microseconds) rn,count(*) OVER() n FROM responses)
 SELECT (SELECT count(*) FROM app.quote_series s WHERE s.created_at>=$1 AND s.created_at<$2 AND s.created_at<=$4 AND EXISTS(SELECT 1 FROM eligible q WHERE q.organization_id=s.organization_id AND q.series_id=s.id))::text opportunities,
 (SELECT count(*) FROM cohort)::text sent,
 (SELECT count(*) FROM accepts WHERE accepted_at>=$1 AND accepted_at<$2)::text accepted,
 (SELECT count(*) FROM last_sent l WHERE l.status='REJECTED' AND l.rejected_at>=$1 AND l.rejected_at<$2 AND NOT EXISTS(SELECT 1 FROM accepts a WHERE a.organization_id=l.organization_id AND a.series_id=l.series_id))::text rejected,
 (SELECT count(*) FROM cohort f WHERE EXISTS(SELECT 1 FROM accepts a WHERE a.organization_id=f.organization_id AND a.series_id=f.series_id))::text converted,
 coalesce((SELECT sum(total_minor) FROM cohort),0)::text quote_total,
 (SELECT count(*) FROM responses)::text responded,coalesce((SELECT trunc(sum(microseconds)) FROM responses),0)::text response_microseconds,
 (SELECT avg(microseconds)/1000000 FROM ranked WHERE rn IN ((n+1)/2,(n+2)/2))::text median
 WHERE $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL`,
      p,
    )
  ).rows[0];
  if (!r) throw Error("ANALYTICS_QUERY_FAILED");
  return [
    metric("MC-009", r.opportunities),
    metric("MC-010", r.sent),
    metric("MC-011", r.accepted),
    metric("MC-012", r.rejected),
    metric("MC-013", percentage(r.converted, r.sent), {
      accepted: r.converted,
      sent: r.sent,
    }),
    metric("MC-014", divide(r.quote_total, r.sent, 0), {
      total_minor: r.quote_total,
      sent: r.sent,
    }),
    metric(
      "MC-015",
      divide(
        r.response_microseconds,
        String(BigInt(r.responded) * 1000000n),
        6,
      ),
      {
        median_seconds: r.median,
        responded: r.responded,
        sent: r.sent,
        censored: String(BigInt(r.sent) - BigInt(r.responded)),
        total_microseconds: r.response_microseconds,
      },
    ),
  ];
}
