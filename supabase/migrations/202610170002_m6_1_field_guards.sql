BEGIN;
SET LOCAL ROLE app_migrator;
CREATE INDEX jobs_status_idx ON app.jobs(organization_id,status,created_at,id);
CREATE INDEX visits_status_idx ON app.visits(organization_id,status,created_at,id);
CREATE INDEX checklist_job_visit_idx ON app.checklist_items(organization_id,job_id,visit_id);
CREATE INDEX checklist_member_fk_idx ON app.checklist_items(organization_id,done_membership_id);
ALTER TABLE app.jobs ADD CONSTRAINT jobs_text_ck CHECK(length(public_number) BETWEEN 1 AND 512 AND length(title)<=200 AND(description<>'' OR description='') AND(return_reason IS NULL OR length(btrim(return_reason)) BETWEEN 1 AND 10000) AND(delivery_note IS NULL OR length(delivery_note)<=10000) AND(no_visit_exception_reason IS NULL OR length(btrim(no_visit_exception_reason)) BETWEEN 1 AND 10000));
ALTER TABLE app.visits ADD CONSTRAINT visits_notes_ck CHECK((outcome_note IS NULL OR length(outcome_note)<=10000) AND(operational_note IS NULL OR length(operational_note)<=10000));
ALTER TABLE app.checklist_items ADD CONSTRAINT checklist_notes_ck CHECK(note IS NULL OR length(note)<=10000);
-- Every relation also carries its explicit tenant-safe parent FK in addition to strengthened keys.
ALTER TABLE app.jobs ADD CONSTRAINT jobs_previous_fk FOREIGN KEY(organization_id,previous_job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE app.checklist_items ADD CONSTRAINT checklist_visit_fk FOREIGN KEY(organization_id,visit_id) REFERENCES app.visits(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE app.material_usages ADD CONSTRAINT material_visit_fk FOREIGN KEY(organization_id,visit_id) REFERENCES app.visits(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE FUNCTION app_private.guard_field_job() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE loc_customer uuid; req_customer uuid;
BEGIN
 IF NEW.service_location_id IS NOT NULL THEN
 SELECT customer_id INTO loc_customer FROM app.service_locations WHERE organization_id=NEW.organization_id AND id=NEW.service_location_id;
 IF loc_customer IS DISTINCT FROM NEW.customer_id THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='JOB_LOCATION_CUSTOMER_MISMATCH';END IF;
 END IF;
 IF NEW.source_request_id IS NOT NULL THEN
 SELECT customer_id INTO req_customer FROM app.service_requests WHERE organization_id=NEW.organization_id AND id=NEW.source_request_id;
 IF req_customer IS DISTINCT FROM NEW.customer_id THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='JOB_REQUEST_CUSTOMER_MISMATCH';END IF;
 END IF;
 IF TG_OP='INSERT' THEN RETURN NEW;END IF;
 IF (to_jsonb(NEW)-ARRAY['version','updated_at','title','description','address_snapshot','service_location_id','evidence_required_count','status','ready_at','started_at','completed_at','cancelled_at','delivery_acknowledged_at','delivery_note','no_visit_exception_reason']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','title','description','address_snapshot','service_location_id','evidence_required_count','status','ready_at','started_at','completed_at','cancelled_at','delivery_acknowledged_at','delivery_note','no_visit_exception_reason']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_JOB';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.status<>'DRAFT' AND(NEW.title,NEW.description,NEW.address_snapshot,NEW.service_location_id,NEW.evidence_required_count) IS DISTINCT FROM(OLD.title,OLD.description,OLD.address_snapshot,OLD.service_location_id,OLD.evidence_required_count) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='SEALED_JOB_SCOPE';END IF;
 IF OLD.status IN ('COMPLETED','CANCELLED') OR NOT(
 (app_private.context_command()='PrepareJob' AND OLD.status='DRAFT' AND NEW.status='READY') OR
 (app_private.context_command()='StartJob' AND OLD.status IN ('READY','ON_HOLD') AND NEW.status='IN_PROGRESS') OR
 (app_private.context_command()='HoldJob' AND OLD.status IN ('READY','IN_PROGRESS') AND NEW.status='ON_HOLD') OR
 (app_private.context_command()='CompleteJob' AND OLD.status='IN_PROGRESS' AND NEW.status='COMPLETED') OR
 (app_private.context_command()='CancelJob' AND NEW.status='CANCELLED')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_JOB_TRANSITION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.guard_field_visit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','kind','status','scheduled_start','scheduled_end','started_at','completed_at','closed_at','outcome_note','reschedule_count','address_snapshot','operational_note']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','kind','status','scheduled_start','scheduled_end','started_at','completed_at','closed_at','outcome_note','reschedule_count','address_snapshot','operational_note']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_VISIT';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.status<>'SCHEDULED' AND(NEW.kind,NEW.scheduled_start,NEW.scheduled_end,NEW.reschedule_count,NEW.address_snapshot) IS DISTINCT FROM(OLD.kind,OLD.scheduled_start,OLD.scheduled_end,OLD.reschedule_count,OLD.address_snapshot) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='SEALED_VISIT';END IF;
 IF NOT(
 (app_private.context_command()='RescheduleVisit' AND OLD.status='SCHEDULED' AND NEW.status='SCHEDULED' AND NEW.reschedule_count=OLD.reschedule_count+1) OR
 (app_private.context_command()='StartVisit' AND OLD.status='SCHEDULED' AND NEW.status='IN_PROGRESS') OR
 (app_private.context_command()='CompleteVisit' AND OLD.status='IN_PROGRESS' AND NEW.status='COMPLETED') OR
 (app_private.context_command()='MarkNoShow' AND OLD.status='SCHEDULED' AND NEW.status='NO_SHOW') OR
 (app_private.context_command() IN ('CancelVisit','CancelJob') AND OLD.status='SCHEDULED' AND NEW.status='CANCELLED') OR
 (app_private.context_command()='CancelJob' AND OLD.status='IN_PROGRESS' AND NEW.status='COMPLETED')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_VISIT_TRANSITION';END IF;
 IF app_private.active_role()='WORKER' AND (NEW.scheduled_start,NEW.scheduled_end,NEW.reschedule_count,NEW.address_snapshot) IS DISTINCT FROM(OLD.scheduled_start,OLD.scheduled_end,OLD.reschedule_count,OLD.address_snapshot) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FORBIDDEN';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.guard_field_assignment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','revoked_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','revoked_at']) OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_ASSIGNMENT';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.guard_field_checklist() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','done','done_at','done_membership_id','note']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','done','done_at','done_membership_id','note']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_CHECKLIST_DEFINITION';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF NOT EXISTS(SELECT 1 FROM app.jobs j WHERE j.organization_id=OLD.organization_id AND j.id=OLD.job_id AND j.status NOT IN ('COMPLETED','CANCELLED')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='JOB_CLOSED';END IF;
 IF(app_private.context_command()='CompleteChecklistItem' AND(OLD.done OR NOT NEW.done)) OR(app_private.context_command()='UndoChecklistItem' AND(NOT OLD.done OR NEW.done)) OR app_private.context_command() NOT IN ('CompleteChecklistItem','UndoChecklistItem') THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_CHECKLIST_TRANSITION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.guard_field_material() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','voided_at','void_reason']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','voided_at','void_reason']) OR OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL OR app_private.context_command()<>'VoidMaterialUsage' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_MATERIAL_USAGE';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE TRIGGER jobs_guard BEFORE INSERT OR UPDATE ON app.jobs FOR EACH ROW EXECUTE FUNCTION app_private.guard_field_job();
CREATE TRIGGER visits_guard BEFORE UPDATE ON app.visits FOR EACH ROW EXECUTE FUNCTION app_private.guard_field_visit();
CREATE TRIGGER job_assignment_guard BEFORE UPDATE ON app.job_assignments FOR EACH ROW EXECUTE FUNCTION app_private.guard_field_assignment();
CREATE TRIGGER visit_assignment_guard BEFORE UPDATE ON app.visit_assignments FOR EACH ROW EXECUTE FUNCTION app_private.guard_field_assignment();
CREATE TRIGGER checklist_guard BEFORE UPDATE ON app.checklist_items FOR EACH ROW EXECUTE FUNCTION app_private.guard_field_checklist();
CREATE TRIGGER material_guard BEFORE UPDATE ON app.material_usages FOR EACH ROW EXECUTE FUNCTION app_private.guard_field_material();
CREATE TRIGGER jobs_no_delete BEFORE DELETE ON app.jobs FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER visits_no_delete BEFORE DELETE ON app.visits FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER job_assignments_no_delete BEFORE DELETE ON app.job_assignments FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER visit_assignments_no_delete BEFORE DELETE ON app.visit_assignments FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER checklist_items_no_delete BEFORE DELETE ON app.checklist_items FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER material_usages_no_delete BEFORE DELETE ON app.material_usages FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
REVOKE ALL ON FUNCTION app_private.guard_field_job(),app_private.guard_field_visit(),app_private.guard_field_assignment(),app_private.guard_field_checklist(),app_private.guard_field_material() FROM PUBLIC;
-- Quota sees the full tenant even when uploader has visit-only visibility.
CREATE FUNCTION app_private.field_file_usage(p_job uuid) RETURNS TABLE(used_bytes numeric,quota_bytes bigint,attachment_count bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce((SELECT sum(o.reserved_bytes) FROM app.stored_objects o WHERE o.organization_id=app_private.context_org() AND o.status IN ('PENDING','READY')),0),g.object_quota_bytes,
 (SELECT count(*) FROM(SELECT a.stored_object_id FROM app.job_attachments a WHERE a.organization_id=g.id AND a.job_id=p_job UNION ALL SELECT a.stored_object_id FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id WHERE a.organization_id=g.id AND v.job_id=p_job) links)
 FROM app.organizations g WHERE g.id=app_private.context_org() AND app_private.field_job_scope(p_job)
$f$;
GRANT SELECT(object_quota_bytes) ON app.organizations TO app_authz_reader;
GRANT SELECT(organization_id,id,reserved_bytes,status) ON app.stored_objects TO app_authz_reader;
CREATE POLICY field_object_authz ON app.stored_objects FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.field_member());
REVOKE ALL ON FUNCTION app_private.field_file_usage(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.field_file_usage(uuid) TO app_user_runtime;
RESET ROLE;
ALTER FUNCTION app_private.field_file_usage(uuid) OWNER TO app_authz_reader;
COMMIT;
