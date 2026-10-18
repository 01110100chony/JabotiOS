BEGIN;
ALTER FUNCTION app_private.textile_file_usage(uuid) OWNER TO app_migrator;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.textile_file_usage(p_order uuid) RETURNS TABLE(used_bytes numeric,quota_bytes bigint,attachment_count bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce((SELECT sum(o.reserved_bytes) FROM app.stored_objects o WHERE o.organization_id=g.id AND o.status IN ('PENDING','READY')),0),g.object_quota_bytes,
 (SELECT count(*) FROM(SELECT a.stored_object_id FROM app.production_order_attachments a WHERE a.organization_id=g.id AND a.order_id=p_order UNION ALL SELECT a.stored_object_id FROM app.production_operation_attachments a JOIN app.production_operations o ON o.organization_id=a.organization_id AND o.id=a.operation_id WHERE a.organization_id=g.id AND o.order_id=p_order) a JOIN app.stored_objects s ON s.organization_id=g.id AND s.id=a.stored_object_id AND s.status IN ('PENDING','READY'))
 FROM app.organizations g WHERE g.id=app_private.context_org() AND app_private.textile_order_scope(p_order)
$f$;
RESET ROLE;
ALTER FUNCTION app_private.textile_file_usage(uuid) OWNER TO app_authz_reader;
COMMIT;
