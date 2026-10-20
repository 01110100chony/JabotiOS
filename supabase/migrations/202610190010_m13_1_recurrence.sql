BEGIN;
SET LOCAL ROLE app_migrator;

CREATE TABLE app.recurrence_rules (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp() CHECK(isfinite(created_at)),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL, client_operation_id uuid NOT NULL,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 customer_id uuid NOT NULL, service_location_id uuid, catalog_item_id uuid,
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 10000),
 interval_unit text NOT NULL CHECK(interval_unit IN ('DAY','WEEK','MONTH')), interval_count integer NOT NULL CHECK(interval_count>0),
 anchor_date date NOT NULL CHECK(isfinite(anchor_date)), timezone text NOT NULL,
 status text NOT NULL CHECK(status IN ('ACTIVE','DISABLED')), revision_no integer NOT NULL CHECK(revision_no>0),
 effective_from date NOT NULL CHECK(isfinite(effective_from)), generated_through date CHECK(isfinite(generated_through)),
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,customer_id) REFERENCES app.customers(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,service_location_id) REFERENCES app.service_locations(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,catalog_item_id) REFERENCES app.catalog_items(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX recurrence_rules_customer_idx ON app.recurrence_rules(organization_id,customer_id);
CREATE INDEX recurrence_rules_location_idx ON app.recurrence_rules(organization_id,service_location_id);
CREATE INDEX recurrence_rules_catalog_idx ON app.recurrence_rules(organization_id,catalog_item_id);
CREATE TABLE app.recurrence_occurrences (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp() CHECK(isfinite(created_at)),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL, client_operation_id uuid NOT NULL,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 rule_id uuid NOT NULL, rule_revision_no integer NOT NULL CHECK(rule_revision_no>0), customer_id uuid NOT NULL,
 nominal_due_date date NOT NULL CHECK(isfinite(nominal_due_date)), timezone text NOT NULL,
 description_snapshot text NOT NULL CHECK(length(btrim(description_snapshot)) BETWEEN 1 AND 10000),
 status text NOT NULL CHECK(status IN ('DUE','SNOOZED','CONVERTED','DISMISSED')),
 snoozed_until date CHECK(isfinite(snoozed_until)), converted_at timestamptz CHECK(isfinite(converted_at)),
 dismissed_at timestamptz CHECK(isfinite(dismissed_at)), dismiss_reason text,
 converted_request_id uuid, converted_job_id uuid, converted_order_id uuid,
 UNIQUE(organization_id,id), UNIQUE(organization_id,rule_id,nominal_due_date),
 FOREIGN KEY(organization_id,rule_id) REFERENCES app.recurrence_rules(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,customer_id) REFERENCES app.customers(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,converted_request_id) REFERENCES app.service_requests(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,converted_job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,converted_order_id) REFERENCES app.production_orders(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK((status='CONVERTED' AND converted_at IS NOT NULL AND num_nonnulls(converted_request_id,converted_job_id,converted_order_id)=1)
 OR(status<>'CONVERTED' AND converted_at IS NULL AND num_nonnulls(converted_request_id,converted_job_id,converted_order_id)=0)),
 CHECK((status='DISMISSED' AND dismissed_at IS NOT NULL AND length(btrim(dismiss_reason))>0 AND dismiss_reason IS NOT NULL)
 OR(status<>'DISMISSED' AND dismissed_at IS NULL AND dismiss_reason IS NULL)),
 CHECK((status='SNOOZED' AND snoozed_until IS NOT NULL AND snoozed_until>=nominal_due_date) OR(status<>'SNOOZED' AND snoozed_until IS NULL))
);
CREATE INDEX recurrence_occurrences_rule_idx ON app.recurrence_occurrences(organization_id,rule_id);
CREATE INDEX recurrence_occurrences_customer_idx ON app.recurrence_occurrences(organization_id,customer_id);
CREATE INDEX recurrence_occurrences_due_idx ON app.recurrence_occurrences(organization_id,nominal_due_date,id);
CREATE INDEX recurrence_occurrences_snooze_idx ON app.recurrence_occurrences(organization_id,snoozed_until,id) WHERE status='SNOOZED';
CREATE INDEX recurrence_occurrences_request_idx ON app.recurrence_occurrences(organization_id,converted_request_id);
CREATE INDEX recurrence_occurrences_job_idx ON app.recurrence_occurrences(organization_id,converted_job_id);
CREATE INDEX recurrence_occurrences_order_idx ON app.recurrence_occurrences(organization_id,converted_order_id);

ALTER TABLE app.service_requests ADD recurrence_occurrence_id uuid,
 ADD FOREIGN KEY(organization_id,recurrence_occurrence_id) REFERENCES app.recurrence_occurrences(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE UNIQUE INDEX request_recurrence_uk ON app.service_requests(organization_id,recurrence_occurrence_id) WHERE recurrence_occurrence_id IS NOT NULL;
ALTER TABLE app.quote_series ADD recurrence_occurrence_id uuid,
 ADD FOREIGN KEY(organization_id,recurrence_occurrence_id) REFERENCES app.recurrence_occurrences(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX series_recurrence_idx ON app.quote_series(organization_id,recurrence_occurrence_id);
ALTER TABLE app.jobs ADD recurrence_occurrence_id uuid,
 ADD FOREIGN KEY(organization_id,recurrence_occurrence_id) REFERENCES app.recurrence_occurrences(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX jobs_recurrence_idx ON app.jobs(organization_id,recurrence_occurrence_id);
ALTER TABLE app.production_orders ADD recurrence_occurrence_id uuid,
 ADD FOREIGN KEY(organization_id,recurrence_occurrence_id) REFERENCES app.recurrence_occurrences(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX orders_recurrence_idx ON app.production_orders(organization_id,recurrence_occurrence_id);
ALTER TABLE app.receivables ADD recurrence_occurrence_id uuid,
 ADD FOREIGN KEY(organization_id,recurrence_occurrence_id) REFERENCES app.recurrence_occurrences(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX receivables_recurrence_idx ON app.receivables(organization_id,recurrence_occurrence_id);

CREATE FUNCTION app_private.recurrence_management() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_is_valid() AND app_private.context_mode()='USER' AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational()
$f$;
REVOKE ALL ON FUNCTION app_private.recurrence_management() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.recurrence_management() TO app_user_runtime,app_row_locker;
ALTER TABLE app.recurrence_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.recurrence_rules FORCE ROW LEVEL SECURITY;
ALTER TABLE app.recurrence_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.recurrence_occurrences FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON app.recurrence_rules,app.recurrence_occurrences TO app_user_runtime;
GRANT UPDATE(description,interval_unit,interval_count,anchor_date,timezone,status,revision_no,effective_from,generated_through,version) ON app.recurrence_rules TO app_user_runtime;
GRANT UPDATE(status,snoozed_until,converted_at,dismissed_at,dismiss_reason,converted_request_id,converted_job_id,converted_order_id,version) ON app.recurrence_occurrences TO app_user_runtime;
CREATE POLICY recurrence_rules_select ON app.recurrence_rules FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.recurrence_management());
CREATE POLICY recurrence_rules_insert ON app.recurrence_rules FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command()='CreateRecurrenceRule' AND status='ACTIVE' AND revision_no=1 AND generated_through IS NULL);
CREATE POLICY recurrence_rules_update ON app.recurrence_rules FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command() IN ('EditFutureRecurrenceRule','DisableRecurrenceRule','GenerateOccurrences')) WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management());
CREATE POLICY recurrence_occurrences_select ON app.recurrence_occurrences FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.recurrence_management());
CREATE POLICY recurrence_occurrences_insert ON app.recurrence_occurrences FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command()='GenerateOccurrences' AND status='DUE');
CREATE POLICY recurrence_occurrences_update ON app.recurrence_occurrences FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command() IN ('GenerateOccurrences','SnoozeOccurrence','ConvertOccurrence','DismissOccurrence')) WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management());
CREATE POLICY recurrence_rules_lock ON app.recurrence_rules FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command() IN ('GenerateOccurrences','SnoozeOccurrence','ConvertOccurrence','DismissOccurrence')) WITH CHECK(false);
CREATE POLICY recurrence_org_lock_select ON app.organizations FOR SELECT TO app_row_locker USING(id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command() IN ('CreateRecurrenceRule','EditFutureRecurrenceRule','DisableRecurrenceRule','GenerateOccurrences','SnoozeOccurrence','ConvertOccurrence','DismissOccurrence'));
CREATE POLICY recurrence_org_lock_update ON app.organizations FOR UPDATE TO app_row_locker USING(id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command() IN ('CreateRecurrenceRule','EditFutureRecurrenceRule','DisableRecurrenceRule','GenerateOccurrences','SnoozeOccurrence','ConvertOccurrence','DismissOccurrence')) WITH CHECK(false);

CREATE FUNCTION app_private.guard_recurrence_rule() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=NEW.timezone) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_TIMEZONE';END IF;
 IF NEW.service_location_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM app.service_locations WHERE organization_id=NEW.organization_id AND id=NEW.service_location_id AND customer_id=NEW.customer_id) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='LOCATION_CUSTOMER_MISMATCH';END IF;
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
CREATE FUNCTION app_private.guard_recurrence_occurrence() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM app.recurrence_rules r WHERE r.organization_id=NEW.organization_id AND r.id=NEW.rule_id AND r.status='ACTIVE' AND r.revision_no=NEW.rule_revision_no AND r.customer_id=NEW.customer_id AND r.timezone=NEW.timezone AND r.description=NEW.description_snapshot) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_OCCURRENCE_SNAPSHOT';END IF;
  RETURN NEW;
 END IF;
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','status','snoozed_until','converted_at','dismissed_at','dismiss_reason','converted_request_id','converted_job_id','converted_order_id']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','status','snoozed_until','converted_at','dismissed_at','dismiss_reason','converted_request_id','converted_job_id','converted_order_id']) OR OLD.status IN ('CONVERTED','DISMISSED') THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_OCCURRENCE';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF NOT((app_private.context_command()='SnoozeOccurrence' AND NEW.status='SNOOZED') OR(app_private.context_command()='ConvertOccurrence' AND NEW.status='CONVERTED') OR(app_private.context_command()='DismissOccurrence' AND NEW.status='DISMISSED') OR(app_private.context_command()='GenerateOccurrences' AND OLD.status='SNOOZED' AND NEW.status='DUE' AND OLD.snoozed_until<=(clock_timestamp() AT TIME ZONE OLD.timezone)::date)) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OCCURRENCE_TRANSITION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE TRIGGER recurrence_rules_guard BEFORE INSERT OR UPDATE ON app.recurrence_rules FOR EACH ROW EXECUTE FUNCTION app_private.guard_recurrence_rule();
CREATE TRIGGER recurrence_rules_no_delete BEFORE DELETE ON app.recurrence_rules FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER recurrence_occurrences_guard BEFORE INSERT OR UPDATE ON app.recurrence_occurrences FOR EACH ROW EXECUTE FUNCTION app_private.guard_recurrence_occurrence();
CREATE TRIGGER recurrence_occurrences_no_delete BEFORE DELETE ON app.recurrence_occurrences FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
REVOKE ALL ON FUNCTION app_private.guard_recurrence_rule(),app_private.guard_recurrence_occurrence() FROM PUBLIC;

-- Derive lineage at the insertion boundary. Existing lifecycle guards seal it.
CREATE FUNCTION app_private.derive_recurrence_lineage() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE derived uuid; parent_customer uuid; occurrence_customer uuid;
BEGIN
 IF TG_TABLE_NAME='quote_series' THEN
  SELECT r.recurrence_occurrence_id,r.customer_id INTO derived,parent_customer FROM app.service_requests r WHERE r.organization_id=NEW.organization_id AND r.id=NEW.service_request_id;
 ELSIF TG_TABLE_NAME IN ('jobs','production_orders') THEN
  SELECT r.recurrence_occurrence_id,r.customer_id INTO derived,parent_customer FROM app.service_requests r WHERE r.organization_id=NEW.organization_id AND r.id=NEW.source_request_id;
 ELSIF TG_TABLE_NAME='receivables' THEN
  IF NEW.origin_kind='QUOTE' THEN
   SELECT s.recurrence_occurrence_id,s.customer_id INTO derived,parent_customer FROM app.quotes q JOIN app.quote_series s ON(s.organization_id,s.id)=(q.organization_id,q.series_id) WHERE q.organization_id=NEW.organization_id AND q.id=NEW.source_quote_id;
   IF derived IS NOT NULL AND NOT EXISTS(SELECT 1 FROM app.quote_acceptances a LEFT JOIN app.jobs j ON(j.organization_id,j.id)=(a.organization_id,a.converted_job_id) LEFT JOIN app.production_orders o ON(o.organization_id,o.id)=(a.organization_id,a.converted_order_id) WHERE a.organization_id=NEW.organization_id AND a.quote_id=NEW.source_quote_id AND coalesce(j.recurrence_occurrence_id,o.recurrence_occurrence_id)=derived) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='RECURRENCE_WORK_REQUIRED';END IF;
  ELSIF NEW.origin_kind='JOB' THEN
   SELECT j.recurrence_occurrence_id,j.customer_id INTO derived,parent_customer FROM app.jobs j WHERE j.organization_id=NEW.organization_id AND j.id=NEW.source_job_id;
  ELSIF NEW.origin_kind='PRODUCTION_ORDER' THEN
   SELECT o.recurrence_occurrence_id,o.customer_id INTO derived,parent_customer FROM app.production_orders o WHERE o.organization_id=NEW.organization_id AND o.id=NEW.source_order_id;
  END IF;
 END IF;
 IF NEW.recurrence_occurrence_id IS NOT NULL AND NEW.recurrence_occurrence_id IS DISTINCT FROM derived THEN
  IF TG_TABLE_NAME NOT IN ('service_requests','jobs','production_orders') OR derived IS NOT NULL OR app_private.context_command() IS DISTINCT FROM 'ConvertOccurrence' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_RECURRENCE_LINEAGE';END IF;
  derived=NEW.recurrence_occurrence_id;
 END IF;
 IF derived IS NOT NULL THEN
  SELECT customer_id INTO occurrence_customer FROM app.recurrence_occurrences WHERE organization_id=NEW.organization_id AND id=derived;
  IF occurrence_customer IS NULL OR occurrence_customer IS DISTINCT FROM NEW.customer_id OR(parent_customer IS NOT NULL AND parent_customer IS DISTINCT FROM NEW.customer_id) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='RECURRENCE_CUSTOMER_MISMATCH';END IF;
 END IF;
 NEW.recurrence_occurrence_id=derived;RETURN NEW;
END $f$;
CREATE TRIGGER aa_request_recurrence BEFORE INSERT ON app.service_requests FOR EACH ROW EXECUTE FUNCTION app_private.derive_recurrence_lineage();
CREATE TRIGGER aa_series_recurrence BEFORE INSERT ON app.quote_series FOR EACH ROW EXECUTE FUNCTION app_private.derive_recurrence_lineage();
CREATE TRIGGER aa_job_recurrence BEFORE INSERT ON app.jobs FOR EACH ROW EXECUTE FUNCTION app_private.derive_recurrence_lineage();
CREATE TRIGGER aa_order_recurrence BEFORE INSERT ON app.production_orders FOR EACH ROW EXECUTE FUNCTION app_private.derive_recurrence_lineage();
CREATE TRIGGER aa_receivable_recurrence BEFORE INSERT ON app.receivables FOR EACH ROW EXECUTE FUNCTION app_private.derive_recurrence_lineage();
CREATE FUNCTION app_private.validate_occurrence_destination() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NEW.status='CONVERTED' AND NOT(
  EXISTS(SELECT 1 FROM app.service_requests r WHERE(r.organization_id,r.id,r.customer_id,r.recurrence_occurrence_id)=(NEW.organization_id,NEW.converted_request_id,NEW.customer_id,NEW.id))
  OR EXISTS(SELECT 1 FROM app.jobs j WHERE(j.organization_id,j.id,j.customer_id,j.recurrence_occurrence_id)=(NEW.organization_id,NEW.converted_job_id,NEW.customer_id,NEW.id))
  OR EXISTS(SELECT 1 FROM app.production_orders o WHERE(o.organization_id,o.id,o.customer_id,o.recurrence_occurrence_id)=(NEW.organization_id,NEW.converted_order_id,NEW.customer_id,NEW.id))) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_OCCURRENCE_DESTINATION';END IF;
 RETURN NULL;
END $f$;
CREATE CONSTRAINT TRIGGER occurrence_destination AFTER INSERT OR UPDATE ON app.recurrence_occurrences DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.validate_occurrence_destination();
REVOKE ALL ON FUNCTION app_private.derive_recurrence_lineage(),app_private.validate_occurrence_destination() FROM PUBLIC;
CREATE POLICY recurrence_job_insert ON app.jobs FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command()='ConvertOccurrence' AND status='DRAFT' AND recurrence_occurrence_id IS NOT NULL);
CREATE POLICY recurrence_order_insert ON app.production_orders FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command()='ConvertOccurrence' AND status='DRAFT' AND recurrence_occurrence_id IS NOT NULL);
CREATE POLICY recurrence_item_insert ON app.production_items FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command()='ConvertOccurrence' AND EXISTS(SELECT 1 FROM app.production_orders o WHERE o.id=order_id AND o.status='DRAFT' AND o.recurrence_occurrence_id IS NOT NULL));
CREATE POLICY recurrence_operation_insert ON app.production_operations FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.recurrence_management() AND app_private.context_command()='ConvertOccurrence' AND status='PENDING' AND EXISTS(SELECT 1 FROM app.production_orders o WHERE o.id=order_id AND o.status='DRAFT' AND o.recurrence_occurrence_id IS NOT NULL));

-- One row per occurrence; consumers join independently preaggregated facts.
CREATE VIEW app_read.recurrence_lineage WITH(security_invoker=true) AS
 SELECT o.organization_id,o.id AS occurrence_id,o.rule_id,o.customer_id,o.nominal_due_date,o.status,
 o.converted_request_id,o.converted_job_id,o.converted_order_id
 FROM app.recurrence_occurrences o;
GRANT SELECT ON app_read.recurrence_lineage TO app_user_runtime;
COMMIT;
