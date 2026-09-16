import "server-only";

import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import { withTransactionContext } from "../db/transaction-context";
import { hashCommandRequest } from "./request-hash";

export class DomainCommandError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "DomainCommandError";
  }
}

type CommandIdentity = Readonly<{
  clientOperationId: string;
  correlationId: string;
}>;

type CreateOrganizationInput = CommandIdentity &
  Readonly<{
    verifiedUserId: string;
    name: string;
    slug: string;
    timezone: string;
    fieldEnabled: boolean;
    textileEnabled: boolean;
    ownerDisplayName: string;
  }>;

type UpdateOrganizationInput = CommandIdentity &
  Readonly<{
    organizationId: string;
    verifiedUserId: string;
    expectedVersion: string;
    name: string;
    slug: string;
    timezone: string;
    fieldEnabled: boolean;
    textileEnabled: boolean;
  }>;

type CloseOrganizationInput = CommandIdentity &
  Readonly<{
    organizationId: string;
    verifiedUserId: string;
    expectedVersion: string;
    reason: string;
  }>;

type SetAdministrativeAccessInput = CommandIdentity &
  Readonly<{
    organizationId: string;
    expectedVersion: string;
    planLabel: string;
    accessState: "ENABLED" | "SUSPENDED" | "CLOSED";
    memberLimit: number;
    objectQuotaBytes: string;
    reason: string;
  }>;

type CommandResult = Readonly<{
  organizationId: string;
  replayed: boolean;
}>;

type ReceiptRow = Readonly<{
  request_hash: Buffer;
  result_ids: string[];
}>;

type OrganizationRow = Readonly<{
  id: string;
  version: string;
  name: string;
  slug: string;
  timezone: string;
  status: string;
  field_enabled: boolean;
  textile_enabled: boolean;
  plan_label: string;
  access_state: string;
  member_limit: number;
  object_quota_bytes: string;
}>;

async function replayedResult(
  client: PoolClient,
  clientOperationId: string,
  requestHash: Buffer,
): Promise<CommandResult | undefined> {
  const receipt = await client.query<ReceiptRow>(
    "SELECT request_hash, result_ids FROM app_private.lookup_command_result($1)",
    [clientOperationId],
  );
  const row = receipt.rows[0];
  if (!row) return undefined;
  if (!row.request_hash.equals(requestHash)) {
    throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
  }
  const organizationId = row.result_ids[0];
  if (!organizationId) throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
  return { organizationId, replayed: true };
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
  organizationId: string,
  source: string,
  beforeSummary: Record<string, unknown> | null,
  afterSummary: Record<string, unknown>,
  reason: string | null,
  retentionPolicyId?: string,
): Promise<void> {
  await client.query(
    `SELECT app_private.append_audit(
      $1, 'organization', $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9
    )`,
    [
      randomUUID(),
      organizationId,
      source,
      beforeSummary ? JSON.stringify(beforeSummary) : null,
      JSON.stringify(afterSummary),
      reason,
      retentionPolicyId ?? (await auditPolicyId(client)),
      input.correlationId,
      input.clientOperationId,
    ],
  );
}

async function recordResult(
  client: PoolClient,
  input: CommandIdentity,
  requestHash: Buffer,
  organizationId: string,
): Promise<void> {
  await client.query(
    `SELECT app_private.record_command_result(
      $1, $2, $3, 'organization', ARRAY[$4::uuid], $5
    )`,
    [
      randomUUID(),
      input.clientOperationId,
      requestHash,
      organizationId,
      input.correlationId,
    ],
  );
}

function organizationSummary(row: OrganizationRow): Record<string, unknown> {
  return {
    accessState: row.access_state,
    fieldEnabled: row.field_enabled,
    memberLimit: row.member_limit,
    name: row.name,
    objectQuotaBytes: row.object_quota_bytes,
    planLabel: row.plan_label,
    slug: row.slug,
    status: row.status,
    textileEnabled: row.textile_enabled,
    timezone: row.timezone,
    version: row.version,
  };
}

async function lockedOrganization(
  client: PoolClient,
  expectedVersion: string,
): Promise<OrganizationRow> {
  await client.query("SELECT app_private.lock_organization()");
  const result = await client.query<OrganizationRow>(
    `SELECT id, version, name, slug, timezone, status, field_enabled,
            textile_enabled, plan_label, access_state, member_limit,
            object_quota_bytes
     FROM app.organizations
     WHERE id = app_private.context_org()`,
  );
  const row = result.rows[0];
  if (!row) throw new DomainCommandError("ORGANIZATION_NOT_FOUND");
  if (row.version !== expectedVersion) {
    throw new DomainCommandError("STALE_VERSION");
  }
  return row;
}

export async function createOrganization(
  pool: Pool,
  input: CreateOrganizationInput,
): Promise<CommandResult & { membershipId: string }> {
  const organizationId = randomUUID();
  const membershipId = randomUUID();
  const retentionPolicyIds = Array.from({ length: 8 }, () => randomUUID());
  const requestHash = hashCommandRequest({
    fieldEnabled: input.fieldEnabled,
    name: input.name,
    ownerDisplayName: input.ownerDisplayName,
    slug: input.slug,
    textileEnabled: input.textileEnabled,
    timezone: input.timezone,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId,
      userId: input.verifiedUserId,
      commandName: "CreateOrganization",
    },
    async (client) => {
      const result = await client.query<{
        organization_id: string;
        membership_id: string;
        replayed: boolean;
      }>(
        `SELECT organization_id, membership_id, replayed
         FROM app_private.create_organization(
           $1, $2, $3, $4::uuid[], $5, $6, $7, $8, $9, $10, $11, $12,
           $13, $14, $15
         )`,
        [
          input.verifiedUserId,
          organizationId,
          membershipId,
          retentionPolicyIds,
          randomUUID(),
          randomUUID(),
          input.name,
          input.slug,
          input.timezone,
          input.fieldEnabled,
          input.textileEnabled,
          input.ownerDisplayName,
          input.correlationId,
          input.clientOperationId,
          requestHash,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new DomainCommandError("CREATE_ORGANIZATION_FAILED");
      return {
        organizationId: row.organization_id,
        membershipId: row.membership_id,
        replayed: row.replayed,
      };
    },
  );
}

export async function updateOrganization(
  pool: Pool,
  input: UpdateOrganizationInput,
): Promise<CommandResult> {
  const requestHash = hashCommandRequest({
    expectedVersion: input.expectedVersion,
    fieldEnabled: input.fieldEnabled,
    name: input.name,
    slug: input.slug,
    textileEnabled: input.textileEnabled,
    timezone: input.timezone,
  });
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "UpdateOrganization",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;
      const before = await lockedOrganization(client, input.expectedVersion);
      const updated = await client.query<OrganizationRow>(
        `UPDATE app.organizations
         SET name = $1, slug = $2, timezone = $3, field_enabled = $4,
             textile_enabled = $5, version = version + 1
         WHERE id = $6
         RETURNING id, version, name, slug, timezone, status, field_enabled,
                   textile_enabled, plan_label, access_state, member_limit,
                   object_quota_bytes`,
        [
          input.name,
          input.slug,
          input.timezone,
          input.fieldEnabled,
          input.textileEnabled,
          input.organizationId,
        ],
      );
      const after = updated.rows[0];
      if (!after) throw new DomainCommandError("ORGANIZATION_NOT_FOUND");
      await appendAudit(
        client,
        input,
        input.organizationId,
        "organization.update",
        organizationSummary(before),
        organizationSummary(after),
        null,
      );
      await recordResult(client, input, requestHash, input.organizationId);
      return { organizationId: input.organizationId, replayed: false };
    },
  );
}

export async function closeOrganization(
  pool: Pool,
  input: CloseOrganizationInput,
): Promise<CommandResult> {
  const requestHash = hashCommandRequest({
    expectedVersion: input.expectedVersion,
    reason: input.reason,
  });
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "CloseOrganization",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;
      const before = await lockedOrganization(client, input.expectedVersion);
      if (before.status === "CLOSED") {
        throw new DomainCommandError("ORGANIZATION_ALREADY_CLOSED");
      }
      const retentionPolicyId = await auditPolicyId(client);
      await appendAudit(
        client,
        input,
        input.organizationId,
        "organization.close",
        organizationSummary(before),
        {
          ...organizationSummary(before),
          status: "CLOSED",
          version: (BigInt(before.version) + 1n).toString(),
        },
        input.reason,
        retentionPolicyId,
      );
      await recordResult(client, input, requestHash, input.organizationId);
      const updated = await client.query<OrganizationRow>(
        `UPDATE app.organizations
         SET status = 'CLOSED', version = version + 1
         WHERE id = $1
         RETURNING id, version, name, slug, timezone, status, field_enabled,
                   textile_enabled, plan_label, access_state, member_limit,
                   object_quota_bytes`,
        [input.organizationId],
      );
      const after = updated.rows[0];
      if (!after) throw new DomainCommandError("ORGANIZATION_NOT_FOUND");
      return { organizationId: input.organizationId, replayed: false };
    },
  );
}

export async function setAdministrativeAccess(
  pool: Pool,
  input: SetAdministrativeAccessInput,
): Promise<CommandResult> {
  const requestHash = hashCommandRequest({
    accessState: input.accessState,
    expectedVersion: input.expectedVersion,
    memberLimit: input.memberLimit,
    objectQuotaBytes: input.objectQuotaBytes,
    planLabel: input.planLabel,
    reason: input.reason,
  });
  return withTransactionContext(
    pool,
    {
      mode: "SYSTEM",
      organizationId: input.organizationId,
      systemOperation: "PLATFORM_ACCESS",
      commandName: "SetAdministrativeAccess",
    },
    async (client) => {
      const replay = await replayedResult(
        client,
        input.clientOperationId,
        requestHash,
      );
      if (replay) return replay;
      const before = await lockedOrganization(client, input.expectedVersion);
      const updated = await client.query<OrganizationRow>(
        `UPDATE app.organizations
         SET plan_label = $1, access_state = $2, member_limit = $3,
             object_quota_bytes = $4::bigint, version = version + 1
         WHERE id = $5
         RETURNING id, version, name, slug, timezone, status, field_enabled,
                   textile_enabled, plan_label, access_state, member_limit,
                   object_quota_bytes`,
        [
          input.planLabel,
          input.accessState,
          input.memberLimit,
          input.objectQuotaBytes,
          input.organizationId,
        ],
      );
      const after = updated.rows[0];
      if (!after) throw new DomainCommandError("ORGANIZATION_NOT_FOUND");
      await appendAudit(
        client,
        input,
        input.organizationId,
        "platform.access",
        organizationSummary(before),
        organizationSummary(after),
        input.reason,
      );
      await recordResult(client, input, requestHash, input.organizationId);
      return { organizationId: input.organizationId, replayed: false };
    },
  );
}
