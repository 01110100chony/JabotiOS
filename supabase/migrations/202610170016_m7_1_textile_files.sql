BEGIN;
ALTER FUNCTION app_private.object_attachment_count(uuid) OWNER TO app_migrator;
SET LOCAL ROLE app_migrator;
CREATE FUNCTION app_private.textile_object_scope(p_object uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.field_member() AND(EXISTS(SELECT 1 FROM app.production_order_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object AND app_private.textile_order_scope(a.order_id)) OR EXISTS(SELECT 1 FROM app.production_operation_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object AND app_private.textile_operation_scope(a.operation_id)))
$f$;
CREATE OR REPLACE FUNCTION app_private.object_attachment_count(p_object uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT(SELECT count(*) FROM app.quote_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.job_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.visit_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.production_order_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.production_operation_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)
$f$;
CREATE POLICY textile_object_select ON app.stored_objects FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND visibility='ASSIGNED_OPERATIONAL' AND(app_private.textile_object_scope(id) OR(status='PENDING' AND client_operation_id::text=current_setting('app.textile_object_operation',true))) AND(status='READY' OR app_private.field_management() OR EXISTS(SELECT 1 FROM app.memberships m WHERE m.id=uploader_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE')));
CREATE POLICY textile_object_insert ON app.stored_objects FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_member() AND status='PENDING' AND intended_use IN ('OPERATIONAL_EVIDENCE','TEXTILE_REFERENCE') AND visibility='ASSIGNED_OPERATIONAL' AND app_private.context_command() IN ('ReserveUpload','ReplaceObject') AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=stored_objects.organization_id AND m.id=uploader_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE'));
CREATE POLICY textile_object_update ON app.stored_objects FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_object_scope(id) AND status='PENDING' AND visibility='ASSIGNED_OPERATIONAL' AND app_private.context_command() IN ('FinalizeUpload','RejectUpload') AND(app_private.field_management() OR EXISTS(SELECT 1 FROM app.memberships m WHERE m.id=uploader_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE'))) WITH CHECK(organization_id=app_private.context_org() AND app_private.textile_object_scope(id) AND visibility='ASSIGNED_OPERATIONAL' AND status IN ('READY','REJECTED'));
CREATE POLICY textile_object_lock_select ON app.stored_objects FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.field_member() AND(app_private.textile_object_scope(id) OR(status='PENDING' AND client_operation_id::text=current_setting('app.textile_object_operation',true))) AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload'));
CREATE POLICY textile_object_lock_update ON app.stored_objects FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.field_member() AND(app_private.textile_object_scope(id) OR(status='PENDING' AND client_operation_id::text=current_setting('app.textile_object_operation',true))) AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload')) WITH CHECK(false);
CREATE FUNCTION app_private.textile_file_usage(p_order uuid) RETURNS TABLE(used_bytes numeric,quota_bytes bigint,attachment_count bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce((SELECT sum(o.reserved_bytes) FROM app.stored_objects o WHERE o.organization_id=g.id AND o.status IN ('PENDING','READY')),0),g.object_quota_bytes,
 (SELECT count(*) FROM(SELECT a.stored_object_id FROM app.production_order_attachments a WHERE a.organization_id=g.id AND a.order_id=p_order UNION ALL SELECT a.stored_object_id FROM app.production_operation_attachments a JOIN app.production_operations o ON o.organization_id=a.organization_id AND o.id=a.operation_id WHERE a.organization_id=g.id AND o.order_id=p_order) a)
 FROM app.organizations g WHERE g.id=app_private.context_org() AND app_private.textile_order_scope(p_order)
$f$;
CREATE FUNCTION app_private.guard_textile_attachment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE o app.stored_objects;
BEGIN
 PERFORM app_private.lock_stored_object(NEW.stored_object_id);
 SELECT * INTO o FROM app.stored_objects WHERE organization_id=NEW.organization_id AND id=NEW.stored_object_id;
 IF o.status IS DISTINCT FROM 'PENDING' OR o.visibility IS DISTINCT FROM 'ASSIGNED_OPERATIONAL' OR app_private.object_attachment_count(NEW.stored_object_id)<>0 OR NOT((NEW.purpose='REFERENCE' AND o.intended_use='TEXTILE_REFERENCE') OR(NEW.purpose='EVIDENCE' AND o.intended_use='OPERATIONAL_EVIDENCE')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_TEXTILE_ATTACHMENT';END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER production_order_attachment_guard BEFORE INSERT ON app.production_order_attachments FOR EACH ROW EXECUTE FUNCTION app_private.guard_textile_attachment();
CREATE TRIGGER production_operation_attachment_guard BEFORE INSERT ON app.production_operation_attachments FOR EACH ROW EXECUTE FUNCTION app_private.guard_textile_attachment();
-- Internal JWT selectors inspect the explicit relation and current assignment independently of transaction context.
GRANT SELECT ON app.production_orders,app.production_operations,app.production_order_attachments,app.production_operation_attachments TO app_storage_reader;
CREATE POLICY textile_orders_storage ON app.production_orders FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=production_orders.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY textile_operations_storage ON app.production_operations FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=production_operations.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY textile_order_links_storage ON app.production_order_attachments FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=production_order_attachments.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE POLICY textile_operation_links_storage ON app.production_operation_attachments FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=production_operation_attachments.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE'));
CREATE FUNCTION app_private.storage_textile_object(p_bucket text,p_key text,p_upload boolean,p_size text,p_mime text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT EXISTS(SELECT 1 FROM app.stored_objects o JOIN(SELECT a.organization_id,a.order_id,NULL::uuid AS operation_id,a.stored_object_id,a.purpose FROM app.production_order_attachments a UNION ALL SELECT a.organization_id,p.order_id,p.id,a.stored_object_id,a.purpose FROM app.production_operation_attachments a JOIN app.production_operations p ON p.organization_id=a.organization_id AND p.id=a.operation_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id
 JOIN app.memberships m ON m.organization_id=o.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE' JOIN app.organizations g ON g.id=m.organization_id AND g.status='ACTIVE' AND g.access_state='ENABLED'
 WHERE o.provider_key='SUPABASE' AND o.bucket=p_bucket AND o.object_key=p_key AND o.visibility='ASSIGNED_OPERATIONAL' AND(m.role IN ('OWNER','MANAGER') OR(m.role='WORKER' AND EXISTS(SELECT 1 FROM app.production_operations p WHERE p.organization_id=o.organization_id AND p.order_id=a.order_id AND(a.operation_id IS NULL OR p.id=a.operation_id) AND p.responsible_membership_id=m.id))) AND
 CASE WHEN p_upload THEN o.status='PENDING' AND o.expires_at>statement_timestamp() AND o.uploader_membership_id=m.id AND((o.intended_use='TEXTILE_REFERENCE' AND a.purpose='REFERENCE') OR(o.intended_use='OPERATIONAL_EVIDENCE' AND a.purpose='EVIDENCE')) AND(a.operation_id IS NOT NULL OR m.role IN ('OWNER','MANAGER')) AND p_mime=o.declared_mime AND CASE WHEN pg_catalog.pg_input_is_valid(p_size,'bigint') THEN p_size::bigint>0 AND p_size::bigint<=o.reserved_bytes ELSE false END ELSE o.status='READY' END)
$f$;
REVOKE ALL ON FUNCTION app_private.textile_object_scope(uuid),app_private.textile_file_usage(uuid),app_private.guard_textile_attachment(),app_private.storage_textile_object(text,text,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.textile_object_scope(uuid) TO app_user_runtime,app_authz_reader,app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.textile_file_usage(uuid) TO app_user_runtime;
GRANT EXECUTE ON FUNCTION app_private.storage_textile_object(text,text,boolean,text,text) TO app_storage_reader;
RESET ROLE;
ALTER FUNCTION app_private.object_attachment_count(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.textile_object_scope(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.textile_file_usage(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.storage_textile_object(text,text,boolean,text,text) OWNER TO app_storage_reader;
-- Preserve the exact existing Field/quote decisions and add a disjoint typed link selector.
ALTER FUNCTION app_private.storage_can_insert(text,text,text,text) RENAME TO storage_pre_textile_insert;
ALTER FUNCTION app_private.storage_can_select(text,text) RENAME TO storage_pre_textile_select;
SET LOCAL ROLE app_migrator;
CREATE FUNCTION app_private.storage_can_insert(p_bucket text,p_key text,p_size text,p_mime text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$ SELECT app_private.storage_pre_textile_insert(p_bucket,p_key,p_size,p_mime) OR app_private.storage_textile_object(p_bucket,p_key,true,p_size,p_mime) $f$;
CREATE FUNCTION app_private.storage_can_select(p_bucket text,p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$ SELECT app_private.storage_pre_textile_select(p_bucket,p_key) OR app_private.storage_textile_object(p_bucket,p_key,false,NULL,NULL) $f$;
REVOKE ALL ON FUNCTION app_private.storage_can_insert(text,text,text,text),app_private.storage_can_select(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.storage_can_insert(text,text,text,text),app_private.storage_can_select(text,text) TO authenticated,app_storage_reader;
RESET ROLE;
ALTER FUNCTION app_private.storage_can_insert(text,text,text,text) OWNER TO app_storage_reader;
ALTER FUNCTION app_private.storage_can_select(text,text) OWNER TO app_storage_reader;
-- Policy expressions retain function OIDs, so replace them to bind the new wrapper.
DO $provider$ BEGIN
 IF to_regclass('storage.objects') IS NOT NULL THEN
  DROP POLICY jabotios_object_insert ON storage.objects;
  DROP POLICY jabotios_object_select ON storage.objects;
  CREATE POLICY jabotios_object_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='jabotios-private' AND app_private.storage_can_insert(bucket_id,name,coalesce(metadata->>'size',metadata->>'contentLength'),metadata->>'mimetype'));
  CREATE POLICY jabotios_object_select ON storage.objects FOR SELECT TO authenticated USING(bucket_id='jabotios-private' AND app_private.storage_can_select(bucket_id,name));
 END IF;
END $provider$;
COMMIT;
