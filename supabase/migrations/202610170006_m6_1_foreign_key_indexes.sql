BEGIN;
SET LOCAL ROLE app_migrator;
-- Revoked assignment rows remain historical; partial active uniques do not cover all FK rows.
CREATE INDEX job_assignments_job_fk_idx ON app.job_assignments(organization_id,job_id);
CREATE INDEX visit_assignments_visit_fk_idx ON app.visit_assignments(organization_id,visit_id);
CREATE INDEX material_job_visit_fk_idx ON app.material_usages(organization_id,job_id,visit_id);
COMMIT;
