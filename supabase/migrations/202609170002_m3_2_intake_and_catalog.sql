BEGIN;

SET LOCAL ROLE app_migrator;

-- Update row locker policies to authorize M3.2 intake and catalog commands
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
      app_private.context_mode() = 'USER'
      AND app_private.active_role() IN ('OWNER', 'MANAGER')
      AND app_private.organization_is_operational()
      AND app_private.context_command() IN (
        'CreateCustomer', 'UpdateCustomer', 'ArchiveCustomer',
        'AddContact', 'UpdateContact', 'ArchiveContact',
        'AddServiceLocation', 'UpdateServiceLocation', 'ArchiveServiceLocation',
        'CreateServiceRequest', 'QualifyRequest', 'CloseRequest',
        'CreateCatalogItem', 'UpdateCatalogItem', 'ArchiveCatalogItem'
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
      app_private.context_mode() = 'USER'
      AND app_private.active_role() IN ('OWNER', 'MANAGER')
      AND app_private.organization_is_operational()
      AND app_private.context_command() IN (
        'CreateCustomer', 'UpdateCustomer', 'ArchiveCustomer',
        'AddContact', 'UpdateContact', 'ArchiveContact',
        'AddServiceLocation', 'UpdateServiceLocation', 'ArchiveServiceLocation',
        'CreateServiceRequest', 'QualifyRequest', 'CloseRequest',
        'CreateCatalogItem', 'UpdateCatalogItem', 'ArchiveCatalogItem'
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

-- ============================================================================
-- T07: app.service_requests (M3 prefix without future M5+ conversion FKs)
-- ============================================================================

CREATE TABLE app.service_requests (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  customer_id uuid,
  description text NOT NULL,
  source text NOT NULL,
  status text NOT NULL,
  qualified_at timestamptz,
  closed_at timestamptz,
  CONSTRAINT service_requests_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT service_requests_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT service_requests_customer_fk FOREIGN KEY (organization_id, customer_id)
    REFERENCES app.customers (organization_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT service_requests_provenance_ck CHECK (
    provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')
  ),
  CONSTRAINT service_requests_version_ck CHECK (version > 0),
  CONSTRAINT service_requests_description_ck CHECK (
    description = btrim(description) AND length(description) BETWEEN 1 AND 4000
  ),
  CONSTRAINT service_requests_source_ck CHECK (
    source IN ('PHONE', 'IN_PERSON', 'EMAIL', 'WHATSAPP_LINK', 'REFERRAL', 'MANUAL', 'RECURRENCE', 'IMPORT')
  ),
  CONSTRAINT service_requests_status_ck CHECK (
    status IN ('OPEN', 'QUALIFIED', 'CLOSED')
  ),
  CONSTRAINT service_requests_open_ck CHECK (
    status <> 'OPEN' OR (qualified_at IS NULL AND closed_at IS NULL)
  ),
  CONSTRAINT service_requests_qualified_ck CHECK (
    status <> 'QUALIFIED' OR (qualified_at IS NOT NULL AND closed_at IS NULL)
  ),
  CONSTRAINT service_requests_closed_ck CHECK (
    status <> 'CLOSED' OR (closed_at IS NOT NULL)
  ),
  CONSTRAINT service_requests_closed_order_ck CHECK (
    qualified_at IS NULL OR closed_at IS NULL OR closed_at >= qualified_at
  )
);

CREATE INDEX service_requests_organization_fk_idx ON app.service_requests (organization_id);
CREATE INDEX service_requests_customer_fk_idx ON app.service_requests (organization_id, customer_id);
CREATE INDEX service_requests_status_idx ON app.service_requests (organization_id, status, created_at DESC, id);

CREATE FUNCTION app_private.guard_service_requests_update()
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
     OR NEW.client_operation_id IS DISTINCT FROM OLD.client_operation_id THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable service request field';
  END IF;

  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale service request version';
  END IF;

  IF OLD.status = 'CLOSED' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'cannot modify closed service request';
  END IF;

  IF OLD.status = 'QUALIFIED' AND NEW.status NOT IN ('QUALIFIED', 'CLOSED') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid service request transition';
  END IF;

  IF OLD.status = 'OPEN' AND NEW.status NOT IN ('OPEN', 'QUALIFIED', 'CLOSED') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid service request transition';
  END IF;

  IF NEW.status = 'QUALIFIED' AND OLD.status = 'OPEN' THEN
    NEW.qualified_at := coalesce(NEW.qualified_at, transaction_timestamp());
  END IF;

  IF NEW.status = 'CLOSED' THEN
    NEW.closed_at := coalesce(NEW.closed_at, transaction_timestamp());
  END IF;

  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION app_private.guard_service_requests_update() FROM PUBLIC;

CREATE TRIGGER service_requests_guard_update
BEFORE UPDATE ON app.service_requests
FOR EACH ROW EXECUTE FUNCTION app_private.guard_service_requests_update();

CREATE TRIGGER service_requests_reject_delete
BEFORE DELETE ON app.service_requests
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

ALTER TABLE app.service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.service_requests FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON app.service_requests TO app_user_runtime;
GRANT UPDATE (customer_id, description, status, qualified_at, closed_at, version)
  ON app.service_requests TO app_user_runtime;

CREATE POLICY service_requests_select ON app.service_requests
FOR SELECT TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
);

CREATE POLICY service_requests_insert ON app.service_requests
FOR INSERT TO app_user_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
  AND status = 'OPEN'
);

CREATE POLICY service_requests_update ON app.service_requests
FOR UPDATE TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
)
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
);

-- ============================================================================
-- T08: app.catalog_items
-- ============================================================================

CREATE TABLE app.catalog_items (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  code text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  unit text NOT NULL,
  quantity_scale smallint NOT NULL,
  default_unit_price_minor bigint,
  currency char(3) NOT NULL,
  status text NOT NULL,
  template_version integer NOT NULL DEFAULT 1,
  template_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT catalog_items_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT catalog_items_organization_code_uk UNIQUE (organization_id, code),
  CONSTRAINT catalog_items_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT catalog_items_provenance_ck CHECK (
    provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')
  ),
  CONSTRAINT catalog_items_version_ck CHECK (version > 0),
  CONSTRAINT catalog_items_code_ck CHECK (
    code = btrim(code) AND length(code) BETWEEN 1 AND 64
  ),
  CONSTRAINT catalog_items_name_ck CHECK (
    name = btrim(name) AND length(name) BETWEEN 1 AND 256
  ),
  CONSTRAINT catalog_items_kind_ck CHECK (
    kind IN ('SERVICE', 'MATERIAL')
  ),
  CONSTRAINT catalog_items_unit_ck CHECK (
    unit = btrim(unit) AND length(unit) BETWEEN 1 AND 32
  ),
  CONSTRAINT catalog_items_quantity_scale_ck CHECK (
    quantity_scale BETWEEN 0 AND 6
  ),
  CONSTRAINT catalog_items_default_price_ck CHECK (
    default_unit_price_minor IS NULL OR (
      default_unit_price_minor >= 0 AND default_unit_price_minor <= 9000000000000000
    )
  ),
  CONSTRAINT catalog_items_currency_ck CHECK (
    currency = 'BRL'
  ),
  CONSTRAINT catalog_items_status_ck CHECK (
    status IN ('ACTIVE', 'ARCHIVED')
  ),
  CONSTRAINT catalog_items_template_version_ck CHECK (
    template_version >= 1
  ),
  CONSTRAINT catalog_items_template_config_ck CHECK (
    jsonb_typeof(template_config) = 'object'
  )
);

CREATE INDEX catalog_items_organization_fk_idx ON app.catalog_items (organization_id);
CREATE INDEX catalog_items_search_idx ON app.catalog_items (organization_id, status, lower(name), id);
CREATE INDEX catalog_items_kind_idx ON app.catalog_items (organization_id, kind, status, id);

CREATE FUNCTION app_private.guard_catalog_items_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.code IS DISTINCT FROM OLD.code
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.provenance_source IS DISTINCT FROM OLD.provenance_source
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.client_operation_id IS DISTINCT FROM OLD.client_operation_id
     OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable catalog item field';
  END IF;

  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale catalog item version';
  END IF;

  IF NEW.template_version < OLD.template_version THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'template version cannot decrease';
  END IF;

  IF OLD.status = 'ARCHIVED' AND NEW.status <> 'ARCHIVED' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid catalog item transition';
  END IF;

  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION app_private.guard_catalog_items_update() FROM PUBLIC;

CREATE TRIGGER catalog_items_guard_update
BEFORE UPDATE ON app.catalog_items
FOR EACH ROW EXECUTE FUNCTION app_private.guard_catalog_items_update();

CREATE TRIGGER catalog_items_reject_delete
BEFORE DELETE ON app.catalog_items
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

ALTER TABLE app.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.catalog_items FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON app.catalog_items TO app_user_runtime;
GRANT UPDATE (name, kind, unit, quantity_scale, default_unit_price_minor, status, template_version, template_config, version)
  ON app.catalog_items TO app_user_runtime;

CREATE POLICY catalog_items_select ON app.catalog_items
FOR SELECT TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
);

CREATE POLICY catalog_items_insert ON app.catalog_items
FOR INSERT TO app_user_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
  AND status = 'ACTIVE'
);

CREATE POLICY catalog_items_update ON app.catalog_items
FOR UPDATE TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
)
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
);

COMMIT;
