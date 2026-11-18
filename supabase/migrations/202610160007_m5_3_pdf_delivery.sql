BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.context_is_valid() RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_org() IS NOT NULL AND app_private.context_command() IS NOT NULL AND CASE app_private.context_mode()
 WHEN 'USER' THEN session_user='app_user_runtime' AND app_private.context_user() IS NOT NULL AND app_private.context_capability() IS NULL AND app_private.context_system_operation() IS NULL AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL
 WHEN 'SYSTEM' THEN session_user='app_system_runtime' AND app_private.context_user() IS NULL AND app_private.context_capability() IS NULL AND(
 (app_private.context_system_operation()='PLATFORM_ACCESS' AND app_private.context_command()='SetAdministrativeAccess' AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL)
 OR(app_private.context_system_operation() IN ('OUTBOX_DELIVER','PDF') AND app_private.context_claim_id() IS NOT NULL AND pg_catalog.pg_input_is_valid(app_private.context_claim_token(),'uuid') AND app_private.context_claim_generation()>0 AND((app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command() IN ('ReadClaimedOutbox','FinalizeOutbox')) OR(app_private.context_system_operation()='PDF' AND app_private.context_command() IN ('ReadQuotePdf','ReserveQuotePdf','FinalizeQuotePdf')))))
 ELSE false END
$f$;
GRANT SELECT(object_quota_bytes) ON app.organizations TO app_authz_reader;
GRANT SELECT(payload,payload_version,message_type) ON app.outbox_messages TO app_authz_reader;
GRANT SELECT(id,organization_id,snapshot_sha256,sent_at) ON app.quotes TO app_authz_reader;
GRANT SELECT(id,organization_id,reserved_bytes,status,intended_use,visibility) ON app.stored_objects TO app_authz_reader;
GRANT SELECT(organization_id,quote_id,stored_object_id,purpose) ON app.quote_attachments TO app_authz_reader;
CREATE FUNCTION app_private.pdf_quote_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT CASE WHEN pg_catalog.pg_input_is_valid(m.payload->>'quoteId','uuid') AND m.payload->>'snapshotSha256' ~ '^[0-9a-f]{64}$' THEN(m.payload->>'quoteId')::uuid ELSE NULL END FROM app.outbox_messages m
 WHERE app_private.context_is_valid() AND session_user='app_system_runtime' AND (app_private.context_system_operation()='PDF' OR(app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command()='FinalizeOutbox')) AND m.id=app_private.context_claim_id() AND m.organization_id=app_private.context_org() AND m.status='CLAIMED' AND m.claim_token::text=app_private.context_claim_token() AND m.claim_generation=app_private.context_claim_generation() AND m.lease_until>clock_timestamp() AND m.message_type='QUOTE_PDF' AND m.payload_version=1
$f$;
CREATE FUNCTION app_private.pdf_snapshot_hash() RETURNS bytea LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT CASE WHEN m.payload->>'snapshotSha256' ~ '^[0-9a-f]{64}$' THEN decode(m.payload->>'snapshotSha256','hex') ELSE NULL END FROM app.outbox_messages m WHERE m.organization_id=app_private.context_org() AND m.id=app_private.context_claim_id() AND app_private.pdf_quote_id() IS NOT NULL
$f$;
CREATE POLICY quote_pdf_authz_select ON app.quotes FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND id=app_private.pdf_quote_id());
CREATE POLICY object_pdf_authz_select ON app.stored_objects FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.pdf_quote_id() IS NOT NULL);
CREATE POLICY link_pdf_authz_select ON app.quote_attachments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND quote_id=app_private.pdf_quote_id());
CREATE FUNCTION app_private.pdf_quote_scope(p_quote uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.pdf_quote_id()=p_quote AND app_private.organization_is_operational() AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.id=p_quote AND q.organization_id=app_private.context_org() AND q.sent_at IS NOT NULL AND q.snapshot_sha256=app_private.pdf_snapshot_hash())
$f$;
CREATE FUNCTION app_private.pdf_object_scope(p_object uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.pdf_quote_scope(app_private.pdf_quote_id()) AND EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE o.organization_id=app_private.context_org() AND o.id=p_object AND o.intended_use='QUOTE_PDF' AND o.visibility='PRESENTED_QUOTE' AND a.quote_id=app_private.pdf_quote_id() AND a.purpose='PDF')
$f$;
CREATE FUNCTION app_private.pdf_quota() RETURNS TABLE(used_bytes numeric,quota_bytes bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce((SELECT sum(o.reserved_bytes) FROM app.stored_objects o WHERE o.organization_id=app_private.context_org() AND o.status IN ('PENDING','READY')),0),g.object_quota_bytes FROM app.organizations g WHERE g.id=app_private.context_org() AND app_private.pdf_quote_scope(app_private.pdf_quote_id())
$f$;
REVOKE ALL ON FUNCTION app_private.pdf_quote_id(),app_private.pdf_snapshot_hash(),app_private.pdf_quote_scope(uuid),app_private.pdf_object_scope(uuid),app_private.pdf_quota() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.pdf_quote_id(),app_private.pdf_snapshot_hash(),app_private.pdf_quote_scope(uuid),app_private.pdf_object_scope(uuid),app_private.pdf_quota() TO app_system_runtime,app_authz_reader,app_row_locker;
GRANT SELECT ON app.quotes,app.stored_objects,app.quote_attachments TO app_system_runtime;
GRANT INSERT ON app.stored_objects,app.quote_attachments TO app_system_runtime;
GRANT UPDATE ON app.stored_objects TO app_system_runtime;
CREATE POLICY quote_pdf_system_select ON app.quotes FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND app_private.pdf_quote_scope(id));
CREATE POLICY object_pdf_system_select ON app.stored_objects FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND app_private.pdf_quote_scope(app_private.pdf_quote_id()) AND(app_private.pdf_object_scope(id) OR(status='PENDING' AND intended_use='QUOTE_PDF' AND visibility='PRESENTED_QUOTE' AND client_operation_id::text=app_private.context_claim_token())));
CREATE POLICY object_pdf_system_insert ON app.stored_objects FOR INSERT TO app_system_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.context_command()='ReserveQuotePdf' AND app_private.pdf_quote_scope(app_private.pdf_quote_id()) AND intended_use='QUOTE_PDF' AND visibility='PRESENTED_QUOTE' AND declared_mime='application/pdf' AND status='PENDING' AND uploader_membership_id IS NULL AND provenance_source='SYSTEM' AND client_operation_id::text=app_private.context_claim_token());
CREATE POLICY object_pdf_system_update ON app.stored_objects FOR UPDATE TO app_system_runtime USING(organization_id=app_private.context_org() AND app_private.pdf_object_scope(id) AND status='PENDING' AND app_private.context_command() IN ('ReserveQuotePdf','FinalizeQuotePdf')) WITH CHECK(organization_id=app_private.context_org() AND app_private.pdf_object_scope(id) AND status IN ('READY','REJECTED'));
CREATE POLICY link_pdf_system_select ON app.quote_attachments FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND quote_id=app_private.pdf_quote_id() AND purpose='PDF' AND app_private.pdf_object_scope(stored_object_id));
CREATE POLICY link_pdf_system_insert ON app.quote_attachments FOR INSERT TO app_system_runtime WITH CHECK(organization_id=app_private.context_org() AND quote_id=app_private.pdf_quote_id() AND purpose='PDF' AND app_private.context_command()='ReserveQuotePdf' AND app_private.pdf_quote_scope(quote_id) AND EXISTS(SELECT 1 FROM app.stored_objects o WHERE o.id=stored_object_id AND o.organization_id=quote_attachments.organization_id AND o.status='PENDING' AND o.intended_use='QUOTE_PDF' AND o.client_operation_id::text=app_private.context_claim_token()));
CREATE POLICY object_pdf_lock_select ON app.stored_objects FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.pdf_object_scope(id));
CREATE POLICY object_pdf_lock_update ON app.stored_objects FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.pdf_object_scope(id)) WITH CHECK(false);
CREATE POLICY org_pdf_lock_select ON app.organizations FOR SELECT TO app_row_locker USING(id=app_private.context_org() AND app_private.pdf_quote_scope(app_private.pdf_quote_id()));
CREATE POLICY org_pdf_lock_update ON app.organizations FOR UPDATE TO app_row_locker USING(id=app_private.context_org() AND app_private.pdf_quote_scope(app_private.pdf_quote_id())) WITH CHECK(false);
CREATE POLICY retention_pdf_select ON app.retention_policies FOR SELECT TO app_system_runtime USING(organization_id=app_private.context_org() AND data_class IN ('AUDIT','ISSUED_DOCUMENT') AND app_private.pdf_quote_scope(app_private.pdf_quote_id()));
CREATE POLICY audit_pdf_restrict ON app.audit_events AS RESTRICTIVE FOR INSERT TO app_system_runtime WITH CHECK(app_private.context_system_operation()<>'PDF' OR(app_private.pdf_object_scope(target_id) AND target_kind='stored_object' AND command_name IN ('ReserveQuotePdf','FinalizeQuotePdf') AND source IN ('files.reserve_quote_pdf','files.finalize_quote_pdf','files.expired_quote_pdf')));
CREATE POLICY receipt_pdf_select_restrict ON app.command_receipts AS RESTRICTIVE FOR SELECT TO app_system_runtime USING(app_private.context_system_operation()<>'PDF' OR(result_kind='stored_object' AND result_ids[2]=app_private.pdf_quote_id() AND client_operation_id::text=app_private.context_claim_token()));
CREATE POLICY receipt_pdf_insert_restrict ON app.command_receipts AS RESTRICTIVE FOR INSERT TO app_system_runtime WITH CHECK(app_private.context_system_operation()<>'PDF' OR(result_kind='stored_object' AND result_ids[2]=app_private.pdf_quote_id() AND app_private.pdf_object_scope(result_ids[1]) AND client_operation_id::text=app_private.context_claim_token()));
DROP POLICY object_insert ON app.stored_objects;
CREATE POLICY object_insert ON app.stored_objects FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.object_user_scope() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject') AND status='PENDING' AND intended_use IN ('OPERATIONAL_EVIDENCE','TEXTILE_REFERENCE') AND visibility='MANAGEMENT' AND uploader_membership_id IS NOT NULL AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=stored_objects.organization_id AND m.id=uploader_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE'));
DROP POLICY object_update ON app.stored_objects;
CREATE POLICY object_update ON app.stored_objects FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.object_user_scope() AND intended_use<>'QUOTE_PDF' AND app_private.context_command() IN ('FinalizeUpload','RejectUpload') AND status='PENDING') WITH CHECK(organization_id=app_private.context_org() AND app_private.object_user_scope() AND intended_use<>'QUOTE_PDF' AND status IN ('READY','REJECTED'));
DROP POLICY quote_link_insert ON app.quote_attachments;
CREATE POLICY quote_link_insert ON app.quote_attachments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.object_user_scope() AND purpose<>'PDF' AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject') AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.id=quote_id AND q.organization_id=quote_attachments.organization_id) AND EXISTS(SELECT 1 FROM app.stored_objects o WHERE o.id=stored_object_id AND o.organization_id=quote_attachments.organization_id AND o.status='PENDING' AND o.intended_use<>'QUOTE_PDF'));
CREATE OR REPLACE FUNCTION app_private.guard_object_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE pdf boolean=false;
BEGIN
 IF app_private.context_mode()='SYSTEM' AND app_private.context_system_operation()='PDF' THEN pdf=app_private.pdf_object_scope(OLD.id);END IF;
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','detected_mime','actual_bytes','checksum_sha256','status','ready_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','detected_mime','actual_bytes','checksum_sha256','status','ready_at']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_OBJECT';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.status<>'PENDING' OR NOT((NEW.status='READY' AND(app_private.context_command()='FinalizeUpload' OR(pdf AND app_private.context_command()='FinalizeQuotePdf'))) OR(NEW.status='REJECTED' AND(app_private.context_command()='RejectUpload' OR(pdf AND app_private.context_command()='ReserveQuotePdf' AND OLD.expires_at<=statement_timestamp())))) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OBJECT_TRANSITION';END IF;
 IF NEW.status='READY' AND(NOT EXISTS(SELECT 1 FROM app.quote_attachments a WHERE a.organization_id=NEW.organization_id AND a.stored_object_id=NEW.id) OR OLD.expires_at<=statement_timestamp()) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OBJECT_RESERVATION';END IF;
 IF NEW.status='REJECTED' AND(NEW.detected_mime IS NOT NULL OR NEW.actual_bytes IS NOT NULL OR NEW.checksum_sha256 IS NOT NULL OR NEW.ready_at IS NOT NULL) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_REJECTED_OBJECT';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.quote_pdf_ready_for_finalization() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.pdf_quote_scope(app_private.pdf_quote_id()) AND EXISTS(SELECT 1 FROM app.quote_attachments a JOIN app.stored_objects o ON o.organization_id=a.organization_id AND o.id=a.stored_object_id WHERE a.organization_id=app_private.context_org() AND a.quote_id=app_private.pdf_quote_id() AND a.purpose='PDF' AND o.intended_use='QUOTE_PDF' AND o.visibility='PRESENTED_QUOTE' AND o.status='READY')
$f$;
REVOKE ALL ON FUNCTION app_private.quote_pdf_ready_for_finalization() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.quote_pdf_ready_for_finalization() TO app_system_runtime;
CREATE FUNCTION app_private.guard_quote_pdf_outbox_completion() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NEW.message_type='QUOTE_PDF' AND NEW.status='DONE' AND(OLD.status IS DISTINCT FROM 'DONE') THEN
  IF app_private.quote_pdf_ready_for_finalization() IS DISTINCT FROM true THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='QUOTE_PDF_NOT_READY';END IF;
 END IF;RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION app_private.guard_quote_pdf_outbox_completion() FROM PUBLIC;
CREATE TRIGGER quote_pdf_outbox_completion BEFORE UPDATE ON app.outbox_messages FOR EACH ROW EXECUTE FUNCTION app_private.guard_quote_pdf_outbox_completion();
RESET ROLE;
GRANT EXECUTE ON FUNCTION app_private.lock_stored_object(uuid) TO app_system_runtime;
ALTER FUNCTION app_private.quote_pdf_ready_for_finalization() OWNER TO app_authz_reader;
ALTER FUNCTION app_private.pdf_quote_id() OWNER TO app_authz_reader;
ALTER FUNCTION app_private.pdf_snapshot_hash() OWNER TO app_authz_reader;
ALTER FUNCTION app_private.pdf_quote_scope(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.pdf_object_scope(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.pdf_quota() OWNER TO app_authz_reader;
COMMIT;
