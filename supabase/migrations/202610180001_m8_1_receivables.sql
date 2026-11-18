BEGIN;
SET LOCAL ROLE app_migrator;

CREATE TABLE app.receivables (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp() CHECK(isfinite(created_at)),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL, client_operation_id uuid NOT NULL,
 customer_id uuid NOT NULL,
 public_number text NOT NULL CHECK(length(btrim(public_number)) BETWEEN 1 AND 512),
 currency char(3) NOT NULL CHECK(currency='BRL'),
 principal_minor bigint NOT NULL CHECK(principal_minor BETWEEN 1 AND 9000000000000000),
 issued_at timestamptz NOT NULL CHECK(isfinite(issued_at)),
 due_date date NOT NULL CHECK(isfinite(due_date)),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 10000),
 customer_name_snapshot text NOT NULL CHECK(length(btrim(customer_name_snapshot)) BETWEEN 1 AND 200),
 customer_document_snapshot text CHECK(customer_document_snapshot IS NULL OR length(customer_document_snapshot)<=512),
 origin_kind text NOT NULL CHECK(origin_kind IN ('MANUAL','QUOTE','JOB','PRODUCTION_ORDER')),
 origin_key text NOT NULL CHECK(length(btrim(origin_key)) BETWEEN 1 AND 512),
 installment_no integer NOT NULL CHECK(installment_no>0),
 source_quote_id uuid, source_job_id uuid, source_order_id uuid,
 UNIQUE(organization_id,id), UNIQUE(organization_id,id,currency),
 UNIQUE(organization_id,public_number), UNIQUE(organization_id,origin_kind,origin_key,installment_no),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,customer_id) REFERENCES app.customers(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,source_quote_id) REFERENCES app.quotes(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,source_job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,source_order_id) REFERENCES app.production_orders(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK((origin_kind='MANUAL' AND num_nonnulls(source_quote_id,source_job_id,source_order_id)=0)
 OR(origin_kind='QUOTE' AND source_quote_id IS NOT NULL AND source_job_id IS NULL AND source_order_id IS NULL AND origin_key=source_quote_id::text)
 OR(origin_kind='JOB' AND source_quote_id IS NULL AND source_job_id IS NOT NULL AND source_order_id IS NULL AND origin_key=source_job_id::text)
 OR(origin_kind='PRODUCTION_ORDER' AND source_quote_id IS NULL AND source_job_id IS NULL AND source_order_id IS NOT NULL AND origin_key=source_order_id::text))
);
CREATE INDEX receivables_customer_issued_idx ON app.receivables(organization_id,customer_id,issued_at);
CREATE INDEX receivables_due_idx ON app.receivables(organization_id,due_date,id);
CREATE INDEX receivables_issued_idx ON app.receivables(organization_id,issued_at,id);
CREATE INDEX receivables_quote_idx ON app.receivables(organization_id,source_quote_id);
CREATE INDEX receivables_job_idx ON app.receivables(organization_id,source_job_id);
CREATE INDEX receivables_order_idx ON app.receivables(organization_id,source_order_id);
CREATE TRIGGER receivables_immutable BEFORE UPDATE OR DELETE ON app.receivables FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
ALTER TABLE app.receivables ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.receivables FORCE ROW LEVEL SECURITY;

CREATE FUNCTION app_private.finance_management() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_is_valid() AND app_private.context_mode()='USER'
 AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational()
$f$;
REVOKE ALL ON FUNCTION app_private.finance_management() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.finance_management() TO app_user_runtime,app_row_locker;
GRANT SELECT,INSERT ON app.receivables TO app_user_runtime;
CREATE POLICY receivables_select ON app.receivables FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.finance_management());
CREATE POLICY receivables_insert ON app.receivables FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command()='IssueReceivable' AND provenance_source='USER_ENTRY');

CREATE POLICY finance_org_lock_select ON app.organizations FOR SELECT TO app_row_locker USING(id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command()='IssueReceivable');
CREATE POLICY finance_org_lock_update ON app.organizations FOR UPDATE TO app_row_locker USING(id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command()='IssueReceivable') WITH CHECK(false);
GRANT SELECT(id,organization_id),UPDATE(id) ON app.receivables TO app_row_locker;
CREATE POLICY receivables_lock_select ON app.receivables FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command()='IssueReceivable');
CREATE POLICY receivables_lock_update ON app.receivables FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command()='IssueReceivable') WITH CHECK(false);

CREATE VIEW app_read.receivable_balances WITH(security_invoker=true) AS
 SELECT r.organization_id,r.id AS receivable_id,r.customer_id,r.currency,r.principal_minor,
 0::bigint AS allocated_minor,r.principal_minor AS outstanding_minor,'OPEN'::text AS status
 FROM app.receivables r;
GRANT SELECT ON app_read.receivable_balances TO app_user_runtime;
RESET ROLE;

CREATE FUNCTION app_private.lock_financial_rows(kind text,ids uuid[]) RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE locked uuid[];
BEGIN
 IF NOT app_private.finance_management() OR app_private.context_command()<>'IssueReceivable' OR kind IS DISTINCT FROM 'RECEIVABLE'
 OR ids IS NULL OR cardinality(ids)>100 OR array_position(ids,NULL) IS NOT NULL THEN
 RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FINANCIAL_LOCK_DENIED'; END IF;
 SELECT coalesce(array_agg(s.id),'{}'::uuid[]) INTO locked FROM (
 SELECT r.id FROM app.receivables r WHERE r.organization_id=app_private.context_org() AND r.id=ANY(ids) ORDER BY r.id FOR UPDATE OF r) s;
 IF cardinality(locked)<>(SELECT count(DISTINCT v) FROM unnest(ids) v) THEN
 RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FINANCIAL_LOCK_DENIED'; END IF;
 RETURN QUERY SELECT unnest(locked);
END $f$;
ALTER FUNCTION app_private.lock_financial_rows(text,uuid[]) OWNER TO app_row_locker;
REVOKE ALL ON FUNCTION app_private.lock_financial_rows(text,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.lock_financial_rows(text,uuid[]) TO app_user_runtime;
COMMIT;
