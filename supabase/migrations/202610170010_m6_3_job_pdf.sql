BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.context_is_valid() RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_org() IS NOT NULL AND app_private.context_command() IS NOT NULL AND CASE app_private.context_mode()
 WHEN 'USER' THEN session_user='app_user_runtime' AND app_private.context_user() IS NOT NULL AND app_private.context_capability() IS NULL AND app_private.context_system_operation() IS NULL AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL
 WHEN 'SYSTEM' THEN session_user='app_system_runtime' AND app_private.context_user() IS NULL AND app_private.context_capability() IS NULL AND(
 (app_private.context_system_operation()='PLATFORM_ACCESS' AND app_private.context_command()='SetAdministrativeAccess' AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL)
 OR(app_private.context_system_operation() IN ('OUTBOX_DELIVER','PDF') AND app_private.context_claim_id() IS NOT NULL AND pg_catalog.pg_input_is_valid(app_private.context_claim_token(),'uuid') AND app_private.context_claim_generation()>0 AND((app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command() IN ('ReadClaimedOutbox','FinalizeOutbox')) OR(app_private.context_system_operation()='PDF' AND app_private.context_command() IN ('ReadQuotePdf','ReserveQuotePdf','FinalizeQuotePdf','ReadJobPdf','FinalizeJobPdf')))))
 WHEN 'PUBLIC_CAPABILITY' THEN session_user='app_public_runtime' AND app_private.context_user() IS NULL AND app_private.context_capability() IS NOT NULL AND app_private.context_system_operation() IS NULL AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL AND app_private.context_command() IN ('ResolvePresentedQuoteCapability','AcceptQuote')
 ELSE false END
$f$;
CREATE FUNCTION app_private.job_pdf_object_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT CASE WHEN pg_catalog.pg_input_is_valid(m.payload->>'objectId','uuid') AND pg_catalog.pg_input_is_valid(m.payload->>'jobId','uuid') AND m.payload->>'snapshotSha256'~'^[0-9a-f]{64}$' AND m.payload->'snapshot'->>'templateVersion'='job-v1' AND m.payload->'snapshot'->>'jobId'=m.payload->>'jobId' THEN (m.payload->>'objectId')::uuid ELSE NULL END
 FROM app.outbox_messages m WHERE app_private.context_is_valid() AND session_user='app_system_runtime' AND (app_private.context_system_operation()='PDF' AND app_private.context_command() IN ('ReadJobPdf','FinalizeJobPdf') OR app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command()='FinalizeOutbox') AND m.organization_id=app_private.context_org() AND m.id=app_private.context_claim_id() AND m.status='CLAIMED' AND m.claim_token::text=app_private.context_claim_token() AND m.claim_generation=app_private.context_claim_generation() AND m.lease_until>clock_timestamp() AND m.message_type='JOB_PDF' AND m.payload_version=1
$f$;
CREATE FUNCTION app_private.job_pdf_job_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT (m.payload->>'jobId')::uuid FROM app.outbox_messages m WHERE m.organization_id=app_private.context_org() AND m.id=app_private.context_claim_id() AND app_private.job_pdf_object_id() IS NOT NULL
$f$;
CREATE POLICY job_pdf_object_authz ON app.stored_objects FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND id=app_private.job_pdf_object_id());
CREATE FUNCTION app_private.job_pdf_scope(p_object uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT p_object=app_private.job_pdf_object_id() AND app_private.organization_is_operational() AND EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.job_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE o.organization_id=app_private.context_org() AND o.id=p_object AND o.intended_use='JOB_PDF' AND o.visibility='ASSIGNED_OPERATIONAL' AND a.purpose='PDF' AND a.job_id=app_private.job_pdf_job_id())
$f$;
REVOKE ALL ON FUNCTION app_private.job_pdf_object_id(),app_private.job_pdf_job_id(),app_private.job_pdf_scope(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.job_pdf_object_id(),app_private.job_pdf_job_id(),app_private.job_pdf_scope(uuid) TO app_system_runtime,app_authz_reader,app_row_locker;
CREATE POLICY outbox_job_pdf_insert ON app.outbox_messages FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command()='GenerateJobPdf' AND message_type='JOB_PDF' AND payload_version=1 AND status='READY' AND attempts=0 AND retry_limit=8 AND claim_generation=0);
CREATE POLICY job_pdf_object_select ON app.stored_objects FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND app_private.job_pdf_scope(id));
CREATE POLICY job_pdf_object_update ON app.stored_objects FOR UPDATE TO app_system_runtime USING(organization_id=app_private.context_org() AND app_private.job_pdf_scope(id) AND status='PENDING' AND app_private.context_command()='FinalizeJobPdf') WITH CHECK(organization_id=app_private.context_org() AND app_private.job_pdf_scope(id) AND status='READY');
CREATE POLICY job_pdf_object_lock_select ON app.stored_objects FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.job_pdf_scope(id));
CREATE POLICY job_pdf_object_lock_update ON app.stored_objects FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.job_pdf_scope(id)) WITH CHECK(false);
CREATE POLICY job_pdf_org_lock_select ON app.organizations FOR SELECT TO app_row_locker USING(id=app_private.context_org() AND app_private.job_pdf_scope(app_private.job_pdf_object_id()));
CREATE POLICY job_pdf_org_lock_update ON app.organizations FOR UPDATE TO app_row_locker USING(id=app_private.context_org() AND app_private.job_pdf_scope(app_private.job_pdf_object_id())) WITH CHECK(false);
CREATE POLICY job_pdf_retention ON app.retention_policies FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND data_class='AUDIT' AND app_private.job_pdf_scope(app_private.job_pdf_object_id()));
DROP POLICY audit_pdf_restrict ON app.audit_events;
CREATE POLICY audit_pdf_restrict ON app.audit_events AS RESTRICTIVE FOR INSERT TO app_system_runtime WITH CHECK(app_private.context_system_operation()<>'PDF' OR target_kind='stored_object' AND((app_private.pdf_object_scope(target_id) AND command_name IN ('ReserveQuotePdf','FinalizeQuotePdf') AND source IN ('files.reserve_quote_pdf','files.finalize_quote_pdf','files.expired_quote_pdf')) OR(app_private.job_pdf_scope(target_id) AND command_name='FinalizeJobPdf' AND source='files.finalize_job_pdf')));
DROP POLICY receipt_pdf_select_restrict ON app.command_receipts;
CREATE POLICY receipt_pdf_select_restrict ON app.command_receipts AS RESTRICTIVE FOR SELECT TO app_system_runtime USING(app_private.context_system_operation()<>'PDF' OR(result_kind='stored_object' AND client_operation_id::text=app_private.context_claim_token() AND(result_ids[2]=app_private.pdf_quote_id() OR result_ids[2]=app_private.job_pdf_job_id())));
DROP POLICY receipt_pdf_insert_restrict ON app.command_receipts;
CREATE POLICY receipt_pdf_insert_restrict ON app.command_receipts AS RESTRICTIVE FOR INSERT TO app_system_runtime WITH CHECK(app_private.context_system_operation()<>'PDF' OR(result_kind='stored_object' AND client_operation_id::text=app_private.context_claim_token() AND((result_ids[2]=app_private.pdf_quote_id() AND app_private.pdf_object_scope(result_ids[1])) OR(result_ids[2]=app_private.job_pdf_job_id() AND app_private.job_pdf_scope(result_ids[1])))));
-- Generated documents can only become READY through their current durable PDF claim.
CREATE POLICY generated_job_pdf_user_update ON app.stored_objects AS RESTRICTIVE FOR UPDATE TO app_user_runtime USING(intended_use<>'JOB_PDF' OR app_private.field_management() AND app_private.context_command()='RejectUpload') WITH CHECK(intended_use<>'JOB_PDF' OR app_private.field_management() AND status='REJECTED');
CREATE OR REPLACE FUNCTION app_private.guard_object_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE pdf boolean=false;job_pdf boolean=false;
BEGIN
 IF app_private.context_mode()='SYSTEM' AND app_private.context_system_operation()='PDF' THEN pdf=app_private.pdf_object_scope(OLD.id);job_pdf=app_private.job_pdf_scope(OLD.id);END IF;
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','detected_mime','actual_bytes','checksum_sha256','status','ready_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','detected_mime','actual_bytes','checksum_sha256','status','ready_at']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_OBJECT';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.status<>'PENDING' OR NOT((NEW.status='READY' AND((app_private.context_command()='FinalizeUpload' AND OLD.intended_use<>'JOB_PDF') OR(pdf AND app_private.context_command()='FinalizeQuotePdf') OR(job_pdf AND app_private.context_command()='FinalizeJobPdf'))) OR(NEW.status='REJECTED' AND(app_private.context_command()='RejectUpload' OR(pdf AND app_private.context_command()='ReserveQuotePdf' AND OLD.expires_at<=statement_timestamp())))) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OBJECT_TRANSITION';END IF;
 IF NEW.status='READY' AND(app_private.object_attachment_count(NEW.id)<>1 OR OLD.expires_at<=statement_timestamp()) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OBJECT_RESERVATION';END IF;
 IF NEW.status='REJECTED' AND(NEW.detected_mime IS NOT NULL OR NEW.actual_bytes IS NOT NULL OR NEW.checksum_sha256 IS NOT NULL OR NEW.ready_at IS NOT NULL) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_REJECTED_OBJECT';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.guard_job_pdf_outbox_completion() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NEW.message_type='JOB_PDF' AND NEW.status='DONE' AND OLD.status IS DISTINCT FROM 'DONE' THEN
  IF NOT EXISTS(SELECT 1 FROM app.stored_objects o WHERE o.id=app_private.job_pdf_object_id() AND app_private.job_pdf_scope(o.id) AND o.status='READY' AND o.checksum_sha256 IS NOT NULL) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='JOB_PDF_NOT_READY';END IF;
 END IF;RETURN NEW;
END $f$;
CREATE TRIGGER job_pdf_outbox_completion BEFORE UPDATE ON app.outbox_messages FOR EACH ROW EXECUTE FUNCTION app_private.guard_job_pdf_outbox_completion();
REVOKE ALL ON FUNCTION app_private.guard_job_pdf_outbox_completion() FROM PUBLIC;
RESET ROLE;
ALTER FUNCTION app_private.job_pdf_object_id() OWNER TO app_authz_reader;
ALTER FUNCTION app_private.job_pdf_job_id() OWNER TO app_authz_reader;
ALTER FUNCTION app_private.job_pdf_scope(uuid) OWNER TO app_authz_reader;
COMMIT;
