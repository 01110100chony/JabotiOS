BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE VIEW app_read.recurrence_lineage WITH(security_invoker=true) AS
 SELECT o.organization_id,o.id AS occurrence_id,o.rule_id,o.customer_id,o.nominal_due_date,o.status,
 o.converted_request_id,o.converted_job_id,o.converted_order_id,
 coalesce(r.ids,'{}'::uuid[]) AS request_ids,coalesce(s.ids,'{}'::uuid[]) AS series_ids,
 coalesce(j.ids,'{}'::uuid[]) AS job_ids,coalesce(p.ids,'{}'::uuid[]) AS order_ids,
 coalesce(f.ids,'{}'::uuid[]) AS receivable_ids
 FROM app.recurrence_occurrences o
 LEFT JOIN(SELECT organization_id,recurrence_occurrence_id,array_agg(id ORDER BY id) AS ids FROM app.service_requests WHERE recurrence_occurrence_id IS NOT NULL GROUP BY organization_id,recurrence_occurrence_id) r ON(r.organization_id,r.recurrence_occurrence_id)=(o.organization_id,o.id)
 LEFT JOIN(SELECT organization_id,recurrence_occurrence_id,array_agg(id ORDER BY id) AS ids FROM app.quote_series WHERE recurrence_occurrence_id IS NOT NULL GROUP BY organization_id,recurrence_occurrence_id) s ON(s.organization_id,s.recurrence_occurrence_id)=(o.organization_id,o.id)
 LEFT JOIN(SELECT organization_id,recurrence_occurrence_id,array_agg(id ORDER BY id) AS ids FROM app.jobs WHERE recurrence_occurrence_id IS NOT NULL GROUP BY organization_id,recurrence_occurrence_id) j ON(j.organization_id,j.recurrence_occurrence_id)=(o.organization_id,o.id)
 LEFT JOIN(SELECT organization_id,recurrence_occurrence_id,array_agg(id ORDER BY id) AS ids FROM app.production_orders WHERE recurrence_occurrence_id IS NOT NULL GROUP BY organization_id,recurrence_occurrence_id) p ON(p.organization_id,p.recurrence_occurrence_id)=(o.organization_id,o.id)
 LEFT JOIN(SELECT organization_id,recurrence_occurrence_id,array_agg(id ORDER BY id) AS ids FROM app.receivables WHERE recurrence_occurrence_id IS NOT NULL GROUP BY organization_id,recurrence_occurrence_id) f ON(f.organization_id,f.recurrence_occurrence_id)=(o.organization_id,o.id);
COMMIT;
