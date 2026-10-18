BEGIN;
ALTER FUNCTION app_private.lock_financial_rows(text,uuid[]) OWNER TO app_migrator;
SET LOCAL ROLE app_migrator;
CREATE TABLE app.payments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp() CHECK(isfinite(created_at)),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,customer_id uuid NOT NULL,
 currency char(3) NOT NULL CHECK(currency='BRL'),gross_minor bigint NOT NULL CHECK(gross_minor BETWEEN 1 AND 9000000000000000),
 confirmed_at timestamptz NOT NULL CHECK(isfinite(confirmed_at)),source text NOT NULL CHECK(source IN ('MANUAL','PSP')),
 method text NOT NULL CHECK(method IN ('PIX','CASH','TRANSFER','BOLETO','CARD','OTHER')),
 payer_name_snapshot text NOT NULL CHECK(length(btrim(payer_name_snapshot)) BETWEEN 1 AND 200),
 manual_reference text CHECK(manual_reference IS NULL OR length(btrim(manual_reference)) BETWEEN 1 AND 512),
 UNIQUE(organization_id,id),UNIQUE(organization_id,id,currency),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,customer_id) REFERENCES app.customers(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX payments_customer_confirmed_idx ON app.payments(organization_id,customer_id,confirmed_at);
CREATE INDEX payments_confirmed_idx ON app.payments(organization_id,confirmed_at,id);
CREATE TABLE app.payment_allocations (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp() CHECK(isfinite(created_at)),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,payment_id uuid NOT NULL,receivable_id uuid NOT NULL,
 currency char(3) NOT NULL CHECK(currency='BRL'),amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 9000000000000000),
 effective_at timestamptz NOT NULL CHECK(isfinite(effective_at)),
 third_party_reason text CHECK(third_party_reason IS NULL OR length(btrim(third_party_reason)) BETWEEN 1 AND 10000),
 UNIQUE(organization_id,id),UNIQUE(organization_id,payment_id,id,currency),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,payment_id,currency) REFERENCES app.payments(organization_id,id,currency) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,receivable_id,currency) REFERENCES app.receivables(organization_id,id,currency) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX allocations_payment_effective_idx ON app.payment_allocations(organization_id,payment_id,effective_at,id);
CREATE INDEX allocations_receivable_effective_idx ON app.payment_allocations(organization_id,receivable_id,effective_at,id);
CREATE TABLE app.payment_attachments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp() CHECK(isfinite(created_at)),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,payment_id uuid NOT NULL,stored_object_id uuid NOT NULL,
 purpose text NOT NULL CHECK(purpose='RECEIPT'),attached_at timestamptz NOT NULL CHECK(isfinite(attached_at)),
 UNIQUE(organization_id,id),UNIQUE(organization_id,stored_object_id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,payment_id) REFERENCES app.payments(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,stored_object_id) REFERENCES app.stored_objects(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX payment_attachments_payment_idx ON app.payment_attachments(organization_id,payment_id);
CREATE TRIGGER payments_immutable BEFORE UPDATE OR DELETE ON app.payments FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE TRIGGER allocations_immutable BEFORE UPDATE OR DELETE ON app.payment_allocations FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE TRIGGER payment_attachments_immutable BEFORE UPDATE OR DELETE ON app.payment_attachments FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
ALTER TABLE app.payments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.payments FORCE ROW LEVEL SECURITY;
ALTER TABLE app.payment_allocations ENABLE ROW LEVEL SECURITY;ALTER TABLE app.payment_allocations FORCE ROW LEVEL SECURITY;
ALTER TABLE app.payment_attachments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.payment_attachments FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON app.payments,app.payment_allocations,app.payment_attachments TO app_user_runtime;
CREATE POLICY payments_select ON app.payments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.finance_management());
CREATE POLICY payments_insert ON app.payments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command()='RecordManualPayment' AND source='MANUAL' AND provenance_source='USER_ENTRY');
CREATE POLICY allocations_select ON app.payment_allocations FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.finance_management());
CREATE POLICY allocations_insert ON app.payment_allocations FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('RecordManualPayment','AllocatePayment') AND provenance_source='USER_ENTRY');
CREATE POLICY payment_attachments_select ON app.payment_attachments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.finance_management());
CREATE POLICY payment_attachments_insert ON app.payment_attachments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject') AND purpose='RECEIPT');
ALTER POLICY finance_org_lock_select ON app.organizations USING(id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('IssueReceivable','RecordManualPayment','AllocatePayment'));
ALTER POLICY finance_org_lock_update ON app.organizations USING(id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('IssueReceivable','RecordManualPayment','AllocatePayment'));
ALTER POLICY receivables_lock_select ON app.receivables USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('IssueReceivable','RecordManualPayment','AllocatePayment'));
ALTER POLICY receivables_lock_update ON app.receivables USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('IssueReceivable','RecordManualPayment','AllocatePayment'));
GRANT SELECT(id,organization_id),UPDATE(id) ON app.payments TO app_row_locker;
CREATE POLICY payments_lock_select ON app.payments FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('RecordManualPayment','AllocatePayment'));
CREATE POLICY payments_lock_update ON app.payments FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('RecordManualPayment','AllocatePayment')) WITH CHECK(false);
CREATE OR REPLACE FUNCTION app_private.lock_financial_rows(kind text,ids uuid[]) RETURNS SETOF uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE locked uuid[];
BEGIN
 IF NOT app_private.finance_management() OR app_private.context_command() NOT IN ('IssueReceivable','RecordManualPayment','AllocatePayment') OR kind IS NULL OR kind NOT IN ('PAYMENT','RECEIVABLE') OR ids IS NULL OR cardinality(ids)>100 OR array_position(ids,NULL) IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FINANCIAL_LOCK_DENIED';END IF;
 CASE kind
 WHEN 'PAYMENT' THEN SELECT coalesce(array_agg(s.id),'{}'::uuid[]) INTO locked FROM(SELECT p.id FROM app.payments p WHERE p.organization_id=app_private.context_org() AND p.id=ANY(ids) ORDER BY p.id FOR UPDATE OF p)s;
 WHEN 'RECEIVABLE' THEN SELECT coalesce(array_agg(s.id),'{}'::uuid[]) INTO locked FROM(SELECT r.id FROM app.receivables r WHERE r.organization_id=app_private.context_org() AND r.id=ANY(ids) ORDER BY r.id FOR UPDATE OF r)s;
 END CASE;
 IF cardinality(locked)<>(SELECT count(DISTINCT v) FROM unnest(ids)v) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FINANCIAL_LOCK_DENIED';END IF;
 RETURN QUERY SELECT unnest(locked);
END $f$;
CREATE VIEW app_read.payment_balances WITH(security_invoker=true) AS
 SELECT p.organization_id,p.id AS payment_id,p.customer_id,p.currency,p.gross_minor,0::bigint AS reversed_minor,coalesce(a.amount,0)::bigint AS allocated_minor,(p.gross_minor-coalesce(a.amount,0))::bigint AS unallocated_minor,'CONFIRMED'::text AS status
 FROM app.payments p LEFT JOIN(SELECT organization_id,payment_id,sum(amount_minor) AS amount FROM app.payment_allocations GROUP BY organization_id,payment_id)a ON a.organization_id=p.organization_id AND a.payment_id=p.id;
CREATE OR REPLACE VIEW app_read.receivable_balances WITH(security_invoker=true) AS
 SELECT r.organization_id,r.id AS receivable_id,r.customer_id,r.currency,r.principal_minor,coalesce(a.amount,0)::bigint AS allocated_minor,(r.principal_minor-coalesce(a.amount,0))::bigint AS outstanding_minor,
 CASE WHEN coalesce(a.amount,0)=r.principal_minor THEN 'PAID' WHEN coalesce(a.amount,0)>0 THEN 'PARTIALLY_PAID' ELSE 'OPEN' END::text AS status
 FROM app.receivables r LEFT JOIN(SELECT organization_id,receivable_id,sum(amount_minor) AS amount FROM app.payment_allocations GROUP BY organization_id,receivable_id)a ON a.organization_id=r.organization_id AND a.receivable_id=r.id;
CREATE VIEW app_read.canonical_payment_facts WITH(security_invoker=true) AS SELECT organization_id,id AS payment_id,customer_id,currency,gross_minor,confirmed_at,source,method,payer_name_snapshot,manual_reference FROM app.payments;
GRANT SELECT ON app_read.payment_balances,app_read.canonical_payment_facts TO app_user_runtime;
RESET ROLE;
ALTER FUNCTION app_private.lock_financial_rows(text,uuid[]) OWNER TO app_row_locker;
COMMIT;
