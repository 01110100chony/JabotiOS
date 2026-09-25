import "server-only";

import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";

export { DomainCommandError };

type CommandIdentity = Readonly<{
  clientOperationId: string;
  correlationId: string;
}>;

type TenantCommand = CommandIdentity &
  Readonly<{
    organizationId: string;
    verifiedUserId: string;
  }>;

export type CustomerKind = "PERSON" | "BUSINESS";
export type CustomerStatus = "ACTIVE" | "ARCHIVED" | "ANONYMIZED";
export type EntityStatus = "ACTIVE" | "ARCHIVED";

export type CustomerRow = Readonly<{
  id: string;
  organization_id: string;
  version: string;
  display_name: string;
  kind: CustomerKind;
  email: string | null;
  phone: string | null;
  document_number: string | null;
  status: CustomerStatus;
  anonymized_at: Date | null;
  created_at: Date;
  updated_at: Date;
}>;

export type ContactRow = Readonly<{
  id: string;
  organization_id: string;
  customer_id: string;
  version: string;
  name: string;
  email: string | null;
  phone: string | null;
  operational_visible: boolean;
  status: EntityStatus;
  created_at: Date;
  updated_at: Date;
}>;

export type ServiceLocationRow = Readonly<{
  id: string;
  organization_id: string;
  customer_id: string;
  version: string;
  label: string;
  address_line: string;
  city: string;
  region: string;
  postal_code: string | null;
  instructions: string | null;
  status: EntityStatus;
  created_at: Date;
  updated_at: Date;
}>;

type ReceiptRow = Readonly<{
  request_hash: Buffer;
  result_kind: string;
  result_ids: string[];
}>;

export type EntityCommandResult = Readonly<{
  organizationId: string;
  entityId: string;
  replayed: boolean;
}>;

export type CreateCustomerInput = TenantCommand &
  Readonly<{
    displayName: string;
    kind: CustomerKind;
    email?: string | null;
    phone?: string | null;
    documentNumber?: string | null;
  }>;

export type UpdateCustomerInput = TenantCommand &
  Readonly<{
    customerId: string;
    expectedVersion: string;
    displayName: string;
    kind: CustomerKind;
    email?: string | null;
    phone?: string | null;
    documentNumber?: string | null;
  }>;

export type ArchiveCustomerInput = TenantCommand &
  Readonly<{
    customerId: string;
    expectedVersion: string;
    reason: string;
  }>;

export type AddContactInput = TenantCommand &
  Readonly<{
    customerId: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    operationalVisible?: boolean;
  }>;

export type UpdateContactInput = TenantCommand &
  Readonly<{
    contactId: string;
    expectedVersion: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    operationalVisible?: boolean;
  }>;

export type ArchiveContactInput = TenantCommand &
  Readonly<{
    contactId: string;
    expectedVersion: string;
    reason: string;
  }>;

export type AddServiceLocationInput = TenantCommand &
  Readonly<{
    customerId: string;
    label: string;
    addressLine: string;
    city: string;
    region: string;
    postalCode?: string | null;
    instructions?: string | null;
  }>;

export type UpdateServiceLocationInput = TenantCommand &
  Readonly<{
    serviceLocationId: string;
    expectedVersion: string;
    label: string;
    addressLine: string;
    city: string;
    region: string;
    postalCode?: string | null;
    instructions?: string | null;
  }>;

export type ArchiveServiceLocationInput = TenantCommand &
  Readonly<{
    serviceLocationId: string;
    expectedVersion: string;
    reason: string;
  }>;

function normalizeEmail(email: string | null | undefined): string | null {
  if (email === undefined || email === null) return null;
  const trimmed = email.trim().toLowerCase();
  if (!trimmed) return null;
  if (
    trimmed.length < 3 ||
    trimmed.length > 512 ||
    trimmed.indexOf("@") <= 0 ||
    trimmed.indexOf("@") !== trimmed.lastIndexOf("@")
  ) {
    throw new DomainCommandError("INVALID_EMAIL");
  }
  return trimmed;
}

function normalizePhone(phone: string | null | undefined): string | null {
  if (phone === undefined || phone === null) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;
  if (trimmed.length > 64) {
    throw new DomainCommandError("INVALID_PHONE");
  }
  return trimmed;
}

function normalizeDocumentNumber(
  document: string | null | undefined,
): string | null {
  if (document === undefined || document === null) return null;
  const trimmed = document.trim();
  if (!trimmed) return null;
  if (trimmed.length > 64) {
    throw new DomainCommandError("INVALID_DOCUMENT_NUMBER");
  }
  return trimmed;
}

function normalizeDisplayName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 200) {
    throw new DomainCommandError("INVALID_CUSTOMER_NAME");
  }
  return trimmed;
}

function normalizeContactName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 200) {
    throw new DomainCommandError("INVALID_CONTACT_NAME");
  }
  return trimmed;
}

function normalizeLocationLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed || trimmed.length > 128) {
    throw new DomainCommandError("INVALID_LOCATION_LABEL");
  }
  return trimmed;
}

function normalizeAddressLine(address: string): string {
  const trimmed = address.trim();
  if (!trimmed || trimmed.length > 512) {
    throw new DomainCommandError("INVALID_LOCATION_ADDRESS");
  }
  return trimmed;
}

function normalizeCity(city: string): string {
  const trimmed = city.trim();
  if (!trimmed || trimmed.length > 128) {
    throw new DomainCommandError("INVALID_LOCATION_CITY");
  }
  return trimmed;
}

function normalizeRegion(region: string): string {
  const trimmed = region.trim();
  if (!trimmed || trimmed.length > 64) {
    throw new DomainCommandError("INVALID_LOCATION_REGION");
  }
  return trimmed;
}

function normalizePostalCode(
  postalCode: string | null | undefined,
): string | null {
  if (postalCode === undefined || postalCode === null) return null;
  const trimmed = postalCode.trim();
  if (!trimmed) return null;
  if (trimmed.length > 32) {
    throw new DomainCommandError("INVALID_POSTAL_CODE");
  }
  return trimmed;
}

function normalizeInstructions(
  instructions: string | null | undefined,
): string | null {
  if (instructions === undefined || instructions === null) return null;
  const trimmed = instructions.trim();
  return trimmed || null;
}

function validateCustomerKind(kind: string): CustomerKind {
  if (kind !== "PERSON" && kind !== "BUSINESS") {
    throw new DomainCommandError("INVALID_CUSTOMER_KIND");
  }
  return kind;
}

function assertVersion(
  actual: string,
  expected: string,
  errorCode: string,
): void {
  if (actual !== expected) {
    throw new DomainCommandError(errorCode);
  }
}

async function replayedResult(
  client: PoolClient,
  organizationId: string,
  clientOperationId: string,
  requestHash: Buffer,
): Promise<EntityCommandResult | undefined> {
  const receipt = await client.query<ReceiptRow>(
    "SELECT request_hash, result_kind, result_ids FROM app_private.lookup_command_result($1)",
    [clientOperationId],
  );
  const row = receipt.rows[0];
  if (!row) return undefined;
  if (!row.request_hash.equals(requestHash)) {
    throw new DomainCommandError("COMMAND_ARGUMENT_MISMATCH");
  }
  const entityId = row.result_ids[0];
  if (!entityId) {
    throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
  }
  return { organizationId, entityId, replayed: true };
}

async function auditPolicyId(client: PoolClient): Promise<string> {
  const result = await client.query<{ id: string }>(
    `SELECT id
     FROM app.retention_policies
     WHERE data_class = 'AUDIT'
     ORDER BY policy_version DESC
     LIMIT 1`,
  );
  const id = result.rows[0]?.id;
  if (!id) throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
  return id;
}

async function appendAudit(
  client: PoolClient,
  input: CommandIdentity,
  targetKind: "customer" | "contact" | "service_location",
  targetId: string,
  source: string,
  beforeSummary: Record<string, unknown> | null,
  afterSummary: Record<string, unknown>,
  reason: string | null,
): Promise<void> {
  await client.query(
    `SELECT app_private.append_audit(
      $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10
    )`,
    [
      randomUUID(),
      targetKind,
      targetId,
      source,
      beforeSummary === null ? null : JSON.stringify(beforeSummary),
      JSON.stringify(afterSummary),
      reason,
      await auditPolicyId(client),
      input.correlationId,
      input.clientOperationId,
    ],
  );
}

async function recordResult(
  client: PoolClient,
  input: CommandIdentity,
  requestHash: Buffer,
  resultKind: "customer" | "contact" | "service_location",
  resultIds: readonly string[],
): Promise<void> {
  await client.query(
    `SELECT app_private.record_command_result(
      $1, $2, $3, $4, $5::uuid[], $6
    )`,
    [
      randomUUID(),
      input.clientOperationId,
      requestHash,
      resultKind,
      [...resultIds],
      input.correlationId,
    ],
  );
}

async function lockOrganization(client: PoolClient): Promise<void> {
  await client.query("SELECT app_private.lock_organization()");
}

async function lockedCustomer(
  client: PoolClient,
  customerId: string,
): Promise<CustomerRow> {
  const result = await client.query<CustomerRow>(
    `SELECT id, organization_id, version, display_name, kind, email, phone,
            document_number, status, anonymized_at, created_at, updated_at
     FROM app.customers
     WHERE id = $1
     FOR UPDATE`,
    [customerId],
  );
  const customer = result.rows[0];
  if (!customer) throw new DomainCommandError("CUSTOMER_NOT_FOUND");
  return customer;
}

async function lockedContact(
  client: PoolClient,
  contactId: string,
): Promise<ContactRow> {
  const result = await client.query<ContactRow>(
    `SELECT id, organization_id, customer_id, version, name, email, phone,
            operational_visible, status, created_at, updated_at
     FROM app.contacts
     WHERE id = $1
     FOR UPDATE`,
    [contactId],
  );
  const contact = result.rows[0];
  if (!contact) throw new DomainCommandError("CONTACT_NOT_FOUND");
  return contact;
}

async function lockedServiceLocation(
  client: PoolClient,
  serviceLocationId: string,
): Promise<ServiceLocationRow> {
  const result = await client.query<ServiceLocationRow>(
    `SELECT id, organization_id, customer_id, version, label, address_line,
            city, region, postal_code, instructions, status, created_at, updated_at
     FROM app.service_locations
     WHERE id = $1
     FOR UPDATE`,
    [serviceLocationId],
  );
  const location = result.rows[0];
  if (!location) throw new DomainCommandError("LOCATION_NOT_FOUND");
  return location;
}

// ============================================================================
// Customer Commands
// ============================================================================

export async function createCustomer(
  pool: Pool,
  input: CreateCustomerInput,
): Promise<EntityCommandResult> {
  const displayName = normalizeDisplayName(input.displayName);
  const kind = validateCustomerKind(input.kind);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const documentNumber = normalizeDocumentNumber(input.documentNumber);

  const requestHash = hashCommandRequest({
    displayName,
    kind,
    email,
    phone,
    documentNumber,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "CreateCustomer",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;

      const customerId = randomUUID();
      const insertResult = await client.query<CustomerRow>(
        `INSERT INTO app.customers (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          display_name, kind, email, phone, document_number, status
        ) VALUES (
          $1, $2, 'USER_ENTRY', $3, $4, $5, $6, $7, $8, $9, 'ACTIVE'
        )
        RETURNING id, organization_id, version, display_name, kind, email, phone,
                  document_number, status, anonymized_at, created_at, updated_at`,
        [
          customerId,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          displayName,
          kind,
          email,
          phone,
          documentNumber,
        ],
      );
      const created = insertResult.rows[0];
      if (!created) throw new DomainCommandError("CUSTOMER_CREATION_FAILED");

      await appendAudit(
        client,
        input,
        "customer",
        customerId,
        "customer.create",
        null,
        {
          id: created.id,
          displayName: created.display_name,
          kind: created.kind,
          status: created.status,
          email: created.email,
          phone: created.phone,
          documentNumber: created.document_number,
        },
        null,
      );

      await recordResult(client, input, requestHash, "customer", [customerId]);

      return {
        organizationId: input.organizationId,
        entityId: customerId,
        replayed: false,
      };
    },
  );
}

export async function updateCustomer(
  pool: Pool,
  input: UpdateCustomerInput,
): Promise<EntityCommandResult> {
  const displayName = normalizeDisplayName(input.displayName);
  const kind = validateCustomerKind(input.kind);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const documentNumber = normalizeDocumentNumber(input.documentNumber);

  const requestHash = hashCommandRequest({
    customerId: input.customerId,
    expectedVersion: input.expectedVersion,
    displayName,
    kind,
    email,
    phone,
    documentNumber,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "UpdateCustomer",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;
      const before = await lockedCustomer(client, input.customerId);

      if (before.status !== "ACTIVE") {
        throw new DomainCommandError("CUSTOMER_NOT_ACTIVE");
      }
      assertVersion(
        before.version,
        input.expectedVersion,
        "STALE_CUSTOMER_VERSION",
      );

      const updateResult = await client.query<CustomerRow>(
        `UPDATE app.customers
         SET display_name = $1, kind = $2, email = $3, phone = $4,
             document_number = $5, version = version + 1
         WHERE id = $6
         RETURNING id, organization_id, version, display_name, kind, email, phone,
                   document_number, status, anonymized_at, created_at, updated_at`,
        [displayName, kind, email, phone, documentNumber, input.customerId],
      );
      const after = updateResult.rows[0];
      if (!after) throw new DomainCommandError("CUSTOMER_NOT_FOUND");

      await appendAudit(
        client,
        input,
        "customer",
        input.customerId,
        "customer.update",
        {
          displayName: before.display_name,
          kind: before.kind,
          email: before.email,
          phone: before.phone,
          documentNumber: before.document_number,
          version: before.version,
        },
        {
          displayName: after.display_name,
          kind: after.kind,
          email: after.email,
          phone: after.phone,
          documentNumber: after.document_number,
          version: after.version,
        },
        null,
      );

      await recordResult(client, input, requestHash, "customer", [
        input.customerId,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: input.customerId,
        replayed: false,
      };
    },
  );
}

export async function archiveCustomer(
  pool: Pool,
  input: ArchiveCustomerInput,
): Promise<EntityCommandResult> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new DomainCommandError("REASON_REQUIRED");
  }

  const requestHash = hashCommandRequest({
    customerId: input.customerId,
    expectedVersion: input.expectedVersion,
    reason,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "ArchiveCustomer",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;
      const before = await lockedCustomer(client, input.customerId);

      if (before.status === "ARCHIVED") {
        throw new DomainCommandError("CUSTOMER_ALREADY_ARCHIVED");
      }
      if (before.status !== "ACTIVE") {
        throw new DomainCommandError("CUSTOMER_NOT_ACTIVE");
      }
      assertVersion(
        before.version,
        input.expectedVersion,
        "STALE_CUSTOMER_VERSION",
      );

      const updateResult = await client.query<CustomerRow>(
        `UPDATE app.customers
         SET status = 'ARCHIVED', version = version + 1
         WHERE id = $1
         RETURNING id, organization_id, version, display_name, kind, email, phone,
                   document_number, status, anonymized_at, created_at, updated_at`,
        [input.customerId],
      );
      const after = updateResult.rows[0];
      if (!after) throw new DomainCommandError("CUSTOMER_NOT_FOUND");

      await appendAudit(
        client,
        input,
        "customer",
        input.customerId,
        "customer.archive",
        {
          status: before.status,
          version: before.version,
        },
        {
          status: after.status,
          version: after.version,
        },
        reason,
      );

      await recordResult(client, input, requestHash, "customer", [
        input.customerId,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: input.customerId,
        replayed: false,
      };
    },
  );
}

// ============================================================================
// Contact Commands
// ============================================================================

export async function addContact(
  pool: Pool,
  input: AddContactInput,
): Promise<EntityCommandResult> {
  const name = normalizeContactName(input.name);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const operationalVisible = Boolean(input.operationalVisible);

  if (email === null && phone === null) {
    throw new DomainCommandError("CONTACT_EMAIL_OR_PHONE_REQUIRED");
  }

  const requestHash = hashCommandRequest({
    customerId: input.customerId,
    name,
    email,
    phone,
    operationalVisible,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "AddContact",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;
      const customer = await lockedCustomer(client, input.customerId);
      if (customer.status !== "ACTIVE") {
        throw new DomainCommandError("CUSTOMER_NOT_ACTIVE");
      }

      const contactId = randomUUID();
      const insertResult = await client.query<ContactRow>(
        `INSERT INTO app.contacts (
          id, organization_id, customer_id, provenance_source, correlation_id,
          client_operation_id, name, email, phone, operational_visible, status
        ) VALUES (
          $1, $2, $3, 'USER_ENTRY', $4, $5, $6, $7, $8, $9, 'ACTIVE'
        )
        RETURNING id, organization_id, customer_id, version, name, email, phone,
                  operational_visible, status, created_at, updated_at`,
        [
          contactId,
          input.organizationId,
          input.customerId,
          input.correlationId,
          input.clientOperationId,
          name,
          email,
          phone,
          operationalVisible,
        ],
      );
      const created = insertResult.rows[0];
      if (!created) throw new DomainCommandError("CONTACT_CREATION_FAILED");

      await appendAudit(
        client,
        input,
        "contact",
        contactId,
        "contact.add",
        null,
        {
          id: created.id,
          customerId: created.customer_id,
          name: created.name,
          email: created.email,
          phone: created.phone,
          operationalVisible: created.operational_visible,
          status: created.status,
        },
        null,
      );

      await recordResult(client, input, requestHash, "contact", [
        contactId,
        input.customerId,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: contactId,
        replayed: false,
      };
    },
  );
}

export async function updateContact(
  pool: Pool,
  input: UpdateContactInput,
): Promise<EntityCommandResult> {
  const name = normalizeContactName(input.name);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const operationalVisible = Boolean(input.operationalVisible);

  if (email === null && phone === null) {
    throw new DomainCommandError("CONTACT_EMAIL_OR_PHONE_REQUIRED");
  }

  const requestHash = hashCommandRequest({
    contactId: input.contactId,
    expectedVersion: input.expectedVersion,
    name,
    email,
    phone,
    operationalVisible,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "UpdateContact",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;
      const before = await lockedContact(client, input.contactId);

      if (before.status !== "ACTIVE") {
        throw new DomainCommandError("CONTACT_NOT_ACTIVE");
      }
      assertVersion(
        before.version,
        input.expectedVersion,
        "STALE_CONTACT_VERSION",
      );

      const customer = await lockedCustomer(client, before.customer_id);
      if (customer.status !== "ACTIVE") {
        throw new DomainCommandError("CUSTOMER_NOT_ACTIVE");
      }

      const updateResult = await client.query<ContactRow>(
        `UPDATE app.contacts
         SET name = $1, email = $2, phone = $3, operational_visible = $4,
             version = version + 1
         WHERE id = $5
         RETURNING id, organization_id, customer_id, version, name, email, phone,
                   operational_visible, status, created_at, updated_at`,
        [name, email, phone, operationalVisible, input.contactId],
      );
      const after = updateResult.rows[0];
      if (!after) throw new DomainCommandError("CONTACT_NOT_FOUND");

      await appendAudit(
        client,
        input,
        "contact",
        input.contactId,
        "contact.update",
        {
          name: before.name,
          email: before.email,
          phone: before.phone,
          operationalVisible: before.operational_visible,
          version: before.version,
        },
        {
          name: after.name,
          email: after.email,
          phone: after.phone,
          operationalVisible: after.operational_visible,
          version: after.version,
        },
        null,
      );

      await recordResult(client, input, requestHash, "contact", [
        input.contactId,
        before.customer_id,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: input.contactId,
        replayed: false,
      };
    },
  );
}

export async function archiveContact(
  pool: Pool,
  input: ArchiveContactInput,
): Promise<EntityCommandResult> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new DomainCommandError("REASON_REQUIRED");
  }

  const requestHash = hashCommandRequest({
    contactId: input.contactId,
    expectedVersion: input.expectedVersion,
    reason,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "ArchiveContact",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;
      const before = await lockedContact(client, input.contactId);

      if (before.status === "ARCHIVED") {
        throw new DomainCommandError("CONTACT_ALREADY_ARCHIVED");
      }
      if (before.status !== "ACTIVE") {
        throw new DomainCommandError("CONTACT_NOT_ACTIVE");
      }
      assertVersion(
        before.version,
        input.expectedVersion,
        "STALE_CONTACT_VERSION",
      );

      const updateResult = await client.query<ContactRow>(
        `UPDATE app.contacts
         SET status = 'ARCHIVED', version = version + 1
         WHERE id = $1
         RETURNING id, organization_id, customer_id, version, name, email, phone,
                   operational_visible, status, created_at, updated_at`,
        [input.contactId],
      );
      const after = updateResult.rows[0];
      if (!after) throw new DomainCommandError("CONTACT_NOT_FOUND");

      await appendAudit(
        client,
        input,
        "contact",
        input.contactId,
        "contact.archive",
        {
          status: before.status,
          version: before.version,
        },
        {
          status: after.status,
          version: after.version,
        },
        reason,
      );

      await recordResult(client, input, requestHash, "contact", [
        input.contactId,
        before.customer_id,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: input.contactId,
        replayed: false,
      };
    },
  );
}

// ============================================================================
// Service Location Commands
// ============================================================================

export async function addServiceLocation(
  pool: Pool,
  input: AddServiceLocationInput,
): Promise<EntityCommandResult> {
  const label = normalizeLocationLabel(input.label);
  const addressLine = normalizeAddressLine(input.addressLine);
  const city = normalizeCity(input.city);
  const region = normalizeRegion(input.region);
  const postalCode = normalizePostalCode(input.postalCode);
  const instructions = normalizeInstructions(input.instructions);

  const requestHash = hashCommandRequest({
    customerId: input.customerId,
    label,
    addressLine,
    city,
    region,
    postalCode,
    instructions,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "AddServiceLocation",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;
      const customer = await lockedCustomer(client, input.customerId);
      if (customer.status !== "ACTIVE") {
        throw new DomainCommandError("CUSTOMER_NOT_ACTIVE");
      }

      const locationId = randomUUID();
      const insertResult = await client.query<ServiceLocationRow>(
        `INSERT INTO app.service_locations (
          id, organization_id, customer_id, provenance_source, correlation_id,
          client_operation_id, label, address_line, city, region, postal_code,
          instructions, status
        ) VALUES (
          $1, $2, $3, 'USER_ENTRY', $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE'
        )
        RETURNING id, organization_id, customer_id, version, label, address_line,
                  city, region, postal_code, instructions, status, created_at, updated_at`,
        [
          locationId,
          input.organizationId,
          input.customerId,
          input.correlationId,
          input.clientOperationId,
          label,
          addressLine,
          city,
          region,
          postalCode,
          instructions,
        ],
      );
      const created = insertResult.rows[0];
      if (!created) throw new DomainCommandError("LOCATION_CREATION_FAILED");

      await appendAudit(
        client,
        input,
        "service_location",
        locationId,
        "service_location.add",
        null,
        {
          id: created.id,
          customerId: created.customer_id,
          label: created.label,
          addressLine: created.address_line,
          city: created.city,
          region: created.region,
          postalCode: created.postal_code,
          status: created.status,
        },
        null,
      );

      await recordResult(client, input, requestHash, "service_location", [
        locationId,
        input.customerId,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: locationId,
        replayed: false,
      };
    },
  );
}

export async function updateServiceLocation(
  pool: Pool,
  input: UpdateServiceLocationInput,
): Promise<EntityCommandResult> {
  const label = normalizeLocationLabel(input.label);
  const addressLine = normalizeAddressLine(input.addressLine);
  const city = normalizeCity(input.city);
  const region = normalizeRegion(input.region);
  const postalCode = normalizePostalCode(input.postalCode);
  const instructions = normalizeInstructions(input.instructions);

  const requestHash = hashCommandRequest({
    serviceLocationId: input.serviceLocationId,
    expectedVersion: input.expectedVersion,
    label,
    addressLine,
    city,
    region,
    postalCode,
    instructions,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "UpdateServiceLocation",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;
      const before = await lockedServiceLocation(
        client,
        input.serviceLocationId,
      );

      if (before.status !== "ACTIVE") {
        throw new DomainCommandError("LOCATION_NOT_ACTIVE");
      }
      assertVersion(
        before.version,
        input.expectedVersion,
        "STALE_LOCATION_VERSION",
      );

      const customer = await lockedCustomer(client, before.customer_id);
      if (customer.status !== "ACTIVE") {
        throw new DomainCommandError("CUSTOMER_NOT_ACTIVE");
      }

      const updateResult = await client.query<ServiceLocationRow>(
        `UPDATE app.service_locations
         SET label = $1, address_line = $2, city = $3, region = $4,
             postal_code = $5, instructions = $6, version = version + 1
         WHERE id = $7
         RETURNING id, organization_id, customer_id, version, label, address_line,
                   city, region, postal_code, instructions, status, created_at, updated_at`,
        [
          label,
          addressLine,
          city,
          region,
          postalCode,
          instructions,
          input.serviceLocationId,
        ],
      );
      const after = updateResult.rows[0];
      if (!after) throw new DomainCommandError("LOCATION_NOT_FOUND");

      await appendAudit(
        client,
        input,
        "service_location",
        input.serviceLocationId,
        "service_location.update",
        {
          label: before.label,
          addressLine: before.address_line,
          city: before.city,
          region: before.region,
          postalCode: before.postal_code,
          version: before.version,
        },
        {
          label: after.label,
          addressLine: after.address_line,
          city: after.city,
          region: after.region,
          postalCode: after.postal_code,
          version: after.version,
        },
        null,
      );

      await recordResult(client, input, requestHash, "service_location", [
        input.serviceLocationId,
        before.customer_id,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: input.serviceLocationId,
        replayed: false,
      };
    },
  );
}

export async function archiveServiceLocation(
  pool: Pool,
  input: ArchiveServiceLocationInput,
): Promise<EntityCommandResult> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new DomainCommandError("REASON_REQUIRED");
  }

  const requestHash = hashCommandRequest({
    serviceLocationId: input.serviceLocationId,
    expectedVersion: input.expectedVersion,
    reason,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "ArchiveServiceLocation",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;

      await lockOrganization(client);
      const lockedReplay = await replayedResult(
        client,
        input.organizationId,
        input.clientOperationId,
        requestHash,
      );
      if (lockedReplay) return lockedReplay;
      const before = await lockedServiceLocation(
        client,
        input.serviceLocationId,
      );

      if (before.status === "ARCHIVED") {
        throw new DomainCommandError("LOCATION_ALREADY_ARCHIVED");
      }
      if (before.status !== "ACTIVE") {
        throw new DomainCommandError("LOCATION_NOT_ACTIVE");
      }
      assertVersion(
        before.version,
        input.expectedVersion,
        "STALE_LOCATION_VERSION",
      );

      const updateResult = await client.query<ServiceLocationRow>(
        `UPDATE app.service_locations
         SET status = 'ARCHIVED', version = version + 1
         WHERE id = $1
         RETURNING id, organization_id, customer_id, version, label, address_line,
                   city, region, postal_code, instructions, status, created_at, updated_at`,
        [input.serviceLocationId],
      );
      const after = updateResult.rows[0];
      if (!after) throw new DomainCommandError("LOCATION_NOT_FOUND");

      await appendAudit(
        client,
        input,
        "service_location",
        input.serviceLocationId,
        "service_location.archive",
        {
          status: before.status,
          version: before.version,
        },
        {
          status: after.status,
          version: after.version,
        },
        reason,
      );

      await recordResult(client, input, requestHash, "service_location", [
        input.serviceLocationId,
        before.customer_id,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: input.serviceLocationId,
        replayed: false,
      };
    },
  );
}
