BEGIN;
SET LOCAL ROLE app_migrator;
GRANT SELECT(id,organization_id),UPDATE(version) ON app.jobs TO app_row_locker;
CREATE POLICY job_pdf_parent_select ON app.jobs FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND id=app_private.job_pdf_job_id() AND app_private.job_pdf_scope(app_private.job_pdf_object_id()));
CREATE POLICY job_pdf_parent_lock ON app.jobs FOR UPDATE TO app_row_locker USING(organization_id=app_private.context_org() AND id=app_private.job_pdf_job_id() AND app_private.job_pdf_scope(app_private.job_pdf_object_id())) WITH CHECK(false);
CREATE FUNCTION app_private.lock_job_pdf_parent() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 IF app_private.context_command()<>'FinalizeJobPdf' OR NOT coalesce(app_private.job_pdf_scope(app_private.job_pdf_object_id()),false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='STALE_OUTBOX_CLAIM';END IF;
 PERFORM j.id FROM app.jobs j WHERE j.organization_id=app_private.context_org() AND j.id=app_private.job_pdf_job_id() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='STALE_OUTBOX_CLAIM';END IF;
END $f$;
CREATE POLICY job_pdf_quota_authz ON app.stored_objects FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.job_pdf_object_id() IS NOT NULL);
CREATE FUNCTION app_private.job_pdf_quota() RETURNS TABLE(used_bytes numeric,quota_bytes bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce((SELECT sum(o.reserved_bytes) FROM app.stored_objects o WHERE o.organization_id=app_private.context_org() AND o.status IN ('PENDING','READY')),0),g.object_quota_bytes FROM app.organizations g WHERE g.id=app_private.context_org() AND app_private.job_pdf_scope(app_private.job_pdf_object_id())
$f$;
REVOKE ALL ON FUNCTION app_private.lock_job_pdf_parent(),app_private.job_pdf_quota() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.lock_job_pdf_parent(),app_private.job_pdf_quota() TO app_system_runtime;
RESET ROLE;
ALTER FUNCTION app_private.lock_job_pdf_parent() OWNER TO app_row_locker;
ALTER FUNCTION app_private.job_pdf_quota() OWNER TO app_authz_reader;
COMMIT;
