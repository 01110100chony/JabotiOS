BEGIN;
SET LOCAL ROLE app_migrator;
GRANT SELECT(id,organization_id,data_class,policy_version) ON app.retention_policies TO app_authz_reader;
CREATE POLICY field_retention_authz ON app.retention_policies FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.field_member() AND data_class IN ('AUDIT','OPERATIONAL_FILE','ISSUED_DOCUMENT'));
CREATE FUNCTION app_private.field_retention_policy(p_class text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT p.id FROM app.retention_policies p WHERE p.organization_id=app_private.context_org() AND p.data_class=p_class AND p_class IN ('AUDIT','OPERATIONAL_FILE','ISSUED_DOCUMENT') AND app_private.field_member() ORDER BY p.policy_version DESC LIMIT 1
$f$;
REVOKE ALL ON FUNCTION app_private.field_retention_policy(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.field_retention_policy(text) TO app_user_runtime;
CREATE OR REPLACE FUNCTION app_private.guard_quote_attachment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE o app.stored_objects;fresh_pdf boolean=false;
BEGIN
 SELECT * INTO o FROM app.stored_objects WHERE organization_id=NEW.organization_id AND id=NEW.stored_object_id;
 -- Current SYSTEM reservation inserted this row in this transaction; INSERT already holds its lock.
 IF app_private.context_mode()='SYSTEM' AND app_private.context_system_operation()='PDF' AND app_private.context_command()='ReserveQuotePdf' THEN
  fresh_pdf=app_private.pdf_quote_scope(NEW.quote_id) AND o.status='PENDING' AND o.intended_use='QUOTE_PDF' AND o.visibility='PRESENTED_QUOTE' AND o.client_operation_id::text=app_private.context_claim_token();
 END IF;
 IF fresh_pdf IS DISTINCT FROM true THEN PERFORM app_private.lock_stored_object(NEW.stored_object_id);END IF;
 IF app_private.object_attachment_count(NEW.stored_object_id)<>0 OR o.status IS DISTINCT FROM 'PENDING' OR (NEW.purpose='PDF') IS DISTINCT FROM(o.intended_use='QUOTE_PDF') OR(o.visibility='PRESENTED_QUOTE' AND NEW.purpose<>'PDF') OR o.visibility='ASSIGNED_OPERATIONAL' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_QUOTE_ATTACHMENT';END IF;
 RETURN NEW;
END $f$;
RESET ROLE;
ALTER FUNCTION app_private.field_retention_policy(text) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.storage_field_object(text,text,boolean,text,text) OWNER TO app_migrator;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.storage_field_object(p_bucket text,p_key text,p_upload boolean,p_size text,p_mime text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT EXISTS(SELECT 1 FROM app.stored_objects o JOIN(SELECT a.organization_id,a.stored_object_id,a.job_id,NULL::uuid AS visit_id,a.purpose FROM app.job_attachments a UNION ALL SELECT a.organization_id,a.stored_object_id,v.job_id,v.id,a.purpose FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id
 WHERE o.provider_key='SUPABASE' AND o.bucket=p_bucket AND o.object_key=p_key AND o.visibility='ASSIGNED_OPERATIONAL' AND app_private.storage_field_scope(o.organization_id,a.job_id,a.visit_id) AND
 CASE WHEN p_upload THEN o.status='PENDING' AND o.expires_at>statement_timestamp() AND o.intended_use='OPERATIONAL_EVIDENCE' AND a.purpose IN ('EVIDENCE','REFERENCE') AND p_mime=o.declared_mime AND CASE WHEN pg_catalog.pg_input_is_valid(p_size,'bigint') THEN p_size::bigint>0 AND p_size::bigint<=o.reserved_bytes ELSE false END AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=o.organization_id AND m.id=o.uploader_membership_id AND m.user_id=auth.uid() AND m.status='ACTIVE') ELSE o.status='READY' AND o.intended_use IN ('OPERATIONAL_EVIDENCE','JOB_PDF') END)
$f$;
RESET ROLE;
ALTER FUNCTION app_private.storage_field_object(text,text,boolean,text,text) OWNER TO app_storage_reader;
COMMIT;
