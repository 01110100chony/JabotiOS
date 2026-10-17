BEGIN;
SET LOCAL ROLE app_migrator;
-- M6.1: Field-only prefix. Recurrence/order relations remain with their owning steps.
CREATE TABLE app.jobs (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL, client_operation_id uuid NOT NULL, version bigint NOT NULL DEFAULT 1 CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 customer_id uuid NOT NULL, service_location_id uuid, public_number text NOT NULL, title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 256),
 description text NOT NULL CHECK(length(description)<=10000), status text NOT NULL CHECK(status IN ('DRAFT','READY','IN_PROGRESS','ON_HOLD','COMPLETED','CANCELLED')),
 address_snapshot text CHECK(length(address_snapshot)<=2048),source_request_id uuid,previous_job_id uuid,return_reason text,
 ready_at timestamptz,started_at timestamptz,completed_at timestamptz,cancelled_at timestamptz,delivery_acknowledged_at timestamptz,
 delivery_note text,no_visit_exception_reason text,evidence_required_count integer NOT NULL DEFAULT 0 CHECK(evidence_required_count>=0),
 UNIQUE(organization_id,id),UNIQUE(organization_id,public_number),UNIQUE(organization_id,customer_id,id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,customer_id) REFERENCES app.customers(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,service_location_id) REFERENCES app.service_locations(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,source_request_id) REFERENCES app.service_requests(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,customer_id,previous_job_id) REFERENCES app.jobs(organization_id,customer_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK((previous_job_id IS NULL)=(return_reason IS NULL)),CHECK(previous_job_id IS DISTINCT FROM id),
 CHECK(status='DRAFT' OR status='CANCELLED' OR ready_at IS NOT NULL),
 CHECK(status NOT IN ('IN_PROGRESS','COMPLETED') OR started_at IS NOT NULL),
 CHECK((status='COMPLETED')=(completed_at IS NOT NULL)),CHECK((status='CANCELLED')=(cancelled_at IS NOT NULL)),
 CHECK(status<>'COMPLETED' OR delivery_acknowledged_at IS NOT NULL),
 CHECK(ready_at IS NULL OR started_at IS NULL OR ready_at<=started_at),
 CHECK(started_at IS NULL OR completed_at IS NULL OR started_at<=completed_at),
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND (ready_at IS NULL OR isfinite(ready_at)) AND(started_at IS NULL OR isfinite(started_at)) AND(completed_at IS NULL OR isfinite(completed_at)) AND(cancelled_at IS NULL OR isfinite(cancelled_at)) AND(delivery_acknowledged_at IS NULL OR isfinite(delivery_acknowledged_at)))
);
CREATE TABLE app.visits (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 job_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('FIRST','RETURN')),status text NOT NULL CHECK(status IN ('SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED','NO_SHOW')),
 scheduled_start timestamptz NOT NULL,scheduled_end timestamptz NOT NULL,started_at timestamptz,completed_at timestamptz,closed_at timestamptz,
 outcome_note text,reschedule_count integer NOT NULL DEFAULT 0 CHECK(reschedule_count>=0),address_snapshot text NOT NULL CHECK(length(btrim(address_snapshot)) BETWEEN 1 AND 2048),operational_note text,
 UNIQUE(organization_id,id),UNIQUE(organization_id,job_id,id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(scheduled_end>scheduled_start),CHECK(status<>'IN_PROGRESS' OR started_at IS NOT NULL),
 CHECK((status='COMPLETED')=(completed_at IS NOT NULL)),CHECK((status IN ('COMPLETED','CANCELLED','NO_SHOW'))=(closed_at IS NOT NULL)),
 CHECK(status<>'COMPLETED' OR(started_at IS NOT NULL AND started_at<=completed_at AND closed_at=completed_at)),
 CHECK(status NOT IN ('SCHEDULED','NO_SHOW','CANCELLED') OR started_at IS NULL),
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND isfinite(scheduled_start) AND isfinite(scheduled_end) AND(started_at IS NULL OR isfinite(started_at)) AND(completed_at IS NULL OR isfinite(completed_at)) AND(closed_at IS NULL OR isfinite(closed_at)))
);
CREATE UNIQUE INDEX visits_first_uk ON app.visits(organization_id,job_id) WHERE kind='FIRST' AND status IN ('SCHEDULED','IN_PROGRESS','COMPLETED');
CREATE INDEX jobs_customer_completed_idx ON app.jobs(organization_id,customer_id,completed_at,id);
CREATE INDEX jobs_location_idx ON app.jobs(organization_id,service_location_id);
CREATE INDEX jobs_request_idx ON app.jobs(organization_id,source_request_id);
CREATE INDEX jobs_previous_idx ON app.jobs(organization_id,previous_job_id);
CREATE INDEX visits_schedule_idx ON app.visits(organization_id,scheduled_start,id);
CREATE INDEX visits_job_completed_idx ON app.visits(organization_id,job_id,completed_at);
CREATE TABLE app.job_assignments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 job_id uuid NOT NULL,membership_id uuid NOT NULL,assigned_at timestamptz NOT NULL DEFAULT transaction_timestamp(),revoked_at timestamptz,
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,membership_id) REFERENCES app.memberships(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND isfinite(assigned_at) AND(revoked_at IS NULL OR (isfinite(revoked_at) AND revoked_at>=assigned_at)))
);
CREATE UNIQUE INDEX job_assignments_active_uk ON app.job_assignments(organization_id,job_id,membership_id) WHERE revoked_at IS NULL;
CREATE INDEX job_assignments_member_idx ON app.job_assignments(organization_id,membership_id);
CREATE TABLE app.visit_assignments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 visit_id uuid NOT NULL,membership_id uuid NOT NULL,assigned_at timestamptz NOT NULL DEFAULT transaction_timestamp(),revoked_at timestamptz,
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,visit_id) REFERENCES app.visits(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,membership_id) REFERENCES app.memberships(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND isfinite(assigned_at) AND(revoked_at IS NULL OR (isfinite(revoked_at) AND revoked_at>=assigned_at)))
);
CREATE UNIQUE INDEX visit_assignments_active_uk ON app.visit_assignments(organization_id,visit_id,membership_id) WHERE revoked_at IS NULL;
CREATE INDEX visit_assignments_member_idx ON app.visit_assignments(organization_id,membership_id);
CREATE TABLE app.checklist_items (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),job_id uuid NOT NULL,visit_id uuid,
 position integer NOT NULL CHECK(position>0),label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 512),required boolean NOT NULL,template_version text NOT NULL CHECK(length(btrim(template_version)) BETWEEN 1 AND 128),
 done boolean NOT NULL DEFAULT false,done_at timestamptz,done_membership_id uuid,note text,
 UNIQUE(organization_id,id),UNIQUE(organization_id,job_id,position),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,job_id,visit_id) REFERENCES app.visits(organization_id,job_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,done_membership_id) REFERENCES app.memberships(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(done=(done_at IS NOT NULL)),CHECK(done=(done_membership_id IS NOT NULL)),
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND(done_at IS NULL OR isfinite(done_at)))
);
CREATE INDEX checklist_visit_idx ON app.checklist_items(organization_id,visit_id);
CREATE INDEX checklist_done_member_idx ON app.checklist_items(organization_id,done_membership_id);
CREATE TABLE app.material_usages (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),job_id uuid NOT NULL,visit_id uuid,catalog_item_id uuid,
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 512),unit text NOT NULL CHECK(length(btrim(unit)) BETWEEN 1 AND 32),
 quantity_scale smallint NOT NULL CHECK(quantity_scale BETWEEN 0 AND 6),quantity numeric(18,6) NOT NULL CHECK(quantity<>'NaN'::numeric AND quantity>0 AND quantity=trunc(quantity,quantity_scale)),
 used_at timestamptz NOT NULL,cost_minor bigint CHECK(cost_minor BETWEEN 0 AND 9000000000000000),currency char(3) NOT NULL CHECK(currency='BRL'),voided_at timestamptz,void_reason text,
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,job_id,visit_id) REFERENCES app.visits(organization_id,job_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,catalog_item_id) REFERENCES app.catalog_items(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK((voided_at IS NULL)=(void_reason IS NULL)),CHECK(void_reason IS NULL OR length(btrim(void_reason)) BETWEEN 1 AND 1000),
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND isfinite(used_at) AND(voided_at IS NULL OR isfinite(voided_at)))
);
CREATE INDEX material_job_idx ON app.material_usages(organization_id,job_id);
CREATE INDEX material_visit_idx ON app.material_usages(organization_id,visit_id);
CREATE INDEX material_catalog_idx ON app.material_usages(organization_id,catalog_item_id);
CREATE TABLE app.job_attachments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 job_id uuid NOT NULL,stored_object_id uuid NOT NULL,purpose text NOT NULL CHECK(purpose IN ('PDF','EVIDENCE','REFERENCE')),attached_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 UNIQUE(organization_id,id),UNIQUE(organization_id,stored_object_id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,stored_object_id) REFERENCES app.stored_objects(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(isfinite(created_at) AND isfinite(attached_at))
);
CREATE INDEX job_attachments_parent_idx ON app.job_attachments(organization_id,job_id);
CREATE TRIGGER job_attachments_no_change BEFORE UPDATE OR DELETE ON app.job_attachments FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE TABLE app.visit_attachments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 visit_id uuid NOT NULL,stored_object_id uuid NOT NULL,purpose text NOT NULL CHECK(purpose IN ('PDF','EVIDENCE','REFERENCE')),attached_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 UNIQUE(organization_id,id),UNIQUE(organization_id,stored_object_id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,visit_id) REFERENCES app.visits(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,stored_object_id) REFERENCES app.stored_objects(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(isfinite(created_at) AND isfinite(attached_at))
);
CREATE INDEX visit_attachments_parent_idx ON app.visit_attachments(organization_id,visit_id);
CREATE TRIGGER visit_attachments_no_change BEFORE UPDATE OR DELETE ON app.visit_attachments FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
ALTER TABLE app.service_requests ADD COLUMN converted_job_id uuid;
ALTER TABLE app.service_requests ADD CONSTRAINT requests_job_fk FOREIGN KEY(organization_id,converted_job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX requests_job_idx ON app.service_requests(organization_id,converted_job_id);
ALTER TABLE app.service_requests DROP CONSTRAINT service_requests_conversion_ck;
ALTER TABLE app.service_requests ADD CONSTRAINT service_requests_conversion_ck CHECK((status='CONVERTED' AND num_nonnulls(converted_series_id,converted_job_id)=1 AND converted_at IS NOT NULL) OR(status<>'CONVERTED' AND converted_series_id IS NULL AND converted_job_id IS NULL AND converted_at IS NULL));
ALTER TABLE app.quote_acceptances ADD COLUMN converted_job_id uuid,ADD COLUMN converted_at timestamptz;
ALTER TABLE app.quote_acceptances ADD CONSTRAINT acceptance_job_fk FOREIGN KEY(organization_id,converted_job_id) REFERENCES app.jobs(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 ADD CONSTRAINT acceptance_conversion_ck CHECK((converted_job_id IS NULL)=(converted_at IS NULL)),ADD CONSTRAINT acceptance_conversion_finite_ck CHECK(converted_at IS NULL OR isfinite(converted_at));
CREATE INDEX acceptance_job_idx ON app.quote_acceptances(organization_id,converted_job_id);
-- Authorization reader sees only the scoped tenant and only through narrow helpers.
GRANT SELECT ON app.jobs,app.visits,app.job_assignments,app.visit_assignments,app.job_attachments,app.visit_attachments TO app_authz_reader;
GRANT SELECT(id) ON app.memberships TO app_authz_reader;
CREATE FUNCTION app_private.field_management() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_is_valid() AND app_private.context_mode()='USER' AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational()
$f$;
CREATE FUNCTION app_private.field_member() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_is_valid() AND app_private.context_mode()='USER' AND app_private.active_role() IN ('OWNER','MANAGER','WORKER') AND app_private.organization_is_operational()
$f$;
CREATE FUNCTION app_private.field_job_assigned(p_job uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.field_member() AND EXISTS(SELECT 1 FROM app.job_assignments a JOIN app.memberships m ON m.organization_id=a.organization_id AND m.id=a.membership_id WHERE a.organization_id=app_private.context_org() AND a.job_id=p_job AND a.revoked_at IS NULL AND m.user_id=app_private.context_user() AND m.status='ACTIVE')
$f$;
CREATE FUNCTION app_private.field_child_scope(p_job uuid,p_visit uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.field_management() OR(app_private.field_member() AND(app_private.field_job_assigned(p_job) OR(p_visit IS NOT NULL AND EXISTS(SELECT 1 FROM app.visit_assignments a JOIN app.memberships m ON m.organization_id=a.organization_id AND m.id=a.membership_id JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id WHERE a.organization_id=app_private.context_org() AND a.visit_id=p_visit AND v.job_id=p_job AND a.revoked_at IS NULL AND m.user_id=app_private.context_user() AND m.status='ACTIVE'))))
$f$;
CREATE FUNCTION app_private.field_job_scope(p_job uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.field_management() OR(app_private.field_member() AND(app_private.field_job_assigned(p_job) OR EXISTS(SELECT 1 FROM app.visits v WHERE v.organization_id=app_private.context_org() AND v.job_id=p_job AND app_private.field_child_scope(p_job,v.id))))
$f$;
CREATE FUNCTION app_private.field_object_scope(p_object uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.field_member() AND(EXISTS(SELECT 1 FROM app.job_attachments a WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object AND app_private.field_child_scope(a.job_id,NULL)) OR EXISTS(SELECT 1 FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id WHERE a.organization_id=app_private.context_org() AND a.stored_object_id=p_object AND app_private.field_child_scope(v.job_id,v.id)))
$f$;
ALTER TABLE app.jobs ENABLE ROW LEVEL SECURITY;ALTER TABLE app.jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY jobs_authz ON app.jobs FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid());
ALTER TABLE app.visits ENABLE ROW LEVEL SECURITY;ALTER TABLE app.visits FORCE ROW LEVEL SECURITY;
CREATE POLICY visits_authz ON app.visits FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid());
ALTER TABLE app.job_assignments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.job_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY job_assignments_authz ON app.job_assignments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid());
ALTER TABLE app.visit_assignments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.visit_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY visit_assignments_authz ON app.visit_assignments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid());
ALTER TABLE app.checklist_items ENABLE ROW LEVEL SECURITY;ALTER TABLE app.checklist_items FORCE ROW LEVEL SECURITY;
ALTER TABLE app.material_usages ENABLE ROW LEVEL SECURITY;ALTER TABLE app.material_usages FORCE ROW LEVEL SECURITY;
ALTER TABLE app.job_attachments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.job_attachments FORCE ROW LEVEL SECURITY;
CREATE POLICY job_attachments_authz ON app.job_attachments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid());
ALTER TABLE app.visit_attachments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.visit_attachments FORCE ROW LEVEL SECURITY;
CREATE POLICY visit_attachments_authz ON app.visit_attachments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid());
GRANT SELECT,INSERT,UPDATE ON app.jobs,app.visits,app.job_assignments,app.visit_assignments,app.checklist_items,app.material_usages TO app_user_runtime;
GRANT SELECT,INSERT ON app.job_attachments,app.visit_attachments TO app_user_runtime;
GRANT UPDATE(converted_job_id,converted_at,version,updated_at) ON app.quote_acceptances TO app_user_runtime;
CREATE POLICY field_jobs_select ON app.jobs FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_job_scope(id));
CREATE POLICY field_jobs_insert ON app.jobs FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND status='DRAFT' AND app_private.context_command() IN ('CreateJob','CreateReturnJob','ConvertRequest','ConvertAcceptedQuote'));
CREATE POLICY field_jobs_update ON app.jobs FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command() IN ('PrepareJob','StartJob','HoldJob','CompleteJob','CancelJob')) WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management());
CREATE POLICY field_visits_select ON app.visits FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,id));
CREATE POLICY field_visits_insert ON app.visits FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND status='SCHEDULED' AND app_private.context_command()='ScheduleVisit');
CREATE POLICY field_visits_update ON app.visits FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,id) AND((app_private.field_management() AND app_private.context_command() IN ('RescheduleVisit','StartVisit','CompleteVisit','MarkNoShow','CancelVisit','CancelJob')) OR(app_private.context_command() IN ('StartVisit','CompleteVisit') AND app_private.active_role()='WORKER'))) WITH CHECK(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,id));
CREATE POLICY job_assignments_select ON app.job_assignments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND(app_private.field_management() OR EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=job_assignments.organization_id AND m.id=membership_id AND m.user_id=app_private.context_user())));
CREATE POLICY job_assignments_insert ON app.job_assignments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command()='AssignJob' AND revoked_at IS NULL);
CREATE POLICY job_assignments_update ON app.job_assignments FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command()='RevokeJobAssignment') WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management());
CREATE POLICY visit_assignments_select ON app.visit_assignments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND(app_private.field_management() OR EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=visit_assignments.organization_id AND m.id=membership_id AND m.user_id=app_private.context_user())));
CREATE POLICY visit_assignments_insert ON app.visit_assignments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command()='AssignVisit' AND revoked_at IS NULL);
CREATE POLICY visit_assignments_update ON app.visit_assignments FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command()='RevokeVisitAssignment') WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management());
CREATE POLICY field_checklist_select ON app.checklist_items FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,visit_id));
CREATE POLICY field_checklist_insert ON app.checklist_items FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command()='InstantiateChecklist' AND EXISTS(SELECT 1 FROM app.jobs j WHERE j.id=job_id AND j.status='DRAFT'));
CREATE POLICY field_checklist_update ON app.checklist_items FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,visit_id) AND app_private.context_command() IN ('CompleteChecklistItem','UndoChecklistItem')) WITH CHECK(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,visit_id));
CREATE POLICY field_material_select ON app.material_usages FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,visit_id));
CREATE POLICY field_material_insert ON app.material_usages FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,visit_id) AND app_private.context_command()='RecordMaterialUsage' AND(app_private.field_management() OR cost_minor IS NULL));
CREATE POLICY field_material_update ON app.material_usages FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,visit_id) AND app_private.context_command()='VoidMaterialUsage' AND(app_private.field_management() OR cost_minor IS NULL)) WITH CHECK(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,visit_id));
CREATE POLICY field_job_link_select ON app.job_attachments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,NULL));
CREATE POLICY field_job_link_insert ON app.job_attachments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_child_scope(job_id,NULL) AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject','GenerateJobPdf'));
CREATE POLICY field_visit_link_select ON app.visit_attachments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND EXISTS(SELECT 1 FROM app.visits v WHERE v.id=visit_id AND app_private.field_child_scope(v.job_id,v.id)));
CREATE POLICY field_visit_link_insert ON app.visit_attachments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject') AND EXISTS(SELECT 1 FROM app.visits v WHERE v.id=visit_id AND app_private.field_child_scope(v.job_id,v.id)));
CREATE POLICY field_acceptance_update ON app.quote_acceptances FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command()='ConvertAcceptedQuote') WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management());
CREATE POLICY field_org_lock_select ON app.organizations FOR SELECT TO app_row_locker USING(id=app_private.context_org() AND app_private.field_member() AND app_private.context_command() IN ('CreateJob','PrepareJob','AssignJob','RevokeJobAssignment','AssignVisit','RevokeVisitAssignment','InstantiateChecklist','ScheduleVisit','ConvertAcceptedQuote','ConvertRequest','StartJob','HoldJob','RescheduleVisit','StartVisit','CompleteVisit','MarkNoShow','CancelVisit','CompleteChecklistItem','UndoChecklistItem','RecordMaterialUsage','VoidMaterialUsage','CompleteJob','CancelJob','CreateReturnJob','ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload','GenerateJobPdf'));
CREATE POLICY field_org_lock_update ON app.organizations FOR UPDATE TO app_row_locker USING(id=app_private.context_org() AND app_private.field_member() AND app_private.context_command() IN ('CreateJob','PrepareJob','AssignJob','RevokeJobAssignment','AssignVisit','RevokeVisitAssignment','InstantiateChecklist','ScheduleVisit','ConvertAcceptedQuote','ConvertRequest','StartJob','HoldJob','RescheduleVisit','StartVisit','CompleteVisit','MarkNoShow','CancelVisit','CompleteChecklistItem','UndoChecklistItem','RecordMaterialUsage','VoidMaterialUsage','CompleteJob','CancelJob','CreateReturnJob','ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload','GenerateJobPdf')) WITH CHECK(false);
-- Worker CRM entrypoints are explicit minimal projections; broad CRM commands remain O/M.
CREATE POLICY field_customer_select ON app.customers FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.context_command()='AssignedCustomerContext' AND EXISTS(SELECT 1 FROM app.jobs j WHERE j.customer_id=customers.id AND app_private.field_job_scope(j.id)));
CREATE POLICY field_contact_select ON app.contacts FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.context_command()='AssignedOperationalContacts' AND operational_visible AND status='ACTIVE' AND EXISTS(SELECT 1 FROM app.jobs j WHERE j.customer_id=contacts.customer_id AND app_private.field_job_scope(j.id)));
CREATE POLICY field_location_select ON app.service_locations FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.context_command()='AssignedLocation' AND EXISTS(SELECT 1 FROM app.jobs j WHERE j.service_location_id=service_locations.id AND app_private.field_job_scope(j.id)));
REVOKE ALL ON FUNCTION app_private.field_management(),app_private.field_member(),app_private.field_job_assigned(uuid),app_private.field_child_scope(uuid,uuid),app_private.field_job_scope(uuid),app_private.field_object_scope(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.field_management(),app_private.field_member(),app_private.field_job_assigned(uuid),app_private.field_child_scope(uuid,uuid),app_private.field_job_scope(uuid),app_private.field_object_scope(uuid) TO app_user_runtime,app_authz_reader,app_row_locker;
RESET ROLE;
ALTER FUNCTION app_private.field_job_assigned(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.field_child_scope(uuid,uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.field_job_scope(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.field_object_scope(uuid) OWNER TO app_authz_reader;
COMMIT;
