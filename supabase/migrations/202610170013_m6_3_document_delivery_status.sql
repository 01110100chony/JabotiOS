BEGIN;
SET LOCAL ROLE app_migrator;
CREATE FUNCTION app_private.field_pdf_delivery_status(p_object uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT m.status FROM app.outbox_messages m WHERE m.organization_id=app_private.context_org() AND app_private.field_management() AND m.message_type='JOB_PDF' AND m.payload_version=1 AND m.payload->>'objectId'=p_object::text AND EXISTS(SELECT 1 FROM app.job_attachments a WHERE a.organization_id=m.organization_id AND a.stored_object_id=p_object AND a.purpose='PDF') ORDER BY m.created_at DESC,m.id DESC LIMIT 1
$f$;
REVOKE ALL ON FUNCTION app_private.field_pdf_delivery_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.field_pdf_delivery_status(uuid) TO app_user_runtime;
RESET ROLE;
ALTER FUNCTION app_private.field_pdf_delivery_status(uuid) OWNER TO app_authz_reader;
COMMIT;
