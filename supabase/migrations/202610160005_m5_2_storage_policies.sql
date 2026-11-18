BEGIN;
-- Independent provider authorization: JWT identity only, never the BFF transaction GUCs.
GRANT USAGE ON SCHEMA auth TO app_storage_reader;
GRANT EXECUTE ON FUNCTION auth.uid() TO app_storage_reader;
SET LOCAL ROLE app_migrator;
GRANT USAGE ON SCHEMA app,app_private TO app_storage_reader;
GRANT SELECT ON app.memberships,app.organizations,app.quotes,app.stored_objects,app.quote_attachments TO app_storage_reader;
CREATE POLICY storage_member_read ON app.memberships FOR SELECT TO app_storage_reader USING(user_id=auth.uid());
CREATE POLICY storage_org_read ON app.organizations FOR SELECT TO app_storage_reader USING(EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=organizations.id AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('OWNER','MANAGER')));
CREATE FUNCTION app_private.storage_member(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM app.memberships m JOIN app.organizations o ON o.id=m.organization_id WHERE m.organization_id=p_org AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('OWNER','MANAGER') AND o.status='ACTIVE' AND o.access_state='ENABLED')
$f$;
CREATE POLICY storage_quote_read ON app.quotes FOR SELECT TO app_storage_reader USING(app_private.storage_member(organization_id));
CREATE POLICY storage_object_read ON app.stored_objects FOR SELECT TO app_storage_reader USING(app_private.storage_member(organization_id));
CREATE POLICY storage_link_read ON app.quote_attachments FOR SELECT TO app_storage_reader USING(app_private.storage_member(organization_id));
CREATE FUNCTION app_private.storage_can_insert(p_bucket text,p_key text,p_size text,p_mime text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id JOIN app.memberships m ON m.organization_id=o.organization_id AND m.id=o.uploader_membership_id WHERE o.bucket=p_bucket AND o.object_key=p_key AND o.provider_key='SUPABASE' AND o.status='PENDING' AND o.expires_at>statement_timestamp() AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('OWNER','MANAGER') AND o.intended_use IN ('OPERATIONAL_EVIDENCE','TEXTILE_REFERENCE') AND o.visibility='MANAGEMENT' AND p_mime=o.declared_mime AND CASE WHEN pg_catalog.pg_input_is_valid(p_size,'bigint') THEN p_size::bigint>0 AND p_size::bigint<=o.reserved_bytes ELSE false END AND app_private.storage_member(o.organization_id))
$f$;
CREATE FUNCTION app_private.storage_can_select(p_bucket text,p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id WHERE o.provider_key='SUPABASE' AND o.bucket=p_bucket AND o.object_key=p_key AND o.status='READY' AND o.visibility IN ('MANAGEMENT','PRESENTED_QUOTE') AND app_private.storage_member(o.organization_id))
$f$;
REVOKE ALL ON FUNCTION app_private.storage_member(uuid),app_private.storage_can_insert(text,text,text,text),app_private.storage_can_select(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.storage_member(uuid) TO app_storage_reader;
RESET ROLE;
ALTER FUNCTION app_private.storage_member(uuid) OWNER TO app_storage_reader;
ALTER FUNCTION app_private.storage_can_insert(text,text,text,text) OWNER TO app_storage_reader;
ALTER FUNCTION app_private.storage_can_select(text,text) OWNER TO app_storage_reader;
GRANT USAGE ON SCHEMA app_private TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.storage_can_insert(text,text,text,text),app_private.storage_can_select(text,text) TO authenticated;
-- Standalone PostgreSQL does not emulate Storage. Real provider schema must exist for these policies;
-- the separate real-Storage gate asserts all four policies and exercises actual JWT byte operations.
DO $provider$
BEGIN
 IF to_regclass('storage.objects') IS NOT NULL THEN
  INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES('jabotios-private','jabotios-private',false,15728640,ARRAY['application/pdf','image/jpeg','image/png','image/webp']);
  CREATE POLICY jabotios_object_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='jabotios-private' AND app_private.storage_can_insert(bucket_id,name,coalesce(metadata->>'size',metadata->>'contentLength'),metadata->>'mimetype'));
  CREATE POLICY jabotios_object_select ON storage.objects FOR SELECT TO authenticated USING(bucket_id='jabotios-private' AND app_private.storage_can_select(bucket_id,name));
  CREATE POLICY jabotios_object_update ON storage.objects FOR UPDATE TO authenticated USING(false) WITH CHECK(false);
  CREATE POLICY jabotios_object_delete ON storage.objects FOR DELETE TO authenticated USING(false);
 END IF;
END $provider$;
COMMIT;
