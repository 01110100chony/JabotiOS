BEGIN;
SET LOCAL ROLE app_migrator;
GRANT SELECT(organization_id,payment_id,canonical_payment_id,kind) ON app.financial_corrections TO app_authz_reader;
CREATE POLICY correction_alias_authz ON app.financial_corrections FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND kind='VOID_DUPLICATE' AND EXISTS(SELECT 1 FROM app.external_references e WHERE e.organization_id=financial_corrections.organization_id AND e.payment_id=financial_corrections.payment_id AND e.integration_account_id=app_private.inbox_account() AND e.resource_kind='PAYMENT' AND e.external_resource_id=app_private.inbox_evidence()->>'paymentResourceId'));
RESET ROLE;
CREATE OR REPLACE FUNCTION app_private.system_payment_scope(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.inbox_account() IS NOT NULL AND EXISTS(SELECT 1 FROM app.payments p WHERE p.organization_id=app_private.context_org() AND p.id=p_id AND(
 EXISTS(SELECT 1 FROM app.external_references e LEFT JOIN app.financial_corrections x ON x.organization_id=e.organization_id AND x.payment_id=e.payment_id AND x.kind='VOID_DUPLICATE' WHERE e.organization_id=p.organization_id AND e.integration_account_id=app_private.inbox_account() AND e.resource_kind='PAYMENT' AND(p.id=e.payment_id OR p.id=x.canonical_payment_id) AND e.external_resource_id=app_private.inbox_evidence()->>'paymentResourceId')
 OR(p.customer_id::text=app_private.inbox_evidence()->>'customerId' AND p.gross_minor::text=app_private.inbox_evidence()->>'grossMinor' AND p.currency::text=app_private.inbox_evidence()->>'currency' AND(p.source='MANUAL' OR p.client_operation_id::text=app_private.context_claim_token()))))
$f$;
ALTER FUNCTION app_private.system_payment_scope(uuid) OWNER TO app_authz_reader;
COMMIT;
