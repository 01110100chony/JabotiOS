BEGIN;
SET LOCAL ROLE app_migrator;
-- USER evaluates the shared cursor guard too; the helper returns NULL outside
-- the exact current SYSTEM claim and exposes no durable payload in USER mode.
RESET ROLE;
GRANT EXECUTE ON FUNCTION app_private.recurrence_message() TO app_user_runtime;
SET LOCAL ROLE app_migrator;
CREATE FUNCTION app_private.validate_direct_recurrence_origin() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NEW.recurrence_occurrence_id IS NOT NULL AND app_private.context_command()='ConvertOccurrence' AND NOT EXISTS(
  SELECT 1 FROM app.recurrence_occurrences o WHERE o.organization_id=NEW.organization_id AND o.id=NEW.recurrence_occurrence_id AND o.customer_id=NEW.customer_id AND o.status='CONVERTED'
  AND((TG_TABLE_NAME='service_requests' AND o.converted_request_id=NEW.id) OR(TG_TABLE_NAME='jobs' AND o.converted_job_id=NEW.id) OR(TG_TABLE_NAME='production_orders' AND o.converted_order_id=NEW.id))) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_DIRECT_RECURRENCE_ORIGIN';END IF;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION app_private.validate_direct_recurrence_origin() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER request_recurrence_origin AFTER INSERT ON app.service_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.validate_direct_recurrence_origin();
CREATE CONSTRAINT TRIGGER job_recurrence_origin AFTER INSERT ON app.jobs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.validate_direct_recurrence_origin();
CREATE CONSTRAINT TRIGGER order_recurrence_origin AFTER INSERT ON app.production_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.validate_direct_recurrence_origin();
COMMIT;
