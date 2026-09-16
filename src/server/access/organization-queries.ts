import "server-only";

import type { Pool } from "pg";

import { withTransactionContext } from "../db/transaction-context";

type UserQueryContext = Readonly<{
  organizationId: string;
  verifiedUserId: string;
}>;

export type OrganizationView = Readonly<{
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  status: string;
  field_enabled: boolean;
  textile_enabled: boolean;
  plan_label: string;
  access_state: string;
  member_limit: number;
  object_quota_bytes: string;
  version: string;
}>;

export async function currentOrganization(
  pool: Pool,
  context: UserQueryContext,
): Promise<OrganizationView | undefined> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "CurrentOrganization",
    },
    async (client) =>
      (
        await client.query<OrganizationView>(
          `SELECT id, name, slug, timezone, currency, status, field_enabled,
                  textile_enabled, plan_label, access_state, member_limit,
                  object_quota_bytes, version
           FROM app.organizations
           WHERE id = app_private.context_org()`,
        )
      ).rows[0],
  );
}

export const organizationSettings = currentOrganization;

export async function myOrganizations(
  pool: Pool,
  verifiedUserId: string,
): Promise<
  ReadonlyArray<{
    organization_id: string;
    organization_name: string;
    membership_role: string;
  }>
> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: verifiedUserId,
      userId: verifiedUserId,
      commandName: "MyOrganizations",
    },
    async (client) =>
      (
        await client.query<{
          organization_id: string;
          organization_name: string;
          membership_role: string;
        }>(
          "SELECT organization_id, organization_name, membership_role FROM app_private.list_my_organizations($1)",
          [verifiedUserId],
        )
      ).rows,
  );
}

export async function myMemberships(
  pool: Pool,
  context: UserQueryContext,
): Promise<
  ReadonlyArray<{
    id: string;
    organization_id: string;
    role: string;
    status: string;
    display_name: string;
  }>
> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "MyMemberships",
    },
    async (client) =>
      (
        await client.query<{
          id: string;
          organization_id: string;
          role: string;
          status: string;
          display_name: string;
        }>(
          `SELECT id, organization_id, role, status, display_name
           FROM app.memberships
           WHERE user_id = app_private.context_user()
           ORDER BY organization_id, id`,
        )
      ).rows,
  );
}

export async function auditByAggregate(
  pool: Pool,
  context: UserQueryContext,
  targetKind: string,
  targetId: string,
): Promise<ReadonlyArray<Record<string, unknown>>> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "AuditByAggregate",
    },
    async (client) =>
      (
        await client.query<Record<string, unknown>>(
          `SELECT id, principal_mode, actor_user_id, system_operation,
                  command_name, target_kind, target_id, occurred_at, source,
                  before_summary, after_summary, reason
           FROM app.audit_events
           WHERE target_kind = $1 AND target_id = $2
           ORDER BY occurred_at, id`,
          [targetKind, targetId],
        )
      ).rows,
  );
}

export async function securityAudit(
  pool: Pool,
  context: UserQueryContext,
): Promise<ReadonlyArray<Record<string, unknown>>> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "SecurityAudit",
    },
    async (client) =>
      (
        await client.query<Record<string, unknown>>(
          `SELECT id, principal_mode, actor_user_id, system_operation,
                  command_name, target_kind, target_id, occurred_at, source,
                  reason
           FROM app.audit_events
           ORDER BY occurred_at DESC, id DESC
           LIMIT 200`,
        )
      ).rows,
  );
}

export async function lookupCommandResult(
  pool: Pool,
  context: UserQueryContext,
  commandName: string,
  clientOperationId: string,
): Promise<
  | Readonly<{
      request_hash: Buffer;
      result_kind: string;
      result_ids: string[];
    }>
  | undefined
> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName,
    },
    async (client) =>
      (
        await client.query<{
          request_hash: Buffer;
          result_kind: string;
          result_ids: string[];
        }>(
          "SELECT request_hash, result_kind, result_ids FROM app_private.lookup_command_result($1)",
          [clientOperationId],
        )
      ).rows[0],
  );
}

export async function retentionByClass(
  pool: Pool,
  context: UserQueryContext,
  dataClass: string,
): Promise<ReadonlyArray<Record<string, unknown>>> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "RetentionByClass",
    },
    async (client) =>
      (
        await client.query<Record<string, unknown>>(
          `SELECT id, data_class, policy_version, status, minimum_days,
                  raw_days, basis_reference, approved_at, version
           FROM app.retention_policies
           WHERE data_class = $1
           ORDER BY policy_version DESC`,
          [dataClass],
        )
      ).rows,
  );
}

export async function purgeEligibility(
  pool: Pool,
  context: UserQueryContext,
  dataClass: string,
): Promise<Readonly<{ eligible: boolean; reason: string }>> {
  const policies = await retentionByClass(pool, context, dataClass);
  const latest = policies[0];
  if (!latest) return { eligible: false, reason: "POLICY_NOT_FOUND" };
  if (latest.status !== "APPROVED") {
    return { eligible: false, reason: "POLICY_NOT_APPROVED" };
  }
  return { eligible: false, reason: "NO_PURGE_COMMAND_IN_M1" };
}
