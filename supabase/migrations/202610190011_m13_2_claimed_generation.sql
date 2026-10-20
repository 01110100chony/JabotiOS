BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.context_is_valid() RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_org() IS NOT NULL AND app_private.context_command() IS NOT NULL AND CASE app_private.context_mode()
 WHEN 'USER' THEN session_user='app_user_runtime' AND app_private.context_user() IS NOT NULL AND app_private.context_capability() IS NULL AND app_private.context_system_operation() IS NULL AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL
 WHEN 'SYSTEM' THEN session_user='app_system_runtime' AND app_private.context_user() IS NULL AND app_private.context_capability() IS NULL AND(
 (app_private.context_system_operation()='PLATFORM_ACCESS' AND app_private.context_command()='SetAdministrativeAccess' AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL)
 OR(app_private.context_system_operation()='WEBHOOK_INGEST' AND app_private.context_command() IN ('PersistVerifiedWebhook','ResolveAuthenticatedWebhookAccount') AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL AND app_private.context_account() IS NOT NULL)
 OR(app_private.context_system_operation() IN ('PAYMENT_APPLY','RECONCILE') AND app_private.context_command() IN ('ApplyWebhookFacts','ReadClaimedInbox','FinalizeInbox') AND app_private.context_claim_id() IS NOT NULL AND pg_catalog.pg_input_is_valid(app_private.context_claim_token(),'uuid') AND app_private.context_claim_generation()>0)
 OR(app_private.context_system_operation()='RECURRENCE' AND app_private.context_command()='GenerateOccurrences' AND app_private.context_claim_id() IS NOT NULL AND pg_catalog.pg_input_is_valid(app_private.context_claim_token(),'uuid') AND app_private.context_claim_generation()>0)
 OR(app_private.context_system_operation() IN ('OUTBOX_DELIVER','PDF') AND app_private.context_claim_id() IS NOT NULL AND pg_catalog.pg_input_is_valid(app_private.context_claim_token(),'uuid') AND app_private.context_claim_generation()>0 AND((app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command() IN ('ReadClaimedOutbox','FinalizeOutbox')) OR(app_private.context_system_operation()='PDF' AND app_private.context_command() IN ('ReadQuotePdf','ReserveQuotePdf','FinalizeQuotePdf','ReadJobPdf','FinalizeJobPdf')))))
 WHEN 'PUBLIC_CAPABILITY' THEN session_user='app_public_runtime' AND app_private.context_user() IS NULL AND app_private.context_capability() IS NOT NULL AND app_private.context_system_operation() IS NULL AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL AND app_private.context_command() IN ('ResolvePresentedQuoteCapability','AcceptQuote')
 ELSE false END
$f$;
CREATE FUNCTION app_private.recurrence_message() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT m.payload FROM app.outbox_messages m WHERE app_private.context_is_valid() AND app_private.context_system_operation()='RECURRENCE'
 AND m.organization_id=app_private.context_org() AND m.id=app_private.context_claim_id() AND m.status='CLAIMED'
 AND m.claim_token::text=app_private.context_claim_token() AND m.claim_generation=app_private.context_claim_generation() AND m.lease_until>clock_timestamp()
 AND m.message_type='RECURRENCE_GENERATE' AND m.payload_version=1 AND jsonb_typeof(m.payload)='object'
 AND pg_catalog.pg_input_is_valid(m.payload->>'ruleId','uuid') AND pg_catalog.pg_input_is_valid(m.payload->>'throughDate','date')
 AND pg_catalog.pg_input_is_valid(m.payload->>'revisionNo','integer')
$f$;
REVOKE ALL ON FUNCTION app_private.recurrence_message() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.recurrence_message() TO app_system_runtime,app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_is_valid(),app_private.context_system_operation() TO app_authz_reader;
RESET ROLE;
ALTER FUNCTION app_private.recurrence_message() OWNER TO app_authz_reader;
SET LOCAL ROLE app_migrator;
GRANT SELECT ON app.recurrence_rules,app.recurrence_occurrences TO app_system_runtime;
GRANT UPDATE(generated_through,version) ON app.recurrence_rules TO app_system_runtime;
GRANT INSERT ON app.recurrence_occurrences,app.outbox_messages TO app_system_runtime;
GRANT UPDATE(status,snoozed_until,version) ON app.recurrence_occurrences TO app_system_runtime;
CREATE POLICY recurrence_rule_system_select ON app.recurrence_rules FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND id=(app_private.recurrence_message()->>'ruleId')::uuid AND app_private.organization_is_operational());
CREATE POLICY recurrence_rule_system_update ON app.recurrence_rules FOR UPDATE TO app_system_runtime USING(organization_id=app_private.context_org() AND id=(app_private.recurrence_message()->>'ruleId')::uuid AND app_private.organization_is_operational()) WITH CHECK(organization_id=app_private.context_org() AND id=(app_private.recurrence_message()->>'ruleId')::uuid);
CREATE POLICY recurrence_occurrence_system_select ON app.recurrence_occurrences FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND rule_id=(app_private.recurrence_message()->>'ruleId')::uuid);
CREATE POLICY recurrence_occurrence_system_insert ON app.recurrence_occurrences FOR INSERT TO app_system_runtime WITH CHECK(organization_id=app_private.context_org() AND rule_id=(app_private.recurrence_message()->>'ruleId')::uuid AND rule_revision_no=(app_private.recurrence_message()->>'revisionNo')::integer AND nominal_due_date<=(app_private.recurrence_message()->>'throughDate')::date AND provenance_source='SYSTEM' AND client_operation_id::text=app_private.context_claim_token() AND status='DUE' AND app_private.organization_is_operational());
CREATE POLICY recurrence_occurrence_system_update ON app.recurrence_occurrences FOR UPDATE TO app_system_runtime USING(organization_id=app_private.context_org() AND rule_id=(app_private.recurrence_message()->>'ruleId')::uuid AND status='SNOOZED') WITH CHECK(organization_id=app_private.context_org() AND rule_id=(app_private.recurrence_message()->>'ruleId')::uuid AND status='DUE');
CREATE POLICY recurrence_system_org_select ON app.organizations FOR SELECT TO app_row_locker USING(id=app_private.context_org() AND app_private.recurrence_message() IS NOT NULL AND app_private.organization_is_operational());
CREATE POLICY recurrence_system_org_update ON app.organizations FOR UPDATE TO app_row_locker USING(id=app_private.context_org() AND app_private.recurrence_message() IS NOT NULL AND app_private.organization_is_operational()) WITH CHECK(false);
CREATE POLICY recurrence_outbox_insert ON app.outbox_messages FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command() IN ('CreateRecurrenceRule','EditFutureRecurrenceRule') AND scope='TENANT' AND message_type='RECURRENCE_GENERATE' AND payload_version=1 AND status='READY' AND attempts=0 AND claim_generation=0 AND EXISTS(SELECT 1 FROM app.recurrence_rules r WHERE r.id::text=payload->>'ruleId' AND r.revision_no::text=payload->>'revisionNo' AND r.status='ACTIVE'));
CREATE POLICY recurrence_outbox_system_insert ON app.outbox_messages FOR INSERT TO app_system_runtime WITH CHECK(organization_id=app_private.context_org() AND scope='TENANT' AND message_type='RECURRENCE_GENERATE' AND payload_version=1 AND payload->>'ruleId'=app_private.recurrence_message()->>'ruleId' AND payload->>'revisionNo'=app_private.recurrence_message()->>'revisionNo' AND status='READY' AND attempts=0 AND claim_generation=0 AND available_at>clock_timestamp() AND provenance_source='SYSTEM' AND client_operation_id::text=app_private.context_claim_token());
CREATE POLICY recurrence_retention_select ON app.retention_policies FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND data_class='AUDIT' AND app_private.recurrence_message() IS NOT NULL);
CREATE POLICY recurrence_audit_restrict ON app.audit_events AS RESTRICTIVE FOR INSERT TO app_system_runtime WITH CHECK(app_private.context_system_operation()<>'RECURRENCE' OR(app_private.recurrence_message() IS NOT NULL AND command_name='GenerateOccurrences' AND target_kind='RECURRENCE' AND target_id::text=app_private.recurrence_message()->>'ruleId' AND client_operation_id::text=app_private.context_claim_token()));
CREATE POLICY recurrence_receipt_read_restrict ON app.command_receipts AS RESTRICTIVE FOR SELECT TO app_system_runtime USING(app_private.context_system_operation()<>'RECURRENCE' OR(app_private.recurrence_message() IS NOT NULL AND command_name='GenerateOccurrences' AND client_operation_id::text=app_private.context_claim_token()));
CREATE POLICY recurrence_receipt_insert_restrict ON app.command_receipts AS RESTRICTIVE FOR INSERT TO app_system_runtime WITH CHECK(app_private.context_system_operation()<>'RECURRENCE' OR(app_private.recurrence_message() IS NOT NULL AND command_name='GenerateOccurrences' AND result_kind='RECURRENCE' AND result_ids[1]::text=app_private.recurrence_message()->>'ruleId' AND client_operation_id::text=app_private.context_claim_token()));
-- SQL scope is bounded by the durable horizon, independently of the processor.
CREATE FUNCTION app_private.guard_recurrence_cursor_scope() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF app_private.context_mode()='SYSTEM' AND(NEW.generated_through>(app_private.recurrence_message()->>'throughDate')::date OR NEW.revision_no<>(app_private.recurrence_message()->>'revisionNo')::integer) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='RECURRENCE_HORIZON_DENIED';END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION app_private.guard_recurrence_cursor_scope() FROM PUBLIC;
CREATE TRIGGER recurrence_cursor_scope BEFORE UPDATE ON app.recurrence_rules FOR EACH ROW EXECUTE FUNCTION app_private.guard_recurrence_cursor_scope();
COMMIT;
