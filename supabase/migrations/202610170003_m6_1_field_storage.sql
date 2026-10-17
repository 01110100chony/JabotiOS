BEGIN;
SET LOCAL ROLE app_migrator;
-- Lock-only UPDATE policies cannot mutate jobs/visits; existing transition guards remain authoritative.
CREATE POLICY field_jobs_lock ON app.jobs FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.field_job_scope(id) AND app_private.context_command() IN ('AssignJob','RevokeJobAssignment','AssignVisit','RevokeVisitAssignment','InstantiateChecklist','ScheduleVisit','RescheduleVisit','StartVisit','CompleteVisit','MarkNoShow','CancelVisit','CompleteChecklistItem','UndoChecklistItem','RecordMaterialUsage','VoidMaterialUsage','ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload','GenerateJobPdf','CreateReturnJob')) WITH CHECK(false);
CREATE POLICY field_visits_lock ON app.visits FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command() IN ('AssignVisit','RevokeVisitAssignment')) WITH CHECK(false);
CREATE FUNCTION app_private.object_attachment_count(p_object uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT (SELECT count(*) FROM app.quote_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.job_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.visit_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)
$f$;
CREATE POLICY field_quote_link_authz ON app.quote_attachments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid());
REVOKE ALL ON FUNCTION app_private.object_attachment_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.object_attachment_count(uuid) TO app_user_runtime,app_system_runtime,app_authz_reader;
CREATE POLICY field_object_select ON app.stored_objects FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND((visibility='ASSIGNED_OPERATIONAL' AND app_private.field_object_scope(id)) OR(status='PENDING' AND visibility='ASSIGNED_OPERATIONAL' AND client_operation_id::text=current_setting('app.field_object_operation',true) AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.id=uploader_membership_id AND m.user_id=app_private.context_user()))));
CREATE POLICY field_object_insert ON app.stored_objects FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','GenerateJobPdf') AND status='PENDING' AND intended_use IN ('OPERATIONAL_EVIDENCE','JOB_PDF') AND visibility='ASSIGNED_OPERATIONAL' AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.id=uploader_membership_id AND m.organization_id=stored_objects.organization_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE'));
CREATE POLICY field_object_update ON app.stored_objects FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.field_object_scope(id) AND visibility='ASSIGNED_OPERATIONAL' AND status='PENDING' AND app_private.context_command() IN ('FinalizeUpload','RejectUpload')) WITH CHECK(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.field_object_scope(id) AND visibility='ASSIGNED_OPERATIONAL' AND status IN ('READY','REJECTED'));
CREATE POLICY field_object_lock_select ON app.stored_objects FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.field_member() AND(app_private.field_object_scope(id) OR(status='PENDING' AND visibility='ASSIGNED_OPERATIONAL' AND client_operation_id::text=current_setting('app.field_object_operation',true))) AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload','GenerateJobPdf'));
CREATE POLICY field_object_lock_update ON app.stored_objects FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.field_member() AND(app_private.field_object_scope(id) OR(status='PENDING' AND visibility='ASSIGNED_OPERATIONAL' AND client_operation_id::text=current_setting('app.field_object_operation',true))) AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload','GenerateJobPdf')) WITH CHECK(false);
CREATE FUNCTION app_private.guard_field_attachment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE o app.stored_objects;j uuid; cnt bigint;
BEGIN
 PERFORM app_private.lock_stored_object(NEW.stored_object_id);
 SELECT * INTO o FROM app.stored_objects WHERE organization_id=NEW.organization_id AND id=NEW.stored_object_id;
 IF o.status IS DISTINCT FROM 'PENDING' OR app_private.object_attachment_count(NEW.stored_object_id)<>0 OR o.visibility<>'ASSIGNED_OPERATIONAL' OR
 (NEW.purpose='PDF') IS DISTINCT FROM(o.intended_use='JOB_PDF') OR(NEW.purpose='EVIDENCE' AND o.intended_use<>'OPERATIONAL_EVIDENCE') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_FIELD_ATTACHMENT';END IF;
 IF TG_TABLE_NAME='job_attachments' THEN j=NEW.job_id;ELSE SELECT job_id INTO j FROM app.visits WHERE organization_id=NEW.organization_id AND id=NEW.visit_id;IF NEW.purpose='PDF' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='JOB_PDF_REQUIRES_JOB_LINK';END IF;END IF;
 SELECT attachment_count INTO cnt FROM app_private.field_file_usage(j);
 IF cnt IS NULL OR cnt>=50 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='JOB_ATTACHMENT_LIMIT';END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER job_attachment_guard BEFORE INSERT ON app.job_attachments FOR EACH ROW EXECUTE FUNCTION app_private.guard_field_attachment();
CREATE TRIGGER visit_attachment_guard BEFORE INSERT ON app.visit_attachments FOR EACH ROW EXECUTE FUNCTION app_private.guard_field_attachment();
CREATE OR REPLACE FUNCTION app_private.guard_quote_attachment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE o app.stored_objects;
BEGIN
 PERFORM app_private.lock_stored_object(NEW.stored_object_id);
 SELECT * INTO o FROM app.stored_objects WHERE organization_id=NEW.organization_id AND id=NEW.stored_object_id;
 IF app_private.object_attachment_count(NEW.stored_object_id)<>0 OR o.status IS DISTINCT FROM 'PENDING' OR (NEW.purpose='PDF') IS DISTINCT FROM(o.intended_use='QUOTE_PDF') OR(o.visibility='PRESENTED_QUOTE' AND NEW.purpose<>'PDF') OR o.visibility='ASSIGNED_OPERATIONAL' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_QUOTE_ATTACHMENT';END IF;
 RETURN NEW;
END $f$;
CREATE OR REPLACE FUNCTION app_private.guard_object_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE pdf boolean=false;
BEGIN
 IF app_private.context_mode()='SYSTEM' AND app_private.context_system_operation()='PDF' THEN pdf=app_private.pdf_object_scope(OLD.id);END IF;
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','detected_mime','actual_bytes','checksum_sha256','status','ready_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','detected_mime','actual_bytes','checksum_sha256','status','ready_at']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_OBJECT';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.status<>'PENDING' OR NOT((NEW.status='READY' AND(app_private.context_command()='FinalizeUpload' OR(pdf AND app_private.context_command()='FinalizeQuotePdf'))) OR(NEW.status='REJECTED' AND(app_private.context_command()='RejectUpload' OR(pdf AND app_private.context_command()='ReserveQuotePdf' AND OLD.expires_at<=statement_timestamp())))) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OBJECT_TRANSITION';END IF;
 IF NEW.status='READY' AND(app_private.object_attachment_count(NEW.id)<>1 OR OLD.expires_at<=statement_timestamp()) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OBJECT_RESERVATION';END IF;
 IF NEW.status='REJECTED' AND(NEW.detected_mime IS NOT NULL OR NEW.actual_bytes IS NOT NULL OR NEW.checksum_sha256 IS NOT NULL OR NEW.ready_at IS NOT NULL) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_REJECTED_OBJECT';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION app_private.guard_field_attachment() FROM PUBLIC;
-- Independent Storage decisions use JWT membership/assignment, never the transaction's GUCs.
GRANT SELECT ON app.jobs,app.visits,app.job_assignments,app.visit_assignments,app.job_attachments,app.visit_attachments TO app_storage_reader;
CREATE POLICY storage_field_org ON app.organizations FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=organizations.id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE FUNCTION app_private.storage_field_scope(p_org uuid,p_job uuid,p_visit uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT EXISTS(SELECT 1 FROM app.memberships m JOIN app.organizations g ON g.id=m.organization_id WHERE m.organization_id=p_org AND m.user_id=auth.uid() AND m.status='ACTIVE' AND g.status='ACTIVE' AND g.access_state='ENABLED' AND(m.role IN ('OWNER','MANAGER') OR(m.role='WORKER' AND(EXISTS(SELECT 1 FROM app.job_assignments a WHERE a.organization_id=p_org AND a.job_id=p_job AND a.membership_id=m.id AND a.revoked_at IS NULL) OR(p_visit IS NOT NULL AND EXISTS(SELECT 1 FROM app.visit_assignments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id WHERE a.organization_id=p_org AND a.visit_id=p_visit AND v.job_id=p_job AND a.membership_id=m.id AND a.revoked_at IS NULL))))))
$f$;
CREATE POLICY jobs_storage ON app.jobs FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=jobs.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY visits_storage ON app.visits FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=visits.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY job_assignments_storage ON app.job_assignments FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=job_assignments.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY visit_assignments_storage ON app.visit_assignments FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=visit_assignments.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY job_attachments_storage ON app.job_attachments FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=job_attachments.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY visit_attachments_storage ON app.visit_attachments FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=visit_attachments.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY field_storage_object ON app.stored_objects FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=stored_objects.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE FUNCTION app_private.storage_field_object(p_bucket text,p_key text,p_upload boolean,p_size text,p_mime text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT EXISTS(SELECT 1 FROM app.stored_objects o JOIN(SELECT a.organization_id,a.stored_object_id,a.job_id,NULL::uuid AS visit_id,a.purpose FROM app.job_attachments a UNION ALL SELECT a.organization_id,a.stored_object_id,v.job_id,v.id,a.purpose FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id
 WHERE o.provider_key='SUPABASE' AND o.bucket=p_bucket AND o.object_key=p_key AND o.visibility='ASSIGNED_OPERATIONAL' AND app_private.storage_field_scope(o.organization_id,a.job_id,a.visit_id) AND
 CASE WHEN p_upload THEN o.status='PENDING' AND o.expires_at>statement_timestamp() AND o.intended_use='OPERATIONAL_EVIDENCE' AND a.purpose='EVIDENCE' AND p_mime=o.declared_mime AND CASE WHEN pg_catalog.pg_input_is_valid(p_size,'bigint') THEN p_size::bigint>0 AND p_size::bigint<=o.reserved_bytes ELSE false END AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=o.organization_id AND m.id=o.uploader_membership_id AND m.user_id=auth.uid() AND m.status='ACTIVE') ELSE o.status='READY' AND o.intended_use IN ('OPERATIONAL_EVIDENCE','JOB_PDF') END)
$f$;
-- Keep quote behavior and add the explicit Field route.
RESET ROLE;
ALTER FUNCTION app_private.storage_can_insert(text,text,text,text) OWNER TO app_migrator;
ALTER FUNCTION app_private.storage_can_select(text,text) OWNER TO app_migrator;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.storage_can_insert(p_bucket text,p_key text,p_size text,p_mime text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.storage_field_object(p_bucket,p_key,true,p_size,p_mime) OR EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id JOIN app.memberships m ON m.organization_id=o.organization_id AND m.id=o.uploader_membership_id WHERE o.bucket=p_bucket AND o.object_key=p_key AND o.provider_key='SUPABASE' AND o.status='PENDING' AND o.expires_at>statement_timestamp() AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('OWNER','MANAGER') AND o.intended_use IN ('OPERATIONAL_EVIDENCE','TEXTILE_REFERENCE') AND o.visibility='MANAGEMENT' AND p_mime=o.declared_mime AND CASE WHEN pg_catalog.pg_input_is_valid(p_size,'bigint') THEN p_size::bigint>0 AND p_size::bigint<=o.reserved_bytes ELSE false END AND app_private.storage_member(o.organization_id))
$f$;
CREATE OR REPLACE FUNCTION app_private.storage_can_select(p_bucket text,p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.storage_field_object(p_bucket,p_key,false,NULL,NULL) OR EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id WHERE o.provider_key='SUPABASE' AND o.bucket=p_bucket AND o.object_key=p_key AND o.status='READY' AND o.visibility IN ('MANAGEMENT','PRESENTED_QUOTE') AND app_private.storage_member(o.organization_id))
$f$;
REVOKE ALL ON FUNCTION app_private.storage_field_scope(uuid,uuid,uuid),app_private.storage_field_object(text,text,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.storage_field_scope(uuid,uuid,uuid),app_private.storage_field_object(text,text,boolean,text,text) TO app_storage_reader;
RESET ROLE;
ALTER FUNCTION app_private.object_attachment_count(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.storage_field_scope(uuid,uuid,uuid) OWNER TO app_storage_reader;
ALTER FUNCTION app_private.storage_field_object(text,text,boolean,text,text) OWNER TO app_storage_reader;
ALTER FUNCTION app_private.storage_can_insert(text,text,text,text) OWNER TO app_storage_reader;
ALTER FUNCTION app_private.storage_can_select(text,text) OWNER TO app_storage_reader;
COMMIT;
