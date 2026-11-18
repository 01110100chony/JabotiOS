BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.guard_recurrence_rule() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=NEW.timezone) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_TIMEZONE';END IF;
 IF TG_OP='INSERT' AND NEW.service_location_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM app.service_locations WHERE organization_id=NEW.organization_id AND id=NEW.service_location_id AND customer_id=NEW.customer_id) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='LOCATION_CUSTOMER_MISMATCH';END IF;
 IF TG_OP='INSERT' THEN RETURN NEW;END IF;
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','description','interval_unit','interval_count','anchor_date','timezone','status','revision_no','effective_from','generated_through']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','description','interval_unit','interval_count','anchor_date','timezone','status','revision_no','effective_from','generated_through']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_RECURRENCE_RULE';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF app_private.context_command()='GenerateOccurrences' THEN
  IF OLD.status<>'ACTIVE' OR NEW.generated_through IS NULL OR(OLD.generated_through IS NOT NULL AND NEW.generated_through<OLD.generated_through) OR(to_jsonb(NEW)-ARRAY['version','updated_at','generated_through']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','generated_through']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_GENERATION_CURSOR';END IF;
 ELSIF app_private.context_command()='DisableRecurrenceRule' THEN
  IF NEW.status<>'DISABLED' OR(to_jsonb(NEW)-ARRAY['version','updated_at','status']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','status']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_RULE_DISABLE';END IF;
 ELSIF app_private.context_command()='EditFutureRecurrenceRule' THEN
  IF NEW.revision_no<>OLD.revision_no+1 OR NEW.effective_from<(clock_timestamp() AT TIME ZONE OLD.timezone)::date OR NEW.generated_through IS DISTINCT FROM NEW.effective_from-1 THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_PROSPECTIVE_EDIT';END IF;
 ELSE RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_RECURRENCE_COMMAND';END IF;
 NEW.updated_at=transaction_timestamp(); RETURN NEW;
END $f$;

CREATE FUNCTION app_private.guard_recurrence_customer() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NEW.recurrence_occurrence_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM app.recurrence_occurrences o WHERE o.organization_id=NEW.organization_id AND o.id=NEW.recurrence_occurrence_id AND o.customer_id=NEW.customer_id) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='RECURRENCE_CUSTOMER_MISMATCH';END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION app_private.guard_recurrence_customer() FROM PUBLIC;
CREATE TRIGGER request_recurrence_customer BEFORE UPDATE ON app.service_requests FOR EACH ROW EXECUTE FUNCTION app_private.guard_recurrence_customer();
CREATE TRIGGER series_recurrence_customer BEFORE UPDATE ON app.quote_series FOR EACH ROW EXECUTE FUNCTION app_private.guard_recurrence_customer();
COMMIT;
