BEGIN;
SET LOCAL ROLE app_migrator;
-- Completion replay exposes IDs only to the exact token/generation receipt.
GRANT SELECT(organization_id,principal_mode,principal_key,client_operation_id,command_name,result_ids) ON app.command_receipts TO app_authz_reader;
CREATE POLICY inbox_receipt_authz ON app.command_receipts FOR SELECT TO app_authz_reader USING(session_user='app_system_runtime' AND organization_id=app_private.context_org() AND principal_mode='SYSTEM' AND principal_key='PAYMENT_APPLY' AND client_operation_id::text=app_private.context_claim_token() AND command_name='ApplyWebhookFacts');
CREATE POLICY inbox_completed_authz ON app.webhook_inbox FOR SELECT TO app_authz_reader USING(session_user='app_system_runtime' AND organization_id=app_private.context_org() AND id=app_private.context_claim_id() AND status='PROCESSED' AND claim_generation=app_private.context_claim_generation() AND EXISTS(SELECT 1 FROM app.command_receipts r WHERE r.organization_id=organization_id AND r.result_ids[1]=id AND r.client_operation_id::text=app_private.context_claim_token()));
CREATE FUNCTION app_private.completed_inbox_result(p_id uuid,p_token uuid,p_generation bigint) RETURNS TABLE(result_ids uuid[]) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT r.result_ids FROM app.command_receipts r JOIN app.webhook_inbox i ON i.organization_id=r.organization_id AND i.id=r.result_ids[1] WHERE app_private.context_is_valid() AND app_private.context_system_operation()='PAYMENT_APPLY' AND p_id=app_private.context_claim_id() AND p_token::text=app_private.context_claim_token() AND p_generation=app_private.context_claim_generation() AND r.client_operation_id=p_token AND i.id=p_id AND i.claim_generation=p_generation AND i.status='PROCESSED'
$f$;
REVOKE ALL ON FUNCTION app_private.completed_inbox_result(uuid,uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.completed_inbox_result(uuid,uuid,bigint) TO app_system_runtime;
-- Financial read models keep fee/dispute coverage separate from principal.
CREATE OR REPLACE VIEW app_read.canonical_payment_facts WITH(security_invoker=true) AS
SELECT p.organization_id,p.id payment_id,p.customer_id,p.currency,p.gross_minor,p.confirmed_at,p.source,p.method,p.payer_name_snapshot,p.manual_reference,p.attempt_id FROM app.payments p WHERE NOT EXISTS(SELECT 1 FROM app.financial_corrections c WHERE c.organization_id=p.organization_id AND c.payment_id=p.id AND c.kind='VOID_DUPLICATE');
CREATE VIEW app_read.current_payment_observations WITH(security_invoker=true) AS SELECT o.* FROM app.payment_observations o WHERE NOT EXISTS(SELECT 1 FROM app.payment_observations n WHERE n.organization_id=o.organization_id AND n.supersedes_id=o.id);
GRANT SELECT ON app_read.canonical_payment_facts,app_read.current_payment_observations TO app_user_runtime,app_system_runtime;
RESET ROLE;
ALTER FUNCTION app_private.completed_inbox_result(uuid,uuid,bigint) OWNER TO app_authz_reader;
COMMIT;
