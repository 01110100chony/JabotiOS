BEGIN;

SET LOCAL ROLE app_migrator;

GRANT USAGE ON SCHEMA app TO app_bootstrap;
GRANT USAGE ON SCHEMA app_private TO app_bootstrap;
GRANT EXECUTE ON FUNCTION app_private.context_mode() TO app_bootstrap;
GRANT EXECUTE ON FUNCTION app_private.context_org() TO app_bootstrap;
GRANT EXECUTE ON FUNCTION app_private.context_user() TO app_bootstrap;
GRANT EXECUTE ON FUNCTION app_private.context_command() TO app_bootstrap;

GRANT INSERT ON app.organizations TO app_bootstrap;
GRANT SELECT, INSERT ON app.memberships TO app_bootstrap;
GRANT INSERT ON app.retention_policies TO app_bootstrap;
GRANT INSERT ON app.audit_events TO app_bootstrap;
GRANT SELECT, INSERT ON app.command_receipts TO app_bootstrap;
GRANT SELECT (id, organization_id, name, status) ON app.organizations TO app_bootstrap;

CREATE POLICY org_bootstrap_insert ON app.organizations
FOR INSERT TO app_bootstrap
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'CreateOrganization'
  AND app_private.context_user() IS NOT NULL
  AND id = organization_id
  AND id = app_private.context_org()
);

CREATE POLICY mem_bootstrap_insert ON app.memberships
FOR INSERT TO app_bootstrap
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'CreateOrganization'
  AND organization_id = app_private.context_org()
  AND user_id = app_private.context_user()
  AND role = 'OWNER'
  AND status = 'ACTIVE'
);

CREATE POLICY retention_bootstrap_insert ON app.retention_policies
FOR INSERT TO app_bootstrap
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'CreateOrganization'
  AND organization_id = app_private.context_org()
  AND status = 'DRAFT'
);

CREATE POLICY audit_bootstrap_insert ON app.audit_events
FOR INSERT TO app_bootstrap
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'CreateOrganization'
  AND organization_id = app_private.context_org()
  AND principal_mode = 'USER'
  AND actor_user_id = app_private.context_user()
);

CREATE POLICY receipt_bootstrap_select ON app.command_receipts
FOR SELECT TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'CreateOrganization'
  AND principal_mode = 'USER'
  AND principal_key = app_private.context_user()::text
  AND command_name = 'CreateOrganization'
);

CREATE POLICY receipt_bootstrap_insert ON app.command_receipts
FOR INSERT TO app_bootstrap
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'CreateOrganization'
  AND organization_id = app_private.context_org()
  AND principal_mode = 'USER'
  AND principal_key = app_private.context_user()::text
  AND command_name = 'CreateOrganization'
);

CREATE POLICY mem_bootstrap_list ON app.memberships
FOR SELECT TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'MyOrganizations'
  AND user_id = app_private.context_user()
  AND status = 'ACTIVE'
);

CREATE POLICY org_bootstrap_list ON app.organizations
FOR SELECT TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'MyOrganizations'
  AND EXISTS (
    SELECT 1
    FROM app.memberships AS membership
    WHERE membership.organization_id = organizations.id
      AND membership.user_id = app_private.context_user()
      AND membership.status = 'ACTIVE'
  )
);

RESET ROLE;

CREATE FUNCTION app_private.create_organization(
  p_verified_user uuid,
  p_organization_id uuid,
  p_membership_id uuid,
  p_retention_policy_ids uuid[],
  p_audit_id uuid,
  p_receipt_id uuid,
  p_name text,
  p_slug text,
  p_timezone text,
  p_field_enabled boolean,
  p_textile_enabled boolean,
  p_owner_display_name text,
  p_correlation_id uuid,
  p_client_operation_id uuid,
  p_request_hash bytea
)
RETURNS TABLE(organization_id uuid, membership_id uuid, replayed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  existing_receipt app.command_receipts%ROWTYPE;
  audit_policy_id uuid;
  retention_classes CONSTANT text[] := ARRAY[
    'FINANCIAL', 'AUDIT', 'OPERATIONAL_FILE', 'ISSUED_DOCUMENT',
    'RAW_PROVIDER', 'TEMPORARY', 'EXPORT', 'BACKUP'
  ];
BEGIN
  IF session_user <> 'app_user_runtime'
     OR app_private.context_mode() <> 'USER'
     OR app_private.context_command() <> 'CreateOrganization'
     OR app_private.context_user() IS DISTINCT FROM p_verified_user
     OR app_private.context_org() IS DISTINCT FROM p_organization_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'invalid organization bootstrap context';
  END IF;
  IF octet_length(p_request_hash) <> 32 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid request hash';
  END IF;
  IF cardinality(p_retention_policy_ids) <> 8
     OR (SELECT count(DISTINCT policy_id) FROM unnest(p_retention_policy_ids) AS policy(policy_id)) <> 8 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'eight distinct retention policy IDs are required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_timezone) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid IANA timezone';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_verified_user::text || ':' || p_client_operation_id::text, 742091)
  );

  SELECT receipt.*
  INTO existing_receipt
  FROM app.command_receipts AS receipt
  WHERE receipt.principal_mode = 'USER'
    AND receipt.principal_key = p_verified_user::text
    AND receipt.command_name = 'CreateOrganization'
    AND receipt.client_operation_id = p_client_operation_id
  LIMIT 1;

  IF FOUND THEN
    IF existing_receipt.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'IDEMPOTENCY_HASH_MISMATCH';
    END IF;
    RETURN QUERY SELECT existing_receipt.result_ids[1], existing_receipt.result_ids[2], true;
    RETURN;
  END IF;

  INSERT INTO app.organizations (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    name, slug, timezone, currency, status, field_enabled, textile_enabled,
    plan_label, access_state, member_limit, object_quota_bytes
  ) VALUES (
    p_organization_id, p_organization_id, 'USER_ENTRY', p_correlation_id, p_client_operation_id,
    p_name, p_slug, p_timezone, 'BRL', 'ACTIVE', p_field_enabled, p_textile_enabled,
    'MANUAL', 'ENABLED', 5, 1073741824
  );

  INSERT INTO app.memberships (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    user_id, role, status, display_name, activated_at
  ) VALUES (
    p_membership_id, p_organization_id, 'USER_ENTRY', p_correlation_id, p_client_operation_id,
    p_verified_user, 'OWNER', 'ACTIVE', p_owner_display_name, transaction_timestamp()
  );

  INSERT INTO app.retention_policies (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    data_class, policy_version, status
  )
  SELECT
    policy_id, p_organization_id, 'SYSTEM', p_correlation_id, p_client_operation_id,
    retention_classes[position], 1, 'DRAFT'
  FROM unnest(p_retention_policy_ids) WITH ORDINALITY AS policy(policy_id, position);

  audit_policy_id := p_retention_policy_ids[2];

  INSERT INTO app.audit_events (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    principal_mode, actor_user_id, command_name, target_kind, target_id,
    occurred_at, source, after_summary, retention_policy_id
  ) VALUES (
    p_audit_id, p_organization_id, 'USER_ENTRY', p_correlation_id, p_client_operation_id,
    'USER', p_verified_user, 'CreateOrganization', 'organization', p_organization_id,
    transaction_timestamp(), 'organization.bootstrap',
    pg_catalog.jsonb_build_object('name', p_name, 'slug', p_slug, 'status', 'ACTIVE'),
    audit_policy_id
  );

  INSERT INTO app.command_receipts (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    principal_mode, principal_key, command_name, request_hash, result_kind,
    result_ids, completed_at
  ) VALUES (
    p_receipt_id, p_organization_id, 'USER_ENTRY', p_correlation_id, p_client_operation_id,
    'USER', p_verified_user::text, 'CreateOrganization', p_request_hash, 'organization',
    ARRAY[p_organization_id, p_membership_id], transaction_timestamp()
  );

  RETURN QUERY SELECT p_organization_id, p_membership_id, false;
END
$function$;
ALTER FUNCTION app_private.create_organization(uuid, uuid, uuid, uuid[], uuid, uuid, text, text, text, boolean, boolean, text, uuid, uuid, bytea) OWNER TO app_bootstrap;
REVOKE ALL ON FUNCTION app_private.create_organization(uuid, uuid, uuid, uuid[], uuid, uuid, text, text, text, boolean, boolean, text, uuid, uuid, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.create_organization(uuid, uuid, uuid, uuid[], uuid, uuid, text, text, text, boolean, boolean, text, uuid, uuid, bytea) TO app_user_runtime;

CREATE FUNCTION app_private.list_my_organizations(p_verified_user uuid)
RETURNS TABLE(organization_id uuid, organization_name text, membership_role text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT organization.id, organization.name, membership.role
  FROM app.memberships AS membership
  JOIN app.organizations AS organization
    ON organization.id = membership.organization_id
  WHERE session_user = 'app_user_runtime'
    AND app_private.context_mode() = 'USER'
    AND app_private.context_command() = 'MyOrganizations'
    AND app_private.context_user() = p_verified_user
    AND membership.user_id = p_verified_user
    AND membership.status = 'ACTIVE'
    AND organization.status <> 'CLOSED'
  ORDER BY organization.name, organization.id
$function$;
ALTER FUNCTION app_private.list_my_organizations(uuid) OWNER TO app_bootstrap;
REVOKE ALL ON FUNCTION app_private.list_my_organizations(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.list_my_organizations(uuid) TO app_user_runtime;

SET LOCAL ROLE app_migrator;

CREATE FUNCTION app_private.lookup_command_result(p_client_operation_id uuid)
RETURNS TABLE(request_hash bytea, result_kind text, result_ids uuid[])
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $function$
  SELECT receipt.request_hash, receipt.result_kind, receipt.result_ids
  FROM app.command_receipts AS receipt
  WHERE receipt.organization_id = app_private.context_org()
    AND receipt.command_name = app_private.context_command()
    AND receipt.client_operation_id = p_client_operation_id
    AND (
      (
        app_private.context_mode() = 'USER'
        AND receipt.principal_mode = 'USER'
        AND receipt.principal_key = app_private.context_user()::text
      )
      OR (
        app_private.context_mode() = 'SYSTEM'
        AND receipt.principal_mode = 'SYSTEM'
        AND receipt.principal_key = app_private.context_system_operation()
      )
    )
  LIMIT 1
$function$;

CREATE FUNCTION app_private.append_audit(
  p_id uuid,
  p_target_kind text,
  p_target_id uuid,
  p_source text,
  p_before_summary jsonb,
  p_after_summary jsonb,
  p_reason text,
  p_retention_policy_id uuid,
  p_correlation_id uuid,
  p_client_operation_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  INSERT INTO app.audit_events (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    principal_mode, actor_user_id, system_operation, command_name, target_kind,
    target_id, occurred_at, source, before_summary, after_summary, reason,
    retention_policy_id
  ) VALUES (
    p_id, app_private.context_org(),
    CASE app_private.context_mode() WHEN 'USER' THEN 'USER_ENTRY' ELSE 'SYSTEM' END,
    p_correlation_id, p_client_operation_id, app_private.context_mode(),
    app_private.context_user(), app_private.context_system_operation(),
    app_private.context_command(), p_target_kind, p_target_id,
    transaction_timestamp(), p_source, p_before_summary, p_after_summary, p_reason,
    p_retention_policy_id
  );
  RETURN p_id;
END
$function$;

CREATE FUNCTION app_private.record_command_result(
  p_id uuid,
  p_client_operation_id uuid,
  p_request_hash bytea,
  p_result_kind text,
  p_result_ids uuid[],
  p_correlation_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  mode text := app_private.context_mode();
BEGIN
  INSERT INTO app.command_receipts (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    principal_mode, principal_key, command_name, request_hash, result_kind,
    result_ids, completed_at
  ) VALUES (
    p_id, app_private.context_org(),
    CASE mode WHEN 'USER' THEN 'USER_ENTRY' ELSE 'SYSTEM' END,
    p_correlation_id, p_client_operation_id, mode,
    CASE mode
      WHEN 'USER' THEN app_private.context_user()::text
      WHEN 'SYSTEM' THEN app_private.context_system_operation()
    END,
    app_private.context_command(), p_request_hash, p_result_kind, p_result_ids,
    transaction_timestamp()
  );
  RETURN p_id;
END
$function$;

REVOKE ALL ON FUNCTION app_private.lookup_command_result(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.append_audit(uuid, text, uuid, text, jsonb, jsonb, text, uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.record_command_result(uuid, uuid, bytea, text, uuid[], uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.lookup_command_result(uuid) TO app_user_runtime, app_system_runtime;
GRANT EXECUTE ON FUNCTION app_private.append_audit(uuid, text, uuid, text, jsonb, jsonb, text, uuid, uuid, uuid) TO app_user_runtime, app_system_runtime;
GRANT EXECUTE ON FUNCTION app_private.record_command_result(uuid, uuid, bytea, text, uuid[], uuid) TO app_user_runtime, app_system_runtime;

COMMIT;
