BEGIN;
SET LOCAL ROLE app_migrator;
ALTER POLICY inbox_completed_authz ON app.webhook_inbox USING(session_user='app_system_runtime' AND organization_id=app_private.context_org() AND id=app_private.context_claim_id() AND status IN ('PROCESSED','RECONCILIATION') AND claim_generation=app_private.context_claim_generation() AND EXISTS(SELECT 1 FROM app.command_receipts r WHERE r.organization_id=webhook_inbox.organization_id AND r.result_ids[1]=webhook_inbox.id AND r.client_operation_id::text=app_private.context_claim_token()));
RESET ROLE;
DROP FUNCTION app_private.completed_inbox_result(uuid,uuid,bigint);
CREATE FUNCTION app_private.completed_inbox_result(p_id uuid,p_token uuid,p_generation bigint) RETURNS TABLE(result_ids uuid[],outcome text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT r.result_ids,i.status FROM app.command_receipts r JOIN app.webhook_inbox i ON i.organization_id=r.organization_id AND i.id=r.result_ids[1] WHERE app_private.context_is_valid() AND app_private.context_system_operation()='PAYMENT_APPLY' AND p_id=app_private.context_claim_id() AND p_token::text=app_private.context_claim_token() AND p_generation=app_private.context_claim_generation() AND r.client_operation_id=p_token AND i.id=p_id AND i.claim_generation=p_generation AND i.status IN ('PROCESSED','RECONCILIATION')
$f$;
ALTER FUNCTION app_private.completed_inbox_result(uuid,uuid,bigint) OWNER TO app_authz_reader;
REVOKE ALL ON FUNCTION app_private.completed_inbox_result(uuid,uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.completed_inbox_result(uuid,uuid,bigint) TO app_system_runtime;
COMMIT;
