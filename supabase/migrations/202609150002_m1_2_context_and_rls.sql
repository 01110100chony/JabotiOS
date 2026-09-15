BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_authz_reader') THEN
    CREATE ROLE app_authz_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_bootstrap') THEN
    CREATE ROLE app_bootstrap NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_row_locker') THEN
    CREATE ROLE app_row_locker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END
$roles$;

ALTER ROLE app_authz_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE app_bootstrap NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE app_row_locker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

SET LOCAL ROLE app_migrator;

CREATE FUNCTION app_private.context_mode()
RETURNS text
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT CASE current_setting('app.mode', true)
    WHEN 'USER' THEN 'USER'
    WHEN 'PUBLIC_CAPABILITY' THEN 'PUBLIC_CAPABILITY'
    WHEN 'SYSTEM' THEN 'SYSTEM'
    ELSE NULL
  END
$function$;

CREATE FUNCTION app_private.context_org()
RETURNS uuid
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT CASE
    WHEN pg_catalog.pg_input_is_valid(NULLIF(current_setting('app.organization_id', true), ''), 'uuid')
    THEN NULLIF(current_setting('app.organization_id', true), '')::uuid
    ELSE NULL
  END
$function$;

CREATE FUNCTION app_private.context_user()
RETURNS uuid
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT CASE
    WHEN pg_catalog.pg_input_is_valid(NULLIF(current_setting('app.user_id', true), ''), 'uuid')
    THEN NULLIF(current_setting('app.user_id', true), '')::uuid
    ELSE NULL
  END
$function$;

CREATE FUNCTION app_private.context_capability()
RETURNS uuid
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT CASE
    WHEN pg_catalog.pg_input_is_valid(NULLIF(current_setting('app.capability_id', true), ''), 'uuid')
    THEN NULLIF(current_setting('app.capability_id', true), '')::uuid
    ELSE NULL
  END
$function$;

CREATE FUNCTION app_private.context_claim_id()
RETURNS uuid
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT CASE
    WHEN pg_catalog.pg_input_is_valid(NULLIF(current_setting('app.claim_id', true), ''), 'uuid')
    THEN NULLIF(current_setting('app.claim_id', true), '')::uuid
    ELSE NULL
  END
$function$;

CREATE FUNCTION app_private.context_claim_generation()
RETURNS bigint
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT CASE
    WHEN pg_catalog.pg_input_is_valid(NULLIF(current_setting('app.claim_generation', true), ''), 'bigint')
    THEN NULLIF(current_setting('app.claim_generation', true), '')::bigint
    ELSE NULL
  END
$function$;

CREATE FUNCTION app_private.context_system_operation()
RETURNS text
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT NULLIF(current_setting('app.system_operation', true), '')
$function$;

CREATE FUNCTION app_private.context_claim_token()
RETURNS text
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT NULLIF(current_setting('app.claim_token', true), '')
$function$;

CREATE FUNCTION app_private.context_command()
RETURNS text
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT CASE
    WHEN length(NULLIF(current_setting('app.command_name', true), '')) BETWEEN 1 AND 200
    THEN NULLIF(current_setting('app.command_name', true), '')
    ELSE NULL
  END
$function$;

CREATE FUNCTION app_private.context_is_valid()
RETURNS boolean
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT app_private.context_org() IS NOT NULL
    AND app_private.context_command() IS NOT NULL
    AND CASE app_private.context_mode()
      WHEN 'USER' THEN
        session_user = 'app_user_runtime'
        AND app_private.context_user() IS NOT NULL
        AND app_private.context_capability() IS NULL
        AND app_private.context_system_operation() IS NULL
        AND app_private.context_claim_id() IS NULL
        AND app_private.context_claim_token() IS NULL
        AND app_private.context_claim_generation() IS NULL
      WHEN 'PUBLIC_CAPABILITY' THEN false
      WHEN 'SYSTEM' THEN
        session_user = 'app_system_runtime'
        AND app_private.context_user() IS NULL
        AND app_private.context_capability() IS NULL
        AND app_private.context_system_operation() = 'PLATFORM_ACCESS'
        AND app_private.context_command() = 'SetAdministrativeAccess'
        AND app_private.context_claim_id() IS NULL
        AND app_private.context_claim_token() IS NULL
        AND app_private.context_claim_generation() IS NULL
      ELSE false
    END
$function$;

REVOKE ALL ON FUNCTION app_private.context_mode() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_org() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_capability() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_claim_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_claim_generation() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_system_operation() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_claim_token() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_command() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.context_is_valid() FROM PUBLIC;

GRANT USAGE ON SCHEMA app TO app_authz_reader, app_row_locker;
GRANT USAGE ON SCHEMA app_private TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_mode() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_org() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_user() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_capability() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_claim_id() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_claim_generation() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_system_operation() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_claim_token() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_command() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.context_is_valid() TO app_user_runtime, app_public_runtime, app_system_runtime, app_authz_reader, app_row_locker;

GRANT SELECT (id, organization_id, status, access_state) ON app.organizations TO app_authz_reader;
GRANT SELECT (organization_id, user_id, role, status) ON app.memberships TO app_authz_reader;

CREATE POLICY org_authz_reader_select ON app.organizations
FOR SELECT TO app_authz_reader
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
);

CREATE POLICY mem_authz_reader_select ON app.memberships
FOR SELECT TO app_authz_reader
USING (
  app_private.context_is_valid()
  AND app_private.context_mode() = 'USER'
  AND organization_id = app_private.context_org()
  AND user_id = app_private.context_user()
);

RESET ROLE;

CREATE FUNCTION app_private.active_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT membership.role
  FROM app.memberships AS membership
  JOIN app.organizations AS organization
    ON organization.id = membership.organization_id
  WHERE app_private.context_is_valid()
    AND app_private.context_mode() = 'USER'
    AND membership.organization_id = app_private.context_org()
    AND membership.user_id = app_private.context_user()
    AND membership.status = 'ACTIVE'
    AND organization.status <> 'CLOSED'
    AND organization.access_state <> 'CLOSED'
    AND (
      (organization.status = 'ACTIVE' AND organization.access_state = 'ENABLED')
      OR membership.role = 'OWNER'
    )
  LIMIT 1
$function$;
ALTER FUNCTION app_private.active_role() OWNER TO app_authz_reader;
REVOKE ALL ON FUNCTION app_private.active_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.active_role() TO app_user_runtime, app_system_runtime, app_row_locker;

CREATE FUNCTION app_private.organization_is_operational()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM app.organizations AS organization
    WHERE organization.id = app_private.context_org()
      AND organization.status = 'ACTIVE'
      AND organization.access_state = 'ENABLED'
  )
$function$;
ALTER FUNCTION app_private.organization_is_operational() OWNER TO app_authz_reader;
REVOKE ALL ON FUNCTION app_private.organization_is_operational() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.organization_is_operational() TO app_user_runtime, app_system_runtime, app_row_locker;

SET LOCAL ROLE app_migrator;

DROP POLICY org_select_m1_1_deny ON app.organizations;
DROP POLICY org_insert_m1_1_deny ON app.organizations;
DROP POLICY org_update_m1_1_deny ON app.organizations;
DROP POLICY mem_select_m1_1_deny ON app.memberships;
DROP POLICY mem_insert_m1_1_deny ON app.memberships;
DROP POLICY mem_update_m1_1_deny ON app.memberships;
DROP POLICY audit_select_m1_1_deny ON app.audit_events;
DROP POLICY audit_insert_m1_1_deny ON app.audit_events;
DROP POLICY receipt_select_m1_1_deny ON app.command_receipts;
DROP POLICY receipt_insert_m1_1_deny ON app.command_receipts;
DROP POLICY retention_select_m1_1_deny ON app.retention_policies;
DROP POLICY retention_insert_m1_1_deny ON app.retention_policies;
DROP POLICY retention_update_m1_1_deny ON app.retention_policies;

CREATE POLICY org_select ON app.organizations
FOR SELECT TO app_user_runtime, app_system_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (app_private.context_mode() = 'USER' AND app_private.active_role() IS NOT NULL)
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() IN ('PLATFORM_ACCESS', 'PLATFORM_RETENTION')
    )
  )
);

CREATE POLICY org_update ON app.organizations
FOR UPDATE TO app_user_runtime, app_system_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND app_private.active_role() = 'OWNER'
      AND app_private.organization_is_operational()
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() = 'PLATFORM_ACCESS'
    )
  )
)
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND app_private.active_role() = 'OWNER'
      AND app_private.organization_is_operational()
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() = 'PLATFORM_ACCESS'
    )
  )
);

CREATE POLICY mem_select ON app.memberships
FOR SELECT TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    app_private.active_role() IN ('OWNER', 'MANAGER')
    OR (app_private.active_role() = 'WORKER' AND user_id = app_private.context_user())
  )
);

CREATE POLICY mem_insert ON app.memberships
FOR INSERT TO app_user_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.active_role() = 'OWNER'
  AND app_private.organization_is_operational()
);

CREATE POLICY mem_update ON app.memberships
FOR UPDATE TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.active_role() = 'OWNER'
  AND app_private.organization_is_operational()
)
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.active_role() = 'OWNER'
  AND app_private.organization_is_operational()
);

CREATE POLICY audit_select ON app.audit_events
FOR SELECT TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
);

CREATE POLICY audit_insert ON app.audit_events
FOR INSERT TO app_user_runtime, app_system_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND principal_mode = 'USER'
      AND actor_user_id = app_private.context_user()
      AND app_private.active_role() IS NOT NULL
      AND app_private.organization_is_operational()
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND principal_mode = 'SYSTEM'
      AND system_operation = app_private.context_system_operation()
    )
  )
);

CREATE POLICY receipt_select ON app.command_receipts
FOR SELECT TO app_user_runtime, app_system_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND principal_mode = 'USER'
      AND principal_key = app_private.context_user()::text
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND principal_mode = 'SYSTEM'
      AND principal_key = app_private.context_system_operation()
    )
  )
);

CREATE POLICY receipt_insert ON app.command_receipts
FOR INSERT TO app_user_runtime, app_system_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND command_name = app_private.context_command()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND principal_mode = 'USER'
      AND principal_key = app_private.context_user()::text
      AND app_private.active_role() IS NOT NULL
      AND app_private.organization_is_operational()
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND principal_mode = 'SYSTEM'
      AND principal_key = app_private.context_system_operation()
    )
  )
);

CREATE POLICY retention_select ON app.retention_policies
FOR SELECT TO app_user_runtime, app_system_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (app_private.context_mode() = 'USER' AND app_private.active_role() IN ('OWNER', 'MANAGER'))
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() IN ('PLATFORM_ACCESS', 'PLATFORM_RETENTION')
    )
  )
);

CREATE POLICY retention_insert ON app.retention_policies
FOR INSERT TO app_user_runtime, app_system_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND app_private.active_role() = 'OWNER'
      AND app_private.organization_is_operational()
      AND status = 'DRAFT'
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() = 'PLATFORM_RETENTION'
    )
  )
);

CREATE POLICY retention_update ON app.retention_policies
FOR UPDATE TO app_user_runtime, app_system_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND app_private.active_role() = 'OWNER'
      AND app_private.organization_is_operational()
      AND status = 'DRAFT'
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() = 'PLATFORM_RETENTION'
    )
  )
)
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND app_private.active_role() = 'OWNER'
      AND app_private.organization_is_operational()
      AND status = 'DRAFT'
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() = 'PLATFORM_RETENTION'
    )
  )
);

GRANT SELECT (id, organization_id) ON app.organizations TO app_row_locker;
GRANT UPDATE (id) ON app.organizations TO app_row_locker;

CREATE POLICY org_row_locker_select ON app.organizations
FOR SELECT TO app_row_locker
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND app_private.active_role() = 'OWNER'
      AND app_private.organization_is_operational()
      AND app_private.context_command() IN ('UpdateOrganization', 'CloseOrganization')
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() = 'PLATFORM_ACCESS'
      AND app_private.context_command() = 'SetAdministrativeAccess'
    )
  )
);

CREATE POLICY org_row_locker_update ON app.organizations
FOR UPDATE TO app_row_locker
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND (
    (
      app_private.context_mode() = 'USER'
      AND app_private.active_role() = 'OWNER'
      AND app_private.organization_is_operational()
      AND app_private.context_command() IN ('UpdateOrganization', 'CloseOrganization')
    )
    OR (
      app_private.context_mode() = 'SYSTEM'
      AND app_private.context_system_operation() = 'PLATFORM_ACCESS'
      AND app_private.context_command() = 'SetAdministrativeAccess'
    )
  )
)
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
);

RESET ROLE;

CREATE FUNCTION app_private.lock_organization()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  locked_id uuid;
BEGIN
  IF NOT app_private.context_is_valid() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'invalid authority context';
  END IF;

  SELECT organization.id
  INTO locked_id
  FROM app.organizations AS organization
  WHERE organization.id = app_private.context_org()
  FOR UPDATE OF organization;

  IF locked_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'organization is not lockable';
  END IF;

  RETURN locked_id;
END
$function$;
ALTER FUNCTION app_private.lock_organization() OWNER TO app_row_locker;
REVOKE ALL ON FUNCTION app_private.lock_organization() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.lock_organization() TO app_user_runtime, app_system_runtime;

COMMIT;
