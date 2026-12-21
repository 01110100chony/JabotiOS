-- Supabase's postgres role can create roles but cannot SET ROLE to a newly
-- created role without explicit membership. Keep this deploy-only bootstrap
-- separate from the 63 already-applied application migrations.
CREATE SCHEMA jabotios_deploy;
REVOKE ALL ON SCHEMA jabotios_deploy FROM PUBLIC;

CREATE TABLE jabotios_deploy.schema_migrations (
  filename text PRIMARY KEY,
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT transaction_timestamp()
);
REVOKE ALL ON TABLE jabotios_deploy.schema_migrations FROM PUBLIC;

CREATE ROLE app_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE app_authz_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE app_bootstrap NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE app_row_locker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE app_queue_claim NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE app_storage_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

-- Only the migration login receives SET authority. Runtime roles are not
-- members of these helpers and do not receive schema CREATE privileges.
GRANT app_migrator, app_authz_reader, app_bootstrap, app_row_locker,
  app_queue_claim, app_storage_reader TO postgres WITH SET TRUE;
