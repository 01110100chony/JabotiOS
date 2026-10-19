BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.guard_m12_mutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE allowed text[];
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='DOMAIN_DELETE_FORBIDDEN';END IF;
 allowed=CASE TG_TABLE_NAME WHEN 'integration_accounts' THEN ARRAY['status','secret_locator','revoked_at'] WHEN 'payment_attempts' THEN ARRAY['status','external_resource_id','expires_at'] WHEN 'reconciliation_cases' THEN ARRAY['candidate_payment_id','status','resolved_payment_id','resolved_at','resolution_note','evidence_summary'] END;
 IF(to_jsonb(NEW)-(allowed||ARRAY['version','updated_at'])) IS DISTINCT FROM(to_jsonb(OLD)-(allowed||ARRAY['version','updated_at'])) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_EXTERNAL_FIELD';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF TG_TABLE_NAME='integration_accounts' AND OLD.status='REVOKED' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='REVOKED_ACCOUNT_SEALED';END IF;
 IF TG_TABLE_NAME='payment_attempts' AND(to_jsonb(OLD)->>'external_resource_id' IS NOT NULL AND((to_jsonb(NEW)->>'external_resource_id') IS DISTINCT FROM(to_jsonb(OLD)->>'external_resource_id') OR(to_jsonb(NEW)->>'expires_at') IS DISTINCT FROM(to_jsonb(OLD)->>'expires_at'))) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='ATTEMPT_ORIGIN_SEALED';END IF;
 IF TG_TABLE_NAME='reconciliation_cases' AND OLD.status<>'PENDING' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='RECONCILIATION_ALREADY_RESOLVED';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
ALTER POLICY cases_system_resolve ON app.reconciliation_cases WITH CHECK(organization_id=app_private.context_org() AND integration_account_id=app_private.inbox_account() AND((status='DISTINCT' AND app_private.system_payment_scope(resolved_payment_id)) OR(status='PENDING' AND app_private.system_payment_scope(candidate_payment_id))));
ALTER POLICY payments_system_insert ON app.payments WITH CHECK(organization_id=app_private.context_org() AND app_private.inbox_account() IS NOT NULL AND app_private.context_command()='ApplyWebhookFacts' AND app_private.inbox_evidence()->>'kind'='CONFIRMATION' AND source='PSP' AND provenance_source='PROVIDER' AND customer_id::text=app_private.inbox_evidence()->>'customerId' AND gross_minor::text=app_private.inbox_evidence()->>'grossMinor' AND currency::text=app_private.inbox_evidence()->>'currency' AND client_operation_id::text=app_private.context_claim_token());
ALTER POLICY payment_reversals_system_insert ON app.payment_reversals WITH CHECK(organization_id=app_private.context_org() AND app_private.system_payment_scope(payment_id) AND app_private.context_command()='ApplyWebhookFacts' AND app_private.inbox_evidence()->>'kind'='REVERSAL' AND amount_minor::text=app_private.inbox_evidence()->>'amountMinor' AND currency::text=app_private.inbox_evidence()->>'currency' AND kind=app_private.inbox_evidence()->>'reversalKind');
ALTER POLICY payment_restorations_system_insert ON app.payment_restorations WITH CHECK(organization_id=app_private.context_org() AND app_private.system_payment_scope(payment_id) AND app_private.context_command()='ApplyWebhookFacts' AND app_private.inbox_evidence()->>'kind'='RESTORATION' AND amount_minor::text=app_private.inbox_evidence()->>'amountMinor' AND currency::text=app_private.inbox_evidence()->>'currency');
ALTER POLICY observations_system_insert ON app.payment_observations WITH CHECK(organization_id=app_private.context_org() AND integration_account_id=app_private.inbox_account() AND app_private.system_payment_scope(payment_id) AND app_private.context_command()='ApplyWebhookFacts' AND((app_private.inbox_evidence()->>'kind'='OBSERVATION' AND kind=app_private.inbox_evidence()->>'observationKind') OR(app_private.inbox_evidence()->>'kind'='CONFIRMATION' AND kind='CONFIRMATION_EVIDENCE')));
RESET ROLE;
-- Authorization must independently require a live claim, even as completion DTO
-- policies permit the definer to read a processed row for exact receipt replay.
CREATE OR REPLACE FUNCTION app_private.inbox_account() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT i.integration_account_id FROM app.webhook_inbox i WHERE app_private.context_is_valid() AND app_private.context_system_operation() IN ('PAYMENT_APPLY','RECONCILE') AND i.id=app_private.context_claim_id() AND i.organization_id=app_private.context_org() AND i.status='CLAIMED' AND i.claim_token::text=app_private.context_claim_token() AND i.claim_generation=app_private.context_claim_generation() AND i.lease_until>clock_timestamp()
$f$;
ALTER FUNCTION app_private.inbox_account() OWNER TO app_authz_reader;
COMMIT;
