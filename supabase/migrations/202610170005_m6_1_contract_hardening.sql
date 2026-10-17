BEGIN;
SET LOCAL ROLE app_migrator;
CREATE UNIQUE INDEX acceptance_job_destination_uk ON app.quote_acceptances(organization_id,converted_job_id) WHERE converted_job_id IS NOT NULL;
DROP POLICY job_assignments_authz ON app.job_assignments;
CREATE POLICY job_assignments_authz ON app.job_assignments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid() AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=job_assignments.organization_id AND m.id=membership_id AND m.user_id=app_private.context_user()));
DROP POLICY visit_assignments_authz ON app.visit_assignments;
CREATE POLICY visit_assignments_authz ON app.visit_assignments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_is_valid() AND EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=visit_assignments.organization_id AND m.id=membership_id AND m.user_id=app_private.context_user()));
-- Both directions of the conversion cycle validate at commit.
ALTER TABLE app.jobs ALTER CONSTRAINT jobs_organization_id_source_request_id_fkey DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE app.service_requests ALTER CONSTRAINT requests_job_fk DEFERRABLE INITIALLY DEFERRED;
COMMIT;
