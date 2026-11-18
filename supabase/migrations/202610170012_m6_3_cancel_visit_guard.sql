BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.guard_field_visit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','kind','status','scheduled_start','scheduled_end','started_at','completed_at','closed_at','outcome_note','reschedule_count','address_snapshot','operational_note']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','kind','status','scheduled_start','scheduled_end','started_at','completed_at','closed_at','outcome_note','reschedule_count','address_snapshot','operational_note']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_VISIT';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.status<>'SCHEDULED' AND(NEW.kind,NEW.scheduled_start,NEW.scheduled_end,NEW.reschedule_count,NEW.address_snapshot) IS DISTINCT FROM(OLD.kind,OLD.scheduled_start,OLD.scheduled_end,OLD.reschedule_count,OLD.address_snapshot) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='SEALED_VISIT';END IF;
 IF NOT(
 (app_private.context_command()='RescheduleVisit' AND OLD.status='SCHEDULED' AND NEW.status='SCHEDULED' AND NEW.reschedule_count=OLD.reschedule_count+1) OR
 (app_private.context_command()='StartVisit' AND OLD.status='SCHEDULED' AND NEW.status='IN_PROGRESS') OR
 (app_private.context_command()='CompleteVisit' AND OLD.status='IN_PROGRESS' AND NEW.status='COMPLETED') OR
 (app_private.context_command()='MarkNoShow' AND OLD.status='SCHEDULED' AND NEW.status='NO_SHOW') OR
 (app_private.context_command() IN ('CancelVisit','CancelJob') AND OLD.status='SCHEDULED' AND NEW.status='CANCELLED')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_VISIT_TRANSITION';END IF;
 IF app_private.active_role()='WORKER' AND (NEW.scheduled_start,NEW.scheduled_end,NEW.reschedule_count,NEW.address_snapshot) IS DISTINCT FROM(OLD.scheduled_start,OLD.scheduled_end,OLD.reschedule_count,OLD.address_snapshot) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FORBIDDEN';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
COMMIT;
