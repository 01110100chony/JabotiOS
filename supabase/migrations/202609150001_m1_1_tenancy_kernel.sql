BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_migrator') THEN
    CREATE ROLE app_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_user_runtime') THEN
    CREATE ROLE app_user_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_public_runtime') THEN
    CREATE ROLE app_public_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_system_runtime') THEN
    CREATE ROLE app_system_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END
$roles$;

ALTER ROLE app_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE app_user_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE app_public_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE app_system_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

DO $database_grants$
BEGIN
  EXECUTE format(
    'GRANT CONNECT, CREATE, TEMPORARY ON DATABASE %I TO app_migrator',
    current_database()
  );
END
$database_grants$;
GRANT USAGE ON SCHEMA auth TO app_migrator;
GRANT REFERENCES ON TABLE auth.users TO app_migrator;

SET LOCAL ROLE app_migrator;

CREATE SCHEMA app AUTHORIZATION app_migrator;
CREATE SCHEMA app_private AUTHORIZATION app_migrator;
CREATE SCHEMA app_read AUTHORIZATION app_migrator;

REVOKE ALL ON SCHEMA app, app_private, app_read FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO app_user_runtime, app_system_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TABLE app.organizations (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  name text NOT NULL,
  slug text NOT NULL,
  timezone text NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL,
  field_enabled boolean NOT NULL,
  textile_enabled boolean NOT NULL,
  plan_label text NOT NULL,
  access_state text NOT NULL,
  member_limit integer NOT NULL,
  object_quota_bytes bigint NOT NULL,
  CONSTRAINT organizations_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT organizations_slug_uk UNIQUE (slug),
  CONSTRAINT organizations_root_ck CHECK (organization_id = id),
  CONSTRAINT organizations_provenance_ck CHECK (provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')),
  CONSTRAINT organizations_version_ck CHECK (version > 0),
  CONSTRAINT organizations_name_ck CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT organizations_slug_ck CHECK (length(btrim(slug)) BETWEEN 1 AND 200),
  CONSTRAINT organizations_timezone_ck CHECK (length(btrim(timezone)) BETWEEN 1 AND 200),
  CONSTRAINT organizations_currency_ck CHECK (currency = 'BRL'),
  CONSTRAINT organizations_status_ck CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  CONSTRAINT organizations_access_state_ck CHECK (access_state IN ('ENABLED', 'SUSPENDED', 'CLOSED')),
  CONSTRAINT organizations_limits_ck CHECK (member_limit > 0 AND object_quota_bytes > 0),
  CONSTRAINT organizations_created_at_finite_ck CHECK (isfinite(created_at)),
  CONSTRAINT organizations_updated_at_finite_ck CHECK (isfinite(updated_at))
);

CREATE TABLE app.memberships (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  user_id uuid NOT NULL,
  role text NOT NULL,
  status text NOT NULL,
  display_name text NOT NULL,
  activated_at timestamptz,
  suspended_at timestamptz,
  CONSTRAINT memberships_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT memberships_user_uk UNIQUE (organization_id, user_id),
  CONSTRAINT memberships_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT memberships_auth_user_fk FOREIGN KEY (user_id)
    REFERENCES auth.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT memberships_provenance_ck CHECK (provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')),
  CONSTRAINT memberships_version_ck CHECK (version > 0),
  CONSTRAINT memberships_role_ck CHECK (role IN ('OWNER', 'MANAGER', 'WORKER')),
  CONSTRAINT memberships_status_ck CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  CONSTRAINT memberships_display_name_ck CHECK (length(btrim(display_name)) BETWEEN 1 AND 200),
  CONSTRAINT memberships_state_ck CHECK (
    (status = 'ACTIVE' AND activated_at IS NOT NULL AND suspended_at IS NULL)
    OR (status = 'SUSPENDED' AND activated_at IS NOT NULL AND suspended_at IS NOT NULL)
    OR (status = 'REVOKED' AND activated_at IS NOT NULL)
  ),
  CONSTRAINT memberships_created_at_finite_ck CHECK (isfinite(created_at)),
  CONSTRAINT memberships_updated_at_finite_ck CHECK (isfinite(updated_at)),
  CONSTRAINT memberships_activated_at_finite_ck CHECK (activated_at IS NULL OR isfinite(activated_at)),
  CONSTRAINT memberships_suspended_at_finite_ck CHECK (suspended_at IS NULL OR isfinite(suspended_at))
);

CREATE INDEX memberships_organization_fk_idx ON app.memberships (organization_id);
CREATE INDEX memberships_status_idx ON app.memberships (organization_id, status, created_at, id);

CREATE TABLE app.retention_policies (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  data_class text NOT NULL,
  policy_version integer NOT NULL,
  status text NOT NULL,
  minimum_days integer,
  raw_days integer,
  basis_reference text,
  approved_at timestamptz,
  CONSTRAINT retention_policies_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT retention_policies_class_version_uk UNIQUE (organization_id, data_class, policy_version),
  CONSTRAINT retention_policies_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT retention_policies_provenance_ck CHECK (provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')),
  CONSTRAINT retention_policies_version_ck CHECK (version > 0),
  CONSTRAINT retention_policies_class_ck CHECK (data_class IN ('FINANCIAL', 'AUDIT', 'OPERATIONAL_FILE', 'ISSUED_DOCUMENT', 'RAW_PROVIDER', 'TEMPORARY', 'EXPORT', 'BACKUP')),
  CONSTRAINT retention_policies_policy_version_ck CHECK (policy_version > 0),
  CONSTRAINT retention_policies_status_ck CHECK (status IN ('DRAFT', 'APPROVED', 'RETIRED')),
  CONSTRAINT retention_policies_minimum_days_ck CHECK (minimum_days IS NULL OR minimum_days >= 0),
  CONSTRAINT retention_policies_raw_days_ck CHECK (raw_days IS NULL OR raw_days > 0),
  CONSTRAINT retention_policies_approval_ck CHECK (
    (status = 'DRAFT' AND approved_at IS NULL)
    OR (status IN ('APPROVED', 'RETIRED') AND approved_at IS NOT NULL AND length(btrim(basis_reference)) > 0)
  ),
  CONSTRAINT retention_policies_basis_length_ck CHECK (basis_reference IS NULL OR length(basis_reference) <= 10000),
  CONSTRAINT retention_policies_created_at_finite_ck CHECK (isfinite(created_at)),
  CONSTRAINT retention_policies_updated_at_finite_ck CHECK (isfinite(updated_at)),
  CONSTRAINT retention_policies_approved_at_finite_ck CHECK (approved_at IS NULL OR isfinite(approved_at))
);

CREATE INDEX retention_policies_organization_fk_idx ON app.retention_policies (organization_id);
CREATE INDEX retention_policies_status_idx ON app.retention_policies (organization_id, status, created_at, id);

CREATE TABLE app.audit_events (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  principal_mode text NOT NULL,
  actor_user_id uuid,
  system_operation text,
  command_name text NOT NULL,
  target_kind text NOT NULL,
  target_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL,
  source text NOT NULL,
  before_summary jsonb,
  after_summary jsonb NOT NULL,
  reason text,
  retention_policy_id uuid NOT NULL,
  CONSTRAINT audit_events_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT audit_events_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT audit_events_retention_policy_fk FOREIGN KEY (organization_id, retention_policy_id)
    REFERENCES app.retention_policies (organization_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT audit_events_provenance_ck CHECK (provenance_source IN ('USER_ENTRY', 'IMPORT', 'SYSTEM', 'PROVIDER')),
  CONSTRAINT audit_events_principal_mode_ck CHECK (principal_mode IN ('USER', 'SYSTEM')),
  CONSTRAINT audit_events_actor_ck CHECK (
    (principal_mode = 'USER' AND actor_user_id IS NOT NULL AND system_operation IS NULL)
    OR (principal_mode = 'SYSTEM' AND actor_user_id IS NULL AND system_operation IS NOT NULL)
  ),
  CONSTRAINT audit_events_command_ck CHECK (length(btrim(command_name)) BETWEEN 1 AND 200),
  CONSTRAINT audit_events_target_kind_ck CHECK (length(btrim(target_kind)) BETWEEN 1 AND 200),
  CONSTRAINT audit_events_source_ck CHECK (length(btrim(source)) BETWEEN 1 AND 200),
  CONSTRAINT audit_events_system_operation_ck CHECK (system_operation IS NULL OR length(system_operation) <= 512),
  CONSTRAINT audit_events_reason_ck CHECK (reason IS NULL OR length(reason) <= 10000),
  CONSTRAINT audit_events_after_summary_ck CHECK (jsonb_typeof(after_summary) = 'object'),
  CONSTRAINT audit_events_before_summary_ck CHECK (before_summary IS NULL OR jsonb_typeof(before_summary) = 'object'),
  CONSTRAINT audit_events_created_at_finite_ck CHECK (isfinite(created_at)),
  CONSTRAINT audit_events_occurred_at_finite_ck CHECK (isfinite(occurred_at))
);

CREATE INDEX audit_events_organization_fk_idx ON app.audit_events (organization_id);
CREATE INDEX audit_events_retention_policy_fk_idx ON app.audit_events (organization_id, retention_policy_id);
CREATE INDEX audit_events_target_idx ON app.audit_events (organization_id, target_kind, target_id, occurred_at, id);
CREATE INDEX audit_events_correlation_idx ON app.audit_events (organization_id, correlation_id);

CREATE TABLE app.command_receipts (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  principal_mode text NOT NULL,
  principal_key text NOT NULL,
  command_name text NOT NULL,
  request_hash bytea NOT NULL,
  result_kind text NOT NULL,
  result_ids uuid[] NOT NULL,
  completed_at timestamptz NOT NULL,
  CONSTRAINT command_receipts_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT command_receipts_operation_uk UNIQUE (organization_id, principal_mode, principal_key, command_name, client_operation_id),
  CONSTRAINT command_receipts_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT command_receipts_provenance_ck CHECK (provenance_source IN ('USER_ENTRY', 'IMPORT', 'SYSTEM', 'PROVIDER')),
  CONSTRAINT command_receipts_principal_mode_ck CHECK (principal_mode IN ('USER', 'SYSTEM')),
  CONSTRAINT command_receipts_principal_key_ck CHECK (length(btrim(principal_key)) BETWEEN 1 AND 512),
  CONSTRAINT command_receipts_command_ck CHECK (length(btrim(command_name)) BETWEEN 1 AND 200),
  CONSTRAINT command_receipts_hash_ck CHECK (octet_length(request_hash) = 32),
  CONSTRAINT command_receipts_result_kind_ck CHECK (length(btrim(result_kind)) BETWEEN 1 AND 200),
  CONSTRAINT command_receipts_created_at_finite_ck CHECK (isfinite(created_at)),
  CONSTRAINT command_receipts_completed_at_finite_ck CHECK (isfinite(completed_at))
);

CREATE INDEX command_receipts_organization_fk_idx ON app.command_receipts (organization_id);

CREATE FUNCTION app_private.guard_organizations_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.provenance_source IS DISTINCT FROM OLD.provenance_source
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.client_operation_id IS DISTINCT FROM OLD.client_operation_id
     OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable organization field';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale organization version';
  END IF;
  IF OLD.status = 'CLOSED' AND NEW.status <> 'CLOSED' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'closed organization is terminal';
  END IF;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

CREATE FUNCTION app_private.guard_memberships_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.provenance_source IS DISTINCT FROM OLD.provenance_source
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.client_operation_id IS DISTINCT FROM OLD.client_operation_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable membership field';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale membership version';
  END IF;
  IF OLD.status = 'REVOKED' AND NEW.status <> 'REVOKED' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'revoked membership is terminal';
  END IF;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

CREATE FUNCTION app_private.guard_retention_policy_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.provenance_source IS DISTINCT FROM OLD.provenance_source
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.client_operation_id IS DISTINCT FROM OLD.client_operation_id
     OR NEW.data_class IS DISTINCT FROM OLD.data_class
     OR NEW.policy_version IS DISTINCT FROM OLD.policy_version THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable retention policy field';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale retention policy version';
  END IF;
  IF OLD.status = 'RETIRED' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'retired retention policy is immutable';
  END IF;
  IF OLD.status = 'APPROVED' AND (
    NEW.minimum_days IS DISTINCT FROM OLD.minimum_days
    OR NEW.raw_days IS DISTINCT FROM OLD.raw_days
    OR NEW.basis_reference IS DISTINCT FROM OLD.basis_reference
    OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
    OR NEW.status <> 'RETIRED'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'approved retention policy is sealed';
  END IF;
  IF OLD.status = 'DRAFT' AND NEW.status NOT IN ('DRAFT', 'APPROVED') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid retention policy transition';
  END IF;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

CREATE FUNCTION app_private.reject_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'domain rows cannot be deleted';
END
$function$;

CREATE FUNCTION app_private.reject_fact_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'append-only fact cannot be changed';
END
$function$;

REVOKE ALL ON FUNCTION app_private.guard_organizations_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.guard_memberships_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.guard_retention_policy_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.reject_delete() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.reject_fact_change() FROM PUBLIC;

CREATE TRIGGER organizations_guard_update
BEFORE UPDATE ON app.organizations
FOR EACH ROW EXECUTE FUNCTION app_private.guard_organizations_update();
CREATE TRIGGER organizations_reject_delete
BEFORE DELETE ON app.organizations
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

CREATE TRIGGER memberships_guard_update
BEFORE UPDATE ON app.memberships
FOR EACH ROW EXECUTE FUNCTION app_private.guard_memberships_update();
CREATE TRIGGER memberships_reject_delete
BEFORE DELETE ON app.memberships
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

CREATE TRIGGER retention_policies_guard_update
BEFORE UPDATE ON app.retention_policies
FOR EACH ROW EXECUTE FUNCTION app_private.guard_retention_policy_update();
CREATE TRIGGER retention_policies_reject_delete
BEFORE DELETE ON app.retention_policies
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

CREATE TRIGGER audit_events_reject_change
BEFORE UPDATE OR DELETE ON app.audit_events
FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE TRIGGER command_receipts_reject_change
BEFORE UPDATE OR DELETE ON app.command_receipts
FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();

ALTER TABLE app.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE app.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE app.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.audit_events FORCE ROW LEVEL SECURITY;
ALTER TABLE app.command_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.command_receipts FORCE ROW LEVEL SECURITY;
ALTER TABLE app.retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.retention_policies FORCE ROW LEVEL SECURITY;

-- M1.1 materializes the five primary families as explicit deny-only policies.
-- M1.2 replaces these predicates after the context/authz helpers exist.
CREATE POLICY org_select_m1_1_deny ON app.organizations FOR SELECT TO app_user_runtime, app_system_runtime USING (false);
CREATE POLICY org_insert_m1_1_deny ON app.organizations FOR INSERT TO app_user_runtime WITH CHECK (false);
CREATE POLICY org_update_m1_1_deny ON app.organizations FOR UPDATE TO app_user_runtime, app_system_runtime USING (false) WITH CHECK (false);
CREATE POLICY mem_select_m1_1_deny ON app.memberships FOR SELECT TO app_user_runtime USING (false);
CREATE POLICY mem_insert_m1_1_deny ON app.memberships FOR INSERT TO app_user_runtime WITH CHECK (false);
CREATE POLICY mem_update_m1_1_deny ON app.memberships FOR UPDATE TO app_user_runtime USING (false) WITH CHECK (false);
CREATE POLICY audit_select_m1_1_deny ON app.audit_events FOR SELECT TO app_user_runtime USING (false);
CREATE POLICY audit_insert_m1_1_deny ON app.audit_events FOR INSERT TO app_user_runtime, app_system_runtime WITH CHECK (false);
CREATE POLICY receipt_select_m1_1_deny ON app.command_receipts FOR SELECT TO app_user_runtime, app_system_runtime USING (false);
CREATE POLICY receipt_insert_m1_1_deny ON app.command_receipts FOR INSERT TO app_user_runtime, app_system_runtime WITH CHECK (false);
CREATE POLICY retention_select_m1_1_deny ON app.retention_policies FOR SELECT TO app_user_runtime, app_system_runtime USING (false);
CREATE POLICY retention_insert_m1_1_deny ON app.retention_policies FOR INSERT TO app_user_runtime, app_system_runtime WITH CHECK (false);
CREATE POLICY retention_update_m1_1_deny ON app.retention_policies FOR UPDATE TO app_user_runtime, app_system_runtime USING (false) WITH CHECK (false);

GRANT SELECT, INSERT, UPDATE ON app.organizations TO app_user_runtime;
GRANT SELECT, UPDATE ON app.organizations TO app_system_runtime;
GRANT SELECT, INSERT, UPDATE ON app.memberships TO app_user_runtime;
GRANT SELECT, INSERT ON app.audit_events TO app_user_runtime;
GRANT INSERT ON app.audit_events TO app_system_runtime;
GRANT SELECT, INSERT ON app.command_receipts TO app_user_runtime, app_system_runtime;
GRANT SELECT, INSERT, UPDATE ON app.retention_policies TO app_user_runtime, app_system_runtime;

COMMIT;
