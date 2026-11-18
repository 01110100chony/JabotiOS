BEGIN;
DO $r$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_storage_reader') THEN
 CREATE ROLE app_storage_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
 END IF;
END $r$;
ALTER ROLE app_storage_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
SET LOCAL ROLE app_migrator;
CREATE TABLE app.stored_objects (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provider_key text NOT NULL CHECK(provider_key='SUPABASE'),bucket text NOT NULL CHECK(bucket='jabotios-private'),object_key text NOT NULL CHECK(length(object_key) BETWEEN 1 AND 512),
 declared_mime text NOT NULL CHECK(declared_mime IN ('application/pdf','image/jpeg','image/png','image/webp')),detected_mime text,
 reserved_bytes bigint NOT NULL CHECK(reserved_bytes>0 AND reserved_bytes<=15728640),actual_bytes bigint,checksum_sha256 bytea,
 status text NOT NULL CHECK(status IN ('PENDING','READY','REJECTED','DELETED')),uploader_membership_id uuid,
 intended_use text NOT NULL CHECK(intended_use IN ('QUOTE_PDF','JOB_PDF','PAYMENT_RECEIPT','OPERATIONAL_EVIDENCE','TEXTILE_REFERENCE')),
 visibility text NOT NULL CHECK(visibility IN ('MANAGEMENT','ASSIGNED_OPERATIONAL','PRESENTED_QUOTE')),expires_at timestamptz NOT NULL,ready_at timestamptz,deleted_at timestamptz,
 replacement_of_id uuid,retention_policy_id uuid NOT NULL,retain_until timestamptz,legal_hold boolean NOT NULL DEFAULT false,
 UNIQUE(organization_id,id),UNIQUE(provider_key,bucket,object_key),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,uploader_membership_id) REFERENCES app.memberships(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,replacement_of_id) REFERENCES app.stored_objects(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,retention_policy_id) REFERENCES app.retention_policies(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(actual_bytes IS NULL OR(actual_bytes>0 AND actual_bytes<=reserved_bytes)),CHECK(checksum_sha256 IS NULL OR octet_length(checksum_sha256)=32),
 CHECK(status<>'READY' OR(actual_bytes IS NOT NULL AND detected_mime IS NOT NULL AND checksum_sha256 IS NOT NULL AND ready_at IS NOT NULL)),
 CHECK(detected_mime IS NULL OR detected_mime=declared_mime),CHECK((status='DELETED')=(deleted_at IS NOT NULL)),
 CHECK(declared_mime='application/pdf' OR reserved_bytes<=12582912),
 CHECK(intended_use<>'PAYMENT_RECEIPT' OR visibility='MANAGEMENT'),
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND isfinite(expires_at)),
 CHECK((ready_at IS NULL OR isfinite(ready_at)) AND(deleted_at IS NULL OR isfinite(deleted_at)) AND(retain_until IS NULL OR isfinite(retain_until)))
);
CREATE INDEX objects_pending_idx ON app.stored_objects(organization_id,status,expires_at,id) WHERE status='PENDING';
CREATE INDEX objects_uploader_idx ON app.stored_objects(organization_id,uploader_membership_id);
CREATE INDEX objects_replacement_idx ON app.stored_objects(organization_id,replacement_of_id);
CREATE INDEX objects_retention_idx ON app.stored_objects(organization_id,retention_policy_id);
CREATE TABLE app.quote_attachments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 quote_id uuid NOT NULL,stored_object_id uuid NOT NULL,purpose text NOT NULL CHECK(purpose IN ('PDF','EVIDENCE','REFERENCE')),attached_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 UNIQUE(organization_id,id),UNIQUE(organization_id,stored_object_id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,quote_id) REFERENCES app.quotes(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,stored_object_id) REFERENCES app.stored_objects(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(isfinite(created_at) AND isfinite(attached_at))
);
CREATE INDEX quote_attachments_quote_idx ON app.quote_attachments(organization_id,quote_id);
ALTER TABLE app.stored_objects ENABLE ROW LEVEL SECURITY;ALTER TABLE app.stored_objects FORCE ROW LEVEL SECURITY;
ALTER TABLE app.quote_attachments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.quote_attachments FORCE ROW LEVEL SECURITY;
CREATE FUNCTION app_private.object_user_scope() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_is_valid() AND app_private.context_mode()='USER' AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational()
$f$;
REVOKE ALL ON FUNCTION app_private.object_user_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.object_user_scope() TO app_user_runtime,app_row_locker;
GRANT SELECT,INSERT,UPDATE ON app.stored_objects TO app_user_runtime;
GRANT SELECT,INSERT ON app.quote_attachments TO app_user_runtime;
CREATE POLICY object_select ON app.stored_objects FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.object_user_scope());
CREATE POLICY object_insert ON app.stored_objects FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.object_user_scope() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject') AND status='PENDING' AND intended_use IN ('QUOTE_PDF','OPERATIONAL_EVIDENCE','TEXTILE_REFERENCE') AND visibility IN ('MANAGEMENT','PRESENTED_QUOTE') AND uploader_membership_id IS NOT NULL AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=stored_objects.organization_id AND m.id=uploader_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE'));
CREATE POLICY object_update ON app.stored_objects FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.object_user_scope() AND app_private.context_command() IN ('FinalizeUpload','RejectUpload') AND status='PENDING') WITH CHECK(organization_id=app_private.context_org() AND app_private.object_user_scope() AND status IN ('READY','REJECTED'));
CREATE POLICY quote_link_select ON app.quote_attachments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.object_user_scope() AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.id=quote_id AND q.organization_id=quote_attachments.organization_id) AND EXISTS(SELECT 1 FROM app.stored_objects o WHERE o.id=stored_object_id AND o.organization_id=quote_attachments.organization_id));
CREATE POLICY quote_link_insert ON app.quote_attachments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.object_user_scope() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject') AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.id=quote_id AND q.organization_id=quote_attachments.organization_id) AND EXISTS(SELECT 1 FROM app.stored_objects o WHERE o.id=stored_object_id AND o.organization_id=quote_attachments.organization_id AND o.status='PENDING'));
CREATE FUNCTION app_private.guard_object_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','detected_mime','actual_bytes','checksum_sha256','status','ready_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','detected_mime','actual_bytes','checksum_sha256','status','ready_at']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_OBJECT';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.status<>'PENDING' OR NEW.status NOT IN ('READY','REJECTED') OR(app_private.context_command()='FinalizeUpload') IS DISTINCT FROM(NEW.status='READY') OR app_private.context_command() NOT IN ('FinalizeUpload','RejectUpload') THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OBJECT_TRANSITION';END IF;
 IF NEW.status='READY' AND(NOT EXISTS(SELECT 1 FROM app.quote_attachments a WHERE a.organization_id=NEW.organization_id AND a.stored_object_id=NEW.id) OR OLD.expires_at<=statement_timestamp()) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OBJECT_RESERVATION';END IF;
 IF NEW.status='REJECTED' AND(NEW.detected_mime IS NOT NULL OR NEW.actual_bytes IS NOT NULL OR NEW.checksum_sha256 IS NOT NULL OR NEW.ready_at IS NOT NULL) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_REJECTED_OBJECT';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE TRIGGER object_guard BEFORE UPDATE ON app.stored_objects FOR EACH ROW EXECUTE FUNCTION app_private.guard_object_update();
CREATE TRIGGER object_no_delete BEFORE DELETE ON app.stored_objects FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER quote_attachment_no_change BEFORE UPDATE OR DELETE ON app.quote_attachments FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE FUNCTION app_private.guard_quote_attachment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE o app.stored_objects;
BEGIN
 SELECT * INTO o FROM app.stored_objects WHERE organization_id=NEW.organization_id AND id=NEW.stored_object_id;
 IF o.status IS DISTINCT FROM 'PENDING' OR (NEW.purpose='PDF') IS DISTINCT FROM(o.intended_use='QUOTE_PDF') OR(o.visibility='PRESENTED_QUOTE' AND NEW.purpose<>'PDF') THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_QUOTE_ATTACHMENT';END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER quote_attachment_guard BEFORE INSERT ON app.quote_attachments FOR EACH ROW EXECUTE FUNCTION app_private.guard_quote_attachment();
REVOKE ALL ON FUNCTION app_private.guard_object_update(),app_private.guard_quote_attachment() FROM PUBLIC;
GRANT SELECT,UPDATE(id) ON app.stored_objects TO app_row_locker;
CREATE POLICY object_lock_select ON app.stored_objects FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.object_user_scope() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload'));
CREATE POLICY object_lock_update ON app.stored_objects FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.object_user_scope() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload')) WITH CHECK(organization_id=app_private.context_org());
CREATE FUNCTION app_private.lock_stored_object(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 PERFORM o.id FROM app.stored_objects o WHERE o.organization_id=app_private.context_org() AND o.id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='OBJECT_NOT_FOUND';END IF;
END $f$;
REVOKE ALL ON FUNCTION app_private.lock_stored_object(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.lock_stored_object(uuid) TO app_user_runtime;
CREATE POLICY organization_object_lock_select ON app.organizations FOR SELECT TO app_row_locker USING(app_private.context_is_valid() AND id=app_private.context_org() AND app_private.object_user_scope() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload'));
CREATE POLICY organization_object_lock ON app.organizations FOR UPDATE TO app_row_locker USING(app_private.context_is_valid() AND id=app_private.context_org() AND app_private.object_user_scope() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload')) WITH CHECK(app_private.context_is_valid() AND id=app_private.context_org());
RESET ROLE;
ALTER FUNCTION app_private.lock_stored_object(uuid) OWNER TO app_row_locker;
COMMIT;
