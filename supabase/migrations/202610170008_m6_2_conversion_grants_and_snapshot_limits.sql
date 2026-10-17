BEGIN;
SET LOCAL ROLE app_migrator;
GRANT UPDATE(converted_job_id) ON app.service_requests TO app_user_runtime;
-- Addresses copied from valid presented snapshots use the contract's 10000-character text limit.
ALTER TABLE app.jobs DROP CONSTRAINT jobs_address_snapshot_check;
ALTER TABLE app.jobs ADD CONSTRAINT jobs_address_snapshot_check CHECK(length(address_snapshot)<=10000);
ALTER TABLE app.visits DROP CONSTRAINT visits_address_snapshot_check;
ALTER TABLE app.visits ADD CONSTRAINT visits_address_snapshot_check CHECK(length(btrim(address_snapshot)) BETWEEN 1 AND 10000);
COMMIT;
