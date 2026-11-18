BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.guard_service_requests_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','customer_id','description','status','qualified_at','closed_at','converted_at','converted_series_id','converted_job_id']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','customer_id','description','status','qualified_at','closed_at','converted_at','converted_series_id','converted_job_id']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='immutable service request field';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='stale service request version';END IF;
 IF OLD.status IN ('CONVERTED','CLOSED') THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='cannot modify closed or converted service request';END IF;
 IF(OLD.status='OPEN' AND NEW.status NOT IN ('OPEN','QUALIFIED','CLOSED')) OR(OLD.status='QUALIFIED' AND NEW.status NOT IN ('QUALIFIED','CONVERTED','CLOSED')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='invalid service request transition';END IF;
 IF NEW.status='CONVERTED' AND app_private.context_command() IS DISTINCT FROM 'ConvertRequest' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_CONVERSION_COMMAND';END IF;
 IF NEW.status='QUALIFIED' AND OLD.status='OPEN' THEN NEW.qualified_at=coalesce(NEW.qualified_at,transaction_timestamp());END IF;
 IF NEW.status='CLOSED' THEN NEW.closed_at=coalesce(NEW.closed_at,transaction_timestamp());END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
DROP TRIGGER acceptance_no_change ON app.quote_acceptances;
CREATE TRIGGER acceptance_no_delete BEFORE DELETE ON app.quote_acceptances FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE FUNCTION app_private.guard_acceptance_conversion() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF app_private.context_command() IS DISTINCT FROM 'ConvertAcceptedQuote' OR(to_jsonb(NEW)-ARRAY['version','updated_at','converted_job_id','converted_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','converted_job_id','converted_at']) OR OLD.converted_job_id IS NOT NULL OR NEW.converted_job_id IS NULL OR NEW.converted_at IS NULL THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_ACCEPTANCE';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE TRIGGER acceptance_conversion_guard BEFORE UPDATE ON app.quote_acceptances FOR EACH ROW EXECUTE FUNCTION app_private.guard_acceptance_conversion();
-- Return only kind/eligibility for this assigned visit, including hidden sibling state.
CREATE FUNCTION app_private.field_start_visit_kind(p_job uuid,p_visit uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 IF NOT app_private.field_child_scope(p_job,p_visit) OR NOT EXISTS(SELECT 1 FROM app.visits v WHERE v.organization_id=app_private.context_org() AND v.id=p_visit AND v.job_id=p_job) THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM app.visits v WHERE v.organization_id=app_private.context_org() AND v.job_id=p_job AND v.status IN ('IN_PROGRESS','COMPLETED')) THEN RETURN 'RETURN';END IF;
 IF EXISTS(SELECT 1 FROM app.visits v WHERE v.organization_id=app_private.context_org() AND v.job_id=p_job AND v.id<>p_visit AND v.kind='FIRST' AND v.status='SCHEDULED') THEN RETURN 'FIRST_VISIT_REQUIRED';END IF;
 RETURN 'FIRST';
END $f$;
REVOKE ALL ON FUNCTION app_private.guard_acceptance_conversion(),app_private.field_start_visit_kind(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.field_start_visit_kind(uuid,uuid) TO app_user_runtime;
RESET ROLE;
ALTER FUNCTION app_private.field_start_visit_kind(uuid,uuid) OWNER TO app_authz_reader;
COMMIT;
