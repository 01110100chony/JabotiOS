BEGIN;
SET LOCAL ROLE app_migrator;
GRANT USAGE ON SCHEMA app_read TO app_user_runtime;
COMMIT;
