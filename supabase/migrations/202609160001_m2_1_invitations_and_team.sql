BEGIN;

SET LOCAL ROLE app_migrator;

DROP POLICY org_row_locker_select ON app.organizations;
DROP POLICY org_row_locker_update ON app.organizations;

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
      AND app_private.context_command() IN (
        'UpdateOrganization', 'CloseOrganization', 'CreateInvitation',
        'RevokeInvitation', 'ChangeMemberRole', 'SuspendMember',
        'RevokeMember', 'TransferOwnership'
      )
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
      AND app_private.context_command() IN (
        'UpdateOrganization', 'CloseOrganization', 'CreateInvitation',
        'RevokeInvitation', 'ChangeMemberRole', 'SuspendMember',
        'RevokeMember', 'TransferOwnership'
      )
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

CREATE TABLE app.invitations (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  recipient_email text NOT NULL,
  recipient_user_id uuid,
  role text NOT NULL,
  token_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  status text NOT NULL,
  accepted_membership_id uuid,
  accepted_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT invitations_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT invitations_token_hash_uk UNIQUE (token_hash),
  CONSTRAINT invitations_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT invitations_recipient_user_fk FOREIGN KEY (recipient_user_id)
    REFERENCES auth.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT invitations_accepted_membership_fk
    FOREIGN KEY (organization_id, accepted_membership_id)
    REFERENCES app.memberships (organization_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT invitations_provenance_ck CHECK (
    provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')
  ),
  CONSTRAINT invitations_version_ck CHECK (version > 0),
  CONSTRAINT invitations_recipient_email_ck CHECK (
    recipient_email = lower(btrim(recipient_email))
    AND length(recipient_email) BETWEEN 3 AND 512
    AND position('@' IN recipient_email) > 1
  ),
  CONSTRAINT invitations_role_ck CHECK (role IN ('MANAGER', 'WORKER')),
  CONSTRAINT invitations_token_hash_ck CHECK (octet_length(token_hash) = 32),
  CONSTRAINT invitations_status_ck CHECK (
    status IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')
  ),
  CONSTRAINT invitations_state_ck CHECK (
    (
      status IN ('PENDING', 'EXPIRED')
      AND accepted_membership_id IS NULL
      AND accepted_at IS NULL
      AND revoked_at IS NULL
    )
    OR (
      status = 'ACCEPTED'
      AND accepted_membership_id IS NOT NULL
      AND accepted_at IS NOT NULL
      AND revoked_at IS NULL
    )
    OR (
      status = 'REVOKED'
      AND accepted_membership_id IS NULL
      AND accepted_at IS NULL
      AND revoked_at IS NOT NULL
    )
  ),
  CONSTRAINT invitations_created_at_finite_ck CHECK (isfinite(created_at)),
  CONSTRAINT invitations_updated_at_finite_ck CHECK (isfinite(updated_at)),
  CONSTRAINT invitations_expires_at_finite_ck CHECK (isfinite(expires_at)),
  CONSTRAINT invitations_accepted_at_finite_ck CHECK (
    accepted_at IS NULL OR isfinite(accepted_at)
  ),
  CONSTRAINT invitations_revoked_at_finite_ck CHECK (
    revoked_at IS NULL OR isfinite(revoked_at)
  )
);

CREATE UNIQUE INDEX invitations_pending_recipient_uk
  ON app.invitations (organization_id, lower(recipient_email))
  WHERE status = 'PENDING';
CREATE INDEX invitations_organization_fk_idx
  ON app.invitations (organization_id);
CREATE INDEX invitations_accepted_membership_fk_idx
  ON app.invitations (organization_id, accepted_membership_id)
  WHERE accepted_membership_id IS NOT NULL;
CREATE INDEX invitations_status_idx
  ON app.invitations (organization_id, status, created_at, id);

CREATE FUNCTION app_private.guard_invitations_update()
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
     OR NEW.recipient_email IS DISTINCT FROM OLD.recipient_email
     OR NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable invitation field';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale invitation version';
  END IF;
  IF OLD.status <> 'PENDING' OR NEW.status NOT IN ('ACCEPTED', 'REVOKED', 'EXPIRED') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid invitation transition';
  END IF;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION app_private.guard_invitations_update() FROM PUBLIC;

CREATE TRIGGER invitations_guard_update
BEFORE UPDATE ON app.invitations
FOR EACH ROW EXECUTE FUNCTION app_private.guard_invitations_update();
CREATE TRIGGER invitations_reject_delete
BEFORE DELETE ON app.invitations
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

CREATE OR REPLACE FUNCTION app_private.guard_memberships_update()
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
  IF OLD.status = 'REVOKED'
     AND NOT (
       app_private.context_command() = 'AcceptInvitation'
       AND NEW.status = 'ACTIVE'
       AND NEW.role = OLD.role
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'revoked membership reactivation requires invitation acceptance';
  END IF;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

ALTER TABLE app.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.invitations FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON app.invitations TO app_user_runtime;
GRANT UPDATE (status, accepted_membership_id, accepted_at, revoked_at, version)
  ON app.invitations TO app_user_runtime;

CREATE POLICY invitation_select ON app.invitations
FOR SELECT TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() = 'OWNER'
  AND app_private.organization_is_operational()
);

CREATE POLICY invitation_insert ON app.invitations
FOR INSERT TO app_user_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'CreateInvitation'
  AND app_private.active_role() = 'OWNER'
  AND app_private.organization_is_operational()
  AND role IN ('MANAGER', 'WORKER')
  AND status = 'PENDING'
);

CREATE POLICY invitation_update_owner ON app.invitations
FOR UPDATE TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'RevokeInvitation'
  AND app_private.active_role() = 'OWNER'
  AND app_private.organization_is_operational()
  AND status = 'PENDING'
)
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'RevokeInvitation'
  AND app_private.active_role() = 'OWNER'
  AND app_private.organization_is_operational()
  AND status = 'REVOKED'
);

GRANT USAGE ON SCHEMA app TO app_bootstrap;
GRANT SELECT, UPDATE (status, accepted_membership_id, accepted_at, version)
  ON app.invitations TO app_bootstrap;
GRANT SELECT, INSERT, UPDATE (role, status, activated_at, suspended_at, version)
  ON app.memberships TO app_bootstrap;
GRANT SELECT (id, organization_id, status, access_state, member_limit)
  ON app.organizations TO app_bootstrap;
GRANT UPDATE (id) ON app.organizations TO app_bootstrap;
GRANT SELECT (id, organization_id, data_class, status, policy_version)
  ON app.retention_policies TO app_bootstrap;

CREATE POLICY invitation_bootstrap_select ON app.invitations
FOR SELECT TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() IN (
    'AcceptInvitation',
    'InspectInvitationAfterTokenVerification'
  )
  AND app_private.context_user() IS NOT NULL
);

CREATE POLICY invitation_bootstrap_accept ON app.invitations
FOR UPDATE TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND app_private.context_user() IS NOT NULL
)
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND app_private.context_user() IS NOT NULL
  AND status = 'ACCEPTED'
);

CREATE POLICY org_bootstrap_accept_select ON app.organizations
FOR SELECT TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() IN (
    'AcceptInvitation',
    'InspectInvitationAfterTokenVerification'
  )
);

CREATE POLICY org_bootstrap_accept_lock ON app.organizations
FOR UPDATE TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
)
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
);

CREATE POLICY mem_bootstrap_accept_select ON app.memberships
FOR SELECT TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
);

CREATE POLICY mem_bootstrap_accept_insert ON app.memberships
FOR INSERT TO app_bootstrap
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND user_id = app_private.context_user()
  AND role IN ('MANAGER', 'WORKER')
  AND status = 'ACTIVE'
);

CREATE POLICY mem_bootstrap_accept_update ON app.memberships
FOR UPDATE TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND user_id = app_private.context_user()
)
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND user_id = app_private.context_user()
  AND status = 'ACTIVE'
);

CREATE POLICY retention_bootstrap_accept_select ON app.retention_policies
FOR SELECT TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND data_class = 'AUDIT'
);

CREATE POLICY audit_bootstrap_accept_insert ON app.audit_events
FOR INSERT TO app_bootstrap
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND principal_mode = 'USER'
  AND actor_user_id = app_private.context_user()
);

CREATE POLICY receipt_bootstrap_accept_select ON app.command_receipts
FOR SELECT TO app_bootstrap
USING (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND principal_mode = 'USER'
  AND principal_key = app_private.context_user()::text
);

CREATE POLICY receipt_bootstrap_accept_insert ON app.command_receipts
FOR INSERT TO app_bootstrap
WITH CHECK (
  session_user = 'app_user_runtime'
  AND app_private.context_mode() = 'USER'
  AND app_private.context_command() = 'AcceptInvitation'
  AND principal_mode = 'USER'
  AND principal_key = app_private.context_user()::text
  AND command_name = 'AcceptInvitation'
);

RESET ROLE;

CREATE FUNCTION app_private.inspect_invitation_after_token_verification(
  p_token_hash bytea,
  p_verified_user uuid,
  p_verified_email text
)
RETURNS TABLE(
  invitation_id uuid,
  organization_id uuid,
  organization_name text,
  recipient_email text,
  invited_role text,
  invitation_status text,
  expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT
    invitation.id,
    invitation.organization_id,
    organization.name,
    invitation.recipient_email,
    invitation.role,
    CASE
      WHEN invitation.status = 'PENDING'
       AND transaction_timestamp() >= invitation.expires_at
      THEN 'EXPIRED'
      ELSE invitation.status
    END,
    invitation.expires_at
  FROM app.invitations AS invitation
  JOIN app.organizations AS organization
    ON organization.id = invitation.organization_id
  WHERE session_user = 'app_user_runtime'
    AND app_private.context_mode() = 'USER'
    AND app_private.context_command() = 'InspectInvitationAfterTokenVerification'
    AND app_private.context_user() = p_verified_user
    AND octet_length(p_token_hash) = 32
    AND p_verified_email = lower(btrim(p_verified_email))
    AND invitation.token_hash = p_token_hash
    AND invitation.recipient_email = p_verified_email
    AND (
      invitation.recipient_user_id IS NULL
      OR invitation.recipient_user_id = p_verified_user
    )
  LIMIT 1
$function$;
ALTER FUNCTION app_private.inspect_invitation_after_token_verification(bytea, uuid, text)
  OWNER TO app_bootstrap;
REVOKE ALL ON FUNCTION app_private.inspect_invitation_after_token_verification(bytea, uuid, text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.inspect_invitation_after_token_verification(bytea, uuid, text)
  TO app_user_runtime;

CREATE FUNCTION app_private.accept_invitation(
  p_token_hash bytea,
  p_verified_user uuid,
  p_verified_email text,
  p_display_name text,
  p_membership_id uuid,
  p_invitation_audit_id uuid,
  p_membership_audit_id uuid,
  p_receipt_id uuid,
  p_correlation_id uuid,
  p_client_operation_id uuid,
  p_request_hash bytea
)
RETURNS TABLE(
  organization_id uuid,
  invitation_id uuid,
  membership_id uuid,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  invitation app.invitations%ROWTYPE;
  membership app.memberships%ROWTYPE;
  existing_receipt app.command_receipts%ROWTYPE;
  organization_status text;
  organization_access_state text;
  organization_member_limit integer;
  audit_policy_id uuid;
  membership_changed boolean := false;
  membership_before jsonb;
BEGIN
  IF session_user <> 'app_user_runtime'
     OR app_private.context_mode() <> 'USER'
     OR app_private.context_command() <> 'AcceptInvitation'
     OR app_private.context_user() IS DISTINCT FROM p_verified_user
     OR octet_length(p_token_hash) <> 32
     OR octet_length(p_request_hash) <> 32
     OR p_verified_email IS DISTINCT FROM lower(btrim(p_verified_email))
     OR length(p_verified_email) NOT BETWEEN 3 AND 512
     OR length(btrim(p_display_name)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid invitation acceptance input';
  END IF;

  SELECT candidate.*
  INTO invitation
  FROM app.invitations AS candidate
  WHERE candidate.token_hash = p_token_hash
  FOR UPDATE OF candidate;

  IF NOT FOUND
     OR invitation.recipient_email <> p_verified_email
     OR (
       invitation.recipient_user_id IS NOT NULL
       AND invitation.recipient_user_id <> p_verified_user
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'INVITATION_NOT_AVAILABLE';
  END IF;

  IF invitation.status = 'ACCEPTED' THEN
    SELECT existing.*
    INTO membership
    FROM app.memberships AS existing
    WHERE existing.organization_id = invitation.organization_id
      AND existing.id = invitation.accepted_membership_id
      AND existing.user_id = p_verified_user;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'accepted invitation membership is invalid';
    END IF;
    RETURN QUERY SELECT invitation.organization_id, invitation.id, membership.id, true;
    RETURN;
  END IF;

  IF invitation.status = 'REVOKED' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'INVITATION_REVOKED';
  END IF;
  IF invitation.status = 'EXPIRED' OR transaction_timestamp() >= invitation.expires_at THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'INVITATION_EXPIRED';
  END IF;

  SELECT receipt.*
  INTO existing_receipt
  FROM app.command_receipts AS receipt
  WHERE receipt.organization_id = invitation.organization_id
    AND receipt.principal_mode = 'USER'
    AND receipt.principal_key = p_verified_user::text
    AND receipt.command_name = 'AcceptInvitation'
    AND receipt.client_operation_id = p_client_operation_id
  LIMIT 1;

  IF FOUND THEN
    IF existing_receipt.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'IDEMPOTENCY_HASH_MISMATCH';
    END IF;
    RETURN QUERY SELECT invitation.organization_id, invitation.id, existing_receipt.result_ids[1], true;
    RETURN;
  END IF;

  SELECT root.status, root.access_state, root.member_limit
  INTO organization_status, organization_access_state, organization_member_limit
  FROM app.organizations AS root
  WHERE root.id = invitation.organization_id
  FOR UPDATE OF root;

  IF NOT FOUND
     OR organization_status <> 'ACTIVE'
     OR organization_access_state <> 'ENABLED' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ORGANIZATION_NOT_OPERATIONAL';
  END IF;

  SELECT existing.*
  INTO membership
  FROM app.memberships AS existing
  WHERE existing.organization_id = invitation.organization_id
    AND existing.user_id = p_verified_user
  FOR UPDATE OF existing;

  IF FOUND THEN
    IF membership.status <> 'ACTIVE' THEN
      IF (
        SELECT count(*)
        FROM app.memberships AS active_membership
        WHERE active_membership.organization_id = invitation.organization_id
          AND active_membership.status = 'ACTIVE'
      ) >= organization_member_limit THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'MEMBER_LIMIT_REACHED';
      END IF;
      membership_before := pg_catalog.jsonb_build_object(
        'role', membership.role,
        'status', membership.status,
        'version', membership.version
      );
      UPDATE app.memberships
      SET status = 'ACTIVE', activated_at = transaction_timestamp(),
          suspended_at = NULL, version = version + 1
      WHERE id = membership.id
      RETURNING * INTO membership;
      membership_changed := true;
    END IF;
  ELSE
    IF (
      SELECT count(*)
      FROM app.memberships AS active_membership
      WHERE active_membership.organization_id = invitation.organization_id
        AND active_membership.status = 'ACTIVE'
    ) >= organization_member_limit THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'MEMBER_LIMIT_REACHED';
    END IF;
    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id,
      client_operation_id, user_id, role, status, display_name, activated_at
    ) VALUES (
      p_membership_id, invitation.organization_id, 'USER_ENTRY',
      p_correlation_id, p_client_operation_id, p_verified_user,
      invitation.role, 'ACTIVE', btrim(p_display_name), transaction_timestamp()
    )
    RETURNING * INTO membership;
    membership_changed := true;
  END IF;

  UPDATE app.invitations
  SET status = 'ACCEPTED', accepted_membership_id = membership.id,
      accepted_at = transaction_timestamp(), version = version + 1
  WHERE id = invitation.id;

  SELECT policy.id
  INTO audit_policy_id
  FROM app.retention_policies AS policy
  WHERE policy.organization_id = invitation.organization_id
    AND policy.data_class = 'AUDIT'
  ORDER BY policy.policy_version DESC
  LIMIT 1;

  IF audit_policy_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'AUDIT_RETENTION_POLICY_NOT_FOUND';
  END IF;

  INSERT INTO app.audit_events (
    id, organization_id, provenance_source, correlation_id,
    client_operation_id, principal_mode, actor_user_id, command_name,
    target_kind, target_id, occurred_at, source, before_summary,
    after_summary, retention_policy_id
  ) VALUES (
    p_invitation_audit_id, invitation.organization_id, 'USER_ENTRY',
    p_correlation_id, p_client_operation_id, 'USER', p_verified_user,
    'AcceptInvitation', 'invitation', invitation.id,
    transaction_timestamp(), 'invitation.accept',
    pg_catalog.jsonb_build_object('status', invitation.status, 'version', invitation.version),
    pg_catalog.jsonb_build_object(
      'status', 'ACCEPTED',
      'membershipId', membership.id,
      'version', invitation.version + 1
    ),
    audit_policy_id
  );

  IF membership_changed THEN
    INSERT INTO app.audit_events (
      id, organization_id, provenance_source, correlation_id,
      client_operation_id, principal_mode, actor_user_id, command_name,
      target_kind, target_id, occurred_at, source, before_summary,
      after_summary, retention_policy_id
    ) VALUES (
      p_membership_audit_id, invitation.organization_id, 'USER_ENTRY',
      p_correlation_id, p_client_operation_id, 'USER', p_verified_user,
      'AcceptInvitation', 'membership', membership.id,
      transaction_timestamp(), 'membership.activate', membership_before,
      pg_catalog.jsonb_build_object(
        'role', membership.role,
        'status', membership.status,
        'version', membership.version
      ),
      audit_policy_id
    );
  END IF;

  INSERT INTO app.command_receipts (
    id, organization_id, provenance_source, correlation_id,
    client_operation_id, principal_mode, principal_key, command_name,
    request_hash, result_kind, result_ids, completed_at
  ) VALUES (
    p_receipt_id, invitation.organization_id, 'USER_ENTRY', p_correlation_id,
    p_client_operation_id, 'USER', p_verified_user::text,
    'AcceptInvitation', p_request_hash, 'membership', ARRAY[membership.id],
    transaction_timestamp()
  );

  RETURN QUERY SELECT invitation.organization_id, invitation.id, membership.id, false;
END
$function$;
ALTER FUNCTION app_private.accept_invitation(bytea, uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, bytea)
  OWNER TO app_bootstrap;
REVOKE ALL ON FUNCTION app_private.accept_invitation(bytea, uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, bytea)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.accept_invitation(bytea, uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, bytea)
  TO app_user_runtime;

COMMIT;
