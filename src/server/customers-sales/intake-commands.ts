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

export type ServiceRequestSource =
  | "PHONE"
  | "IN_PERSON"
  | "EMAIL"
  | "WHATSAPP_LINK"
  | "REFERRAL"
  | "MANUAL"
  | "RECURRENCE"
  | "IMPORT";

export const VALID_SOURCES: readonly ServiceRequestSource[] = [
  "PHONE",
  "IN_PERSON",
  "EMAIL",
  "WHATSAPP_LINK",
  "REFERRAL",
  "MANUAL",
  "RECURRENCE",
  "IMPORT",
] as const;

export type ServiceRequestStatus =
  "OPEN" | "QUALIFIED" | "CONVERTED" | "CLOSED";

export type ServiceRequestRow = Readonly<{
  id: string;
  organization_id: string;
  version: string;
  customer_id: string | null;
  description: string;
  source: ServiceRequestSource;
  status: ServiceRequestStatus;
  qualified_at: Date | null;
  closed_at: Date | null;
  converted_series_id: string | null;
  converted_job_id: string | null;
  converted_at: Date | null;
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

export type CreateServiceRequestInput = TenantCommand &
  Readonly<{
    description: string;
    source: ServiceRequestSource;
    customerId?: string | null;
  }>;

export type QualifyRequestInput = TenantCommand &
  Readonly<{
    requestId: string;
    expectedVersion: string;
    customerId?: string | null;
  }>;

export type CloseRequestInput = TenantCommand &
  Readonly<{
    requestId: string;
    expectedVersion: string;
    reason?: string | null;
  }>;

// ============================================================================
// Normalizers and Validators
// ============================================================================

function normalizeDescription(description: string): string {
  const trimmed = description.trim();
  if (trimmed.length < 1 || trimmed.length > 10000) {
    throw new DomainCommandError("INVALID_DESCRIPTION");
  }
  return trimmed;
}

function validateSource(source: string): ServiceRequestSource {
  if (!VALID_SOURCES.includes(source as ServiceRequestSource)) {
    throw new DomainCommandError("INVALID_SOURCE");
  }
  return source as ServiceRequestSource;
}

function normalizeOptionalId(id?: string | null): string | null {
  if (!id) return null;
  const trimmed = id.trim();
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      trimmed,
    )
  ) {
    throw new DomainCommandError("INVALID_ID_FORMAT");
  }
  return trimmed;
}

// ============================================================================
// Internal Helpers
// ============================================================================

async function replayedResult(
  client: PoolClient,
  organizationId: string,
  clientOperationId: string,
  requestHash: Buffer,
): Promise<EntityCommandResult | undefined> {
  const receiptResult = await client.query<ReceiptRow>(
    "SELECT request_hash, result_kind, result_ids FROM app_private.lookup_command_result($1)",
    [clientOperationId],
  );

  const receipt = receiptResult.rows[0];
  if (!receipt) return undefined;

  if (!receipt.request_hash.equals(requestHash)) {
    throw new DomainCommandError("COMMAND_ARGUMENT_MISMATCH");
  }

  const entityId = receipt.result_ids[0];
  if (!entityId) {
    throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
  }

  return {
    organizationId,
    entityId,
    replayed: true,
  };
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
  targetKind: string,
  targetId: string,
  source: string,
  beforeSummary: Record<string, unknown> | null,
  afterSummary: Record<string, unknown>,
  reason: string | null = null,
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
  resultKind: string,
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

async function lockedServiceRequest(
  client: PoolClient,
  requestId: string,
): Promise<ServiceRequestRow> {
  const result = await client.query<ServiceRequestRow>(
    `SELECT id, organization_id, version, customer_id, description,
            source, status, qualified_at, closed_at, converted_series_id, converted_at, created_at, updated_at
     FROM app.service_requests
     WHERE id = $1
     FOR UPDATE`,
    [requestId],
  );
  const request = result.rows[0];
  if (!request) throw new DomainCommandError("SERVICE_REQUEST_NOT_FOUND");
  return request;
}

// ============================================================================
// Service Request Commands
// ============================================================================

export async function createServiceRequest(
  pool: Pool,
  input: CreateServiceRequestInput,
): Promise<EntityCommandResult> {
  const description = normalizeDescription(input.description);
  const source = validateSource(input.source);
  const customerId = normalizeOptionalId(input.customerId);

  const requestHash = hashCommandRequest({
    description,
    source,
    customerId,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "CreateServiceRequest",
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

      if (customerId) {
        const customerCheck = await client.query(
          `SELECT id, status FROM app.customers WHERE id = $1`,
          [customerId],
        );
        const customer = customerCheck.rows[0];
        if (!customer) throw new DomainCommandError("CUSTOMER_NOT_FOUND");
        if (customer.status !== "ACTIVE") {
          throw new DomainCommandError("CUSTOMER_NOT_ACTIVE");
        }
      }

      const requestId = randomUUID();
      const insertResult = await client.query<ServiceRequestRow>(
        `INSERT INTO app.service_requests (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          customer_id, description, source, status
        ) VALUES (
          $1, $2, 'USER_ENTRY', $3, $4, $5, $6, $7, 'OPEN'
        )
        RETURNING id, organization_id, version, customer_id, description,
                  source, status, qualified_at, closed_at, converted_series_id, converted_at, created_at, updated_at`,
        [
          requestId,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          customerId,
          description,
          source,
        ],
      );
      const created = insertResult.rows[0];
      if (!created) {
        throw new DomainCommandError("SERVICE_REQUEST_CREATION_FAILED");
      }

      await appendAudit(
        client,
        input,
        "service_request",
        requestId,
        "service_request.create",
        null,
        {
          id: created.id,
          customerId: created.customer_id,
          description: created.description,
          source: created.source,
          status: created.status,
        },
        null,
      );

      await recordResult(client, input, requestHash, "service_request", [
        requestId,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: requestId,
        replayed: false,
      };
    },
  );
}

export async function qualifyRequest(
  pool: Pool,
  input: QualifyRequestInput,
): Promise<EntityCommandResult> {
  const requestId = normalizeOptionalId(input.requestId);
  if (!requestId) throw new DomainCommandError("INVALID_REQUEST_ID");
  const customerId = normalizeOptionalId(input.customerId);

  const requestHash = hashCommandRequest({
    requestId,
    expectedVersion: input.expectedVersion,
    customerId,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "QualifyRequest",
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
      const request = await lockedServiceRequest(client, requestId);

      if (request.version !== input.expectedVersion) {
        throw new DomainCommandError("STALE_VERSION");
      }

      if (request.status !== "OPEN") {
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      }

      if (customerId) {
        const customerCheck = await client.query(
          `SELECT id, status FROM app.customers WHERE id = $1`,
          [customerId],
        );
        const customer = customerCheck.rows[0];
        if (!customer) throw new DomainCommandError("CUSTOMER_NOT_FOUND");
        if (customer.status !== "ACTIVE") {
          throw new DomainCommandError("CUSTOMER_NOT_ACTIVE");
        }
      }

      const updateResult = await client.query<ServiceRequestRow>(
        `UPDATE app.service_requests
         SET status = 'QUALIFIED',
             qualified_at = transaction_timestamp(),
             customer_id = COALESCE($1, customer_id),
             version = version + 1
         WHERE id = $2
         RETURNING id, organization_id, version, customer_id, description,
                   source, status, qualified_at, closed_at, converted_series_id, converted_at, created_at, updated_at`,
        [customerId, requestId],
      );
      const updated = updateResult.rows[0];
      if (!updated) {
        throw new DomainCommandError("SERVICE_REQUEST_UPDATE_FAILED");
      }

      await appendAudit(
        client,
        input,
        "service_request",
        requestId,
        "service_request.qualify",
        {
          status: request.status,
          customerId: request.customer_id,
          version: request.version,
        },
        {
          status: updated.status,
          customerId: updated.customer_id,
          qualifiedAt: updated.qualified_at,
          version: updated.version,
        },
        null,
      );

      await recordResult(client, input, requestHash, "service_request", [
        requestId,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: requestId,
        replayed: false,
      };
    },
  );
}

export async function closeRequest(
  pool: Pool,
  input: CloseRequestInput,
): Promise<EntityCommandResult> {
  const requestId = normalizeOptionalId(input.requestId);
  if (!requestId) throw new DomainCommandError("INVALID_REQUEST_ID");
  const reason = input.reason ? input.reason.trim() : null;

  const requestHash = hashCommandRequest({
    requestId,
    expectedVersion: input.expectedVersion,
    reason,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "CloseRequest",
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
      const request = await lockedServiceRequest(client, requestId);

      if (request.version !== input.expectedVersion) {
        throw new DomainCommandError("STALE_VERSION");
      }

      if (request.status === "CLOSED" || request.status === "CONVERTED") {
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      }

      const updateResult = await client.query<ServiceRequestRow>(
        `UPDATE app.service_requests
         SET status = 'CLOSED',
             closed_at = transaction_timestamp(),
             version = version + 1
         WHERE id = $1
         RETURNING id, organization_id, version, customer_id, description,
                   source, status, qualified_at, closed_at, converted_series_id, converted_at, created_at, updated_at`,
        [requestId],
      );
      const updated = updateResult.rows[0];
      if (!updated) {
        throw new DomainCommandError("SERVICE_REQUEST_UPDATE_FAILED");
      }

      await appendAudit(
        client,
        input,
        "service_request",
        requestId,
        "service_request.close",
        {
          status: request.status,
          version: request.version,
        },
        {
          status: updated.status,
          closedAt: updated.closed_at,
          version: updated.version,
        },
        reason,
      );

      await recordResult(client, input, requestHash, "service_request", [
        requestId,
      ]);

      return {
        organizationId: input.organizationId,
        entityId: requestId,
        replayed: false,
      };
    },
  );
}
