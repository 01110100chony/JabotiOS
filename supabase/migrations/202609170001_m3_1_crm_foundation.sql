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
      app_private.context_mode() = 'USER'
      AND app_private.active_role() IN ('OWNER', 'MANAGER')
      AND app_private.organization_is_operational()
      AND app_private.context_command() IN (
        'CreateCustomer', 'UpdateCustomer', 'ArchiveCustomer',
        'AddContact', 'UpdateContact', 'ArchiveContact',
        'AddServiceLocation', 'UpdateServiceLocation', 'ArchiveServiceLocation'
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
        'AddServiceLocation', 'UpdateServiceLocation', 'ArchiveServiceLocation'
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
-- T04: app.customers
-- ============================================================================

CREATE TABLE app.customers (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  display_name text NOT NULL,
  kind text NOT NULL,
  email text,
  phone text,
  document_number text,
  status text NOT NULL,
  anonymized_at timestamptz,
  CONSTRAINT customers_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT customers_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customers_provenance_ck CHECK (
    provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')
  ),
  CONSTRAINT customers_version_ck CHECK (version > 0),
  CONSTRAINT customers_display_name_ck CHECK (
    display_name = btrim(display_name) AND length(display_name) BETWEEN 1 AND 256
  ),
  CONSTRAINT customers_kind_ck CHECK (kind IN ('PERSON', 'BUSINESS')),
  CONSTRAINT customers_status_ck CHECK (status IN ('ACTIVE', 'ARCHIVED', 'ANONYMIZED')),
  CONSTRAINT customers_email_ck CHECK (
    email IS NULL OR (
      length(email) BETWEEN 3 AND 512
      AND position('@' IN email) > 1
      AND email = lower(btrim(email))
    )
  ),
  CONSTRAINT customers_phone_ck CHECK (
    phone IS NULL OR (phone = btrim(phone) AND length(phone) BETWEEN 1 AND 64)
  ),
  CONSTRAINT customers_document_number_ck CHECK (
    document_number IS NULL OR (
      document_number = btrim(document_number) AND length(document_number) BETWEEN 1 AND 64
    )
  ),
  CONSTRAINT customers_anonymized_ck CHECK (
    (status = 'ANONYMIZED' AND anonymized_at IS NOT NULL)
    OR (status <> 'ANONYMIZED' AND anonymized_at IS NULL)
  )
);

CREATE INDEX customers_organization_fk_idx ON app.customers (organization_id);
CREATE INDEX customers_prefix_search_idx ON app.customers (organization_id, lower(display_name), id);
CREATE INDEX customers_status_idx ON app.customers (organization_id, status, created_at, id);

CREATE FUNCTION app_private.guard_customers_update()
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
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable customer field';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale customer version';
  END IF;
  IF OLD.status = 'ARCHIVED' AND NEW.status NOT IN ('ARCHIVED', 'ANONYMIZED') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid customer transition';
  END IF;
  IF OLD.status = 'ANONYMIZED' AND NEW.status <> 'ANONYMIZED' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid customer transition';
  END IF;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION app_private.guard_customers_update() FROM PUBLIC;

CREATE TRIGGER customers_guard_update
BEFORE UPDATE ON app.customers
FOR EACH ROW EXECUTE FUNCTION app_private.guard_customers_update();

CREATE TRIGGER customers_reject_delete
BEFORE DELETE ON app.customers
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

ALTER TABLE app.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.customers FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON app.customers TO app_user_runtime;
GRANT UPDATE (display_name, kind, email, phone, document_number, status, anonymized_at, version)
  ON app.customers TO app_user_runtime;

CREATE POLICY customer_select ON app.customers
FOR SELECT TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
);

CREATE POLICY customer_insert ON app.customers
FOR INSERT TO app_user_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
  AND status = 'ACTIVE'
);

CREATE POLICY customer_update ON app.customers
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
-- T05: app.contacts
-- ============================================================================

CREATE TABLE app.contacts (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  customer_id uuid NOT NULL,
  name text NOT NULL,
  email text,
  phone text,
  operational_visible boolean NOT NULL DEFAULT false,
  status text NOT NULL,
  CONSTRAINT contacts_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT contacts_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT contacts_customer_fk FOREIGN KEY (organization_id, customer_id)
    REFERENCES app.customers (organization_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT contacts_provenance_ck CHECK (
    provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')
  ),
  CONSTRAINT contacts_version_ck CHECK (version > 0),
  CONSTRAINT contacts_name_ck CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 256),
  CONSTRAINT contacts_status_ck CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  CONSTRAINT contacts_email_or_phone_ck CHECK (email IS NOT NULL OR phone IS NOT NULL),
  CONSTRAINT contacts_email_ck CHECK (
    email IS NULL OR (
      length(email) BETWEEN 3 AND 512
      AND position('@' IN email) > 1
      AND email = lower(btrim(email))
    )
  ),
  CONSTRAINT contacts_phone_ck CHECK (
    phone IS NULL OR (phone = btrim(phone) AND length(phone) BETWEEN 1 AND 64)
  )
);

CREATE INDEX contacts_organization_fk_idx ON app.contacts (organization_id);
CREATE INDEX contacts_customer_fk_idx ON app.contacts (organization_id, customer_id);
CREATE INDEX contacts_status_idx ON app.contacts (organization_id, customer_id, status, id);

CREATE FUNCTION app_private.guard_contacts_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.provenance_source IS DISTINCT FROM OLD.provenance_source
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.client_operation_id IS DISTINCT FROM OLD.client_operation_id THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable contact field';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale contact version';
  END IF;
  IF OLD.status = 'ARCHIVED' AND NEW.status <> 'ARCHIVED' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid contact transition';
  END IF;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION app_private.guard_contacts_update() FROM PUBLIC;

CREATE TRIGGER contacts_guard_update
BEFORE UPDATE ON app.contacts
FOR EACH ROW EXECUTE FUNCTION app_private.guard_contacts_update();

CREATE TRIGGER contacts_reject_delete
BEFORE DELETE ON app.contacts
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

ALTER TABLE app.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.contacts FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON app.contacts TO app_user_runtime;
GRANT UPDATE (name, email, phone, operational_visible, status, version)
  ON app.contacts TO app_user_runtime;

CREATE POLICY contact_select ON app.contacts
FOR SELECT TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
);

CREATE POLICY contact_insert ON app.contacts
FOR INSERT TO app_user_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
  AND status = 'ACTIVE'
);

CREATE POLICY contact_update ON app.contacts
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
-- T06: app.service_locations
-- ============================================================================

CREATE TABLE app.service_locations (
  id uuid NOT NULL PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL,
  correlation_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  customer_id uuid NOT NULL,
  label text NOT NULL,
  address_line text NOT NULL,
  city text NOT NULL,
  region text NOT NULL,
  postal_code text,
  instructions text,
  status text NOT NULL,
  CONSTRAINT service_locations_tenant_identity_uk UNIQUE (organization_id, id),
  CONSTRAINT service_locations_organization_fk FOREIGN KEY (organization_id)
    REFERENCES app.organizations (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT service_locations_customer_fk FOREIGN KEY (organization_id, customer_id)
    REFERENCES app.customers (organization_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT service_locations_provenance_ck CHECK (
    provenance_source IN ('USER_ENTRY', 'IMPORT', 'PUBLIC_LINK', 'SYSTEM', 'PROVIDER')
  ),
  CONSTRAINT service_locations_version_ck CHECK (version > 0),
  CONSTRAINT service_locations_label_ck CHECK (
    label = btrim(label) AND length(label) BETWEEN 1 AND 128
  ),
  CONSTRAINT service_locations_address_line_ck CHECK (
    address_line = btrim(address_line) AND length(address_line) BETWEEN 1 AND 512
  ),
  CONSTRAINT service_locations_city_ck CHECK (
    city = btrim(city) AND length(city) BETWEEN 1 AND 128
  ),
  CONSTRAINT service_locations_region_ck CHECK (
    region = btrim(region) AND length(region) BETWEEN 1 AND 64
  ),
  CONSTRAINT service_locations_postal_code_ck CHECK (
    postal_code IS NULL OR (postal_code = btrim(postal_code) AND length(postal_code) BETWEEN 1 AND 32)
  ),
  CONSTRAINT service_locations_status_ck CHECK (status IN ('ACTIVE', 'ARCHIVED'))
);

CREATE INDEX service_locations_organization_fk_idx ON app.service_locations (organization_id);
CREATE INDEX service_locations_customer_fk_idx ON app.service_locations (organization_id, customer_id);
CREATE INDEX service_locations_status_idx ON app.service_locations (organization_id, customer_id, status, id);

CREATE FUNCTION app_private.guard_service_locations_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.provenance_source IS DISTINCT FROM OLD.provenance_source
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.client_operation_id IS DISTINCT FROM OLD.client_operation_id THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'immutable service location field';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'stale service location version';
  END IF;
  IF OLD.status = 'ARCHIVED' AND NEW.status <> 'ARCHIVED' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'invalid service location transition';
  END IF;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION app_private.guard_service_locations_update() FROM PUBLIC;

CREATE TRIGGER service_locations_guard_update
BEFORE UPDATE ON app.service_locations
FOR EACH ROW EXECUTE FUNCTION app_private.guard_service_locations_update();

CREATE TRIGGER service_locations_reject_delete
BEFORE DELETE ON app.service_locations
FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();

ALTER TABLE app.service_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.service_locations FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON app.service_locations TO app_user_runtime;
GRANT UPDATE (label, address_line, city, region, postal_code, instructions, status, version)
  ON app.service_locations TO app_user_runtime;

CREATE POLICY service_location_select ON app.service_locations
FOR SELECT TO app_user_runtime
USING (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
);

CREATE POLICY service_location_insert ON app.service_locations
FOR INSERT TO app_user_runtime
WITH CHECK (
  app_private.context_is_valid()
  AND organization_id = app_private.context_org()
  AND app_private.context_mode() = 'USER'
  AND app_private.active_role() IN ('OWNER', 'MANAGER')
  AND app_private.organization_is_operational()
  AND status = 'ACTIVE'
);

CREATE POLICY service_location_update ON app.service_locations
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
