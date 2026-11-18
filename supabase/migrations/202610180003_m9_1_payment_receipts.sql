BEGIN;
ALTER FUNCTION app_private.object_attachment_count(uuid) OWNER TO app_migrator;
ALTER FUNCTION app_private.lock_financial_rows(text,uuid[]) OWNER TO app_migrator;
SET LOCAL ROLE app_migrator;
CREATE POLICY payment_files_lock_select ON app.payments FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload'));
CREATE POLICY payment_files_lock_update ON app.payments FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload')) WITH CHECK(false);
CREATE OR REPLACE FUNCTION app_private.lock_financial_rows(kind text,ids uuid[]) RETURNS SETOF uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE locked uuid[];
BEGIN
 IF NOT app_private.finance_management() OR app_private.context_command() NOT IN ('IssueReceivable','RecordManualPayment','AllocatePayment','ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload') OR kind IS NULL OR kind NOT IN ('PAYMENT','RECEIVABLE') OR ids IS NULL OR cardinality(ids)>100 OR array_position(ids,NULL) IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FINANCIAL_LOCK_DENIED';END IF;
 CASE kind
 WHEN 'PAYMENT' THEN SELECT coalesce(array_agg(s.id),'{}'::uuid[]) INTO locked FROM(SELECT p.id FROM app.payments p WHERE p.organization_id=app_private.context_org() AND p.id=ANY(ids) ORDER BY p.id FOR UPDATE OF p)s;
 WHEN 'RECEIVABLE' THEN SELECT coalesce(array_agg(s.id),'{}'::uuid[]) INTO locked FROM(SELECT r.id FROM app.receivables r WHERE r.organization_id=app_private.context_org() AND r.id=ANY(ids) ORDER BY r.id FOR UPDATE OF r)s;
 END CASE;
 IF cardinality(locked)<>(SELECT count(DISTINCT v) FROM unnest(ids)v) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FINANCIAL_LOCK_DENIED';END IF;
 RETURN QUERY SELECT unnest(locked);
END $f$;
GRANT EXECUTE ON FUNCTION app_private.finance_management() TO app_authz_reader;
GRANT SELECT ON app.payment_attachments TO app_authz_reader;
CREATE POLICY payment_links_authz ON app.payment_attachments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid());
CREATE FUNCTION app_private.payment_object_scope(p_object uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.finance_management() AND EXISTS(SELECT 1 FROM app.payment_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)
$f$;
CREATE OR REPLACE FUNCTION app_private.object_attachment_count(p_object uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT(SELECT count(*) FROM app.quote_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.job_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.visit_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.production_order_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.production_operation_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)+(SELECT count(*) FROM app.payment_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object)
$f$;
CREATE POLICY payment_object_select ON app.stored_objects FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.finance_management() AND intended_use='PAYMENT_RECEIPT' AND visibility='MANAGEMENT' AND(app_private.payment_object_scope(id) OR(status='PENDING' AND client_operation_id::text=current_setting('app.payment_object_operation',true))));
CREATE POLICY payment_object_insert ON app.stored_objects FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.finance_management() AND intended_use='PAYMENT_RECEIPT' AND visibility='MANAGEMENT' AND status='PENDING' AND app_private.context_command() IN ('ReserveUpload','ReplaceObject') AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=stored_objects.organization_id AND m.id=uploader_membership_id AND m.status='ACTIVE' AND m.user_id=app_private.context_user()));
CREATE POLICY payment_object_update ON app.stored_objects FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.finance_management() AND app_private.payment_object_scope(id) AND intended_use='PAYMENT_RECEIPT' AND visibility='MANAGEMENT' AND status='PENDING' AND app_private.context_command() IN ('FinalizeUpload','RejectUpload')) WITH CHECK(organization_id=app_private.context_org() AND app_private.payment_object_scope(id) AND intended_use='PAYMENT_RECEIPT' AND visibility='MANAGEMENT' AND status IN ('READY','REJECTED'));
CREATE POLICY payment_object_lock_select ON app.stored_objects FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.finance_management() AND intended_use='PAYMENT_RECEIPT' AND visibility='MANAGEMENT' AND(app_private.payment_object_scope(id) OR(status='PENDING' AND client_operation_id::text=current_setting('app.payment_object_operation',true))) AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload'));
CREATE POLICY payment_object_lock_update ON app.stored_objects FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.finance_management() AND intended_use='PAYMENT_RECEIPT' AND visibility='MANAGEMENT' AND(app_private.payment_object_scope(id) OR(status='PENDING' AND client_operation_id::text=current_setting('app.payment_object_operation',true))) AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload')) WITH CHECK(false);
CREATE POLICY finance_files_org_select ON app.organizations FOR SELECT TO app_row_locker USING(id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload'));
CREATE POLICY finance_files_org_update ON app.organizations FOR UPDATE TO app_row_locker USING(id=app_private.context_org() AND app_private.finance_management() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload')) WITH CHECK(false);
CREATE FUNCTION app_private.payment_file_usage() RETURNS TABLE(used_bytes numeric,quota_bytes bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce((SELECT sum(o.reserved_bytes) FROM app.stored_objects o WHERE o.organization_id=g.id AND o.status IN ('PENDING','READY')),0),g.object_quota_bytes FROM app.organizations g WHERE g.id=app_private.context_org() AND app_private.finance_management()
$f$;
CREATE FUNCTION app_private.guard_payment_attachment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE o app.stored_objects;
BEGIN
 PERFORM app_private.lock_stored_object(NEW.stored_object_id);
 SELECT * INTO o FROM app.stored_objects WHERE organization_id=NEW.organization_id AND id=NEW.stored_object_id;
 IF o.status IS DISTINCT FROM 'PENDING' OR o.visibility IS DISTINCT FROM 'MANAGEMENT' OR o.intended_use IS DISTINCT FROM 'PAYMENT_RECEIPT' OR NEW.purpose IS DISTINCT FROM 'RECEIPT' OR app_private.object_attachment_count(NEW.stored_object_id)<>0 THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_PAYMENT_ATTACHMENT';END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER payment_attachment_guard BEFORE INSERT ON app.payment_attachments FOR EACH ROW EXECUTE FUNCTION app_private.guard_payment_attachment();
REVOKE ALL ON FUNCTION app_private.payment_object_scope(uuid),app_private.payment_file_usage(),app_private.guard_payment_attachment() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.payment_object_scope(uuid) TO app_user_runtime,app_authz_reader,app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.payment_file_usage() TO app_user_runtime;
GRANT SELECT ON app.payments,app.payment_attachments TO app_storage_reader;
CREATE POLICY payments_storage ON app.payments FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=payments.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('OWNER','MANAGER')));
CREATE POLICY payment_links_storage ON app.payment_attachments FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=payment_attachments.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('OWNER','MANAGER')));
CREATE FUNCTION app_private.storage_payment_object(p_bucket text,p_key text,p_upload boolean,p_size text,p_mime text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.payment_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id JOIN app.payments p ON p.organization_id=a.organization_id AND p.id=a.payment_id JOIN app.memberships m ON m.organization_id=o.organization_id AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('OWNER','MANAGER') JOIN app.organizations g ON g.id=m.organization_id AND g.status='ACTIVE' AND g.access_state='ENABLED'
 WHERE o.provider_key='SUPABASE' AND o.bucket=p_bucket AND o.object_key=p_key AND o.intended_use='PAYMENT_RECEIPT' AND o.visibility='MANAGEMENT' AND a.purpose='RECEIPT' AND((p_upload AND o.status='PENDING' AND o.expires_at>statement_timestamp() AND o.uploader_membership_id=m.id AND p_mime=o.declared_mime AND CASE WHEN pg_catalog.pg_input_is_valid(p_size,'bigint') THEN p_size::bigint>0 AND p_size::bigint<=o.reserved_bytes ELSE false END) OR(NOT p_upload AND o.status='READY')))
$f$;
REVOKE ALL ON FUNCTION app_private.storage_payment_object(text,text,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.storage_payment_object(text,text,boolean,text,text) TO app_storage_reader;
RESET ROLE;
ALTER FUNCTION app_private.object_attachment_count(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.lock_financial_rows(text,uuid[]) OWNER TO app_row_locker;
ALTER FUNCTION app_private.payment_object_scope(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.payment_file_usage() OWNER TO app_authz_reader;
ALTER FUNCTION app_private.storage_payment_object(text,text,boolean,text,text) OWNER TO app_storage_reader;
ALTER FUNCTION app_private.storage_can_insert(text,text,text,text) RENAME TO storage_pre_payment_insert;
ALTER FUNCTION app_private.storage_can_select(text,text) RENAME TO storage_pre_payment_select;
SET LOCAL ROLE app_migrator;
CREATE FUNCTION app_private.storage_can_insert(p_bucket text,p_key text,p_size text,p_mime text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$ SELECT app_private.storage_pre_payment_insert(p_bucket,p_key,p_size,p_mime) OR app_private.storage_payment_object(p_bucket,p_key,true,p_size,p_mime) $f$;
CREATE FUNCTION app_private.storage_can_select(p_bucket text,p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$ SELECT app_private.storage_pre_payment_select(p_bucket,p_key) OR app_private.storage_payment_object(p_bucket,p_key,false,NULL,NULL) $f$;
REVOKE ALL ON FUNCTION app_private.storage_can_insert(text,text,text,text),app_private.storage_can_select(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.storage_can_insert(text,text,text,text),app_private.storage_can_select(text,text) TO authenticated,app_storage_reader;
RESET ROLE;
ALTER FUNCTION app_private.storage_can_insert(text,text,text,text) OWNER TO app_storage_reader;
ALTER FUNCTION app_private.storage_can_select(text,text) OWNER TO app_storage_reader;
DO $provider$ BEGIN IF to_regclass('storage.objects') IS NOT NULL THEN
 DROP POLICY jabotios_object_insert ON storage.objects;DROP POLICY jabotios_object_select ON storage.objects;
 CREATE POLICY jabotios_object_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='jabotios-private' AND app_private.storage_can_insert(bucket_id,name,coalesce(metadata->>'size',metadata->>'contentLength'),metadata->>'mimetype'));
 CREATE POLICY jabotios_object_select ON storage.objects FOR SELECT TO authenticated USING(bucket_id='jabotios-private' AND app_private.storage_can_select(bucket_id,name));
 END IF;END $provider$;
COMMIT;
