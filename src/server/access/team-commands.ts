import "server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import { enqueueEffect } from "../platform/outbox";
import { protectInvitation } from "../platform/invitation-protection";

import { withTransactionContext } from "../db/transaction-context";
import { DomainCommandError } from "./organization-commands";
import { hashCommandRequest } from "./request-hash";

type CommandIdentity = Readonly<{
  clientOperationId: string;
  correlationId: string;
}>;

type TenantCommand = CommandIdentity &
  Readonly<{
    organizationId: string;
    verifiedUserId: string;
  }>;

type InvitationRole = "MANAGER" | "WORKER";
type MembershipRole = "OWNER" | InvitationRole;
type MembershipStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

type InvitationRow = Readonly<{
  id: string;
  organization_id: string;
  version: string;
  recipient_email: string;
  role: InvitationRole;
  status: "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";
  expires_at: Date;
  accepted_membership_id: string | null;
  accepted_at: Date | null;
  revoked_at: Date | null;
}>;

type MembershipRow = Readonly<{
  id: string;
  organization_id: string;
  user_id: string;
  version: string;
  role: MembershipRole;
  status: MembershipStatus;
  display_name: string;
  activated_at: Date;
  suspended_at: Date | null;
}>;

type ReceiptRow = Readonly<{
  request_hash: Buffer;
  result_kind: string;
  result_ids: string[];
}>;

type EntityCommandResult = Readonly<{
  organizationId: string;
  entityId: string;
  replayed: boolean;
}>;

export type CreateInvitationInput = TenantCommand &
  Readonly<{
    recipientEmail: string;
    recipientUserId?: string;
    role: InvitationRole;
    expiresAt: string;
    token: string;
  }>;

export type AcceptInvitationInput = CommandIdentity &
  Readonly<{
    verifiedUserId: string;
    verifiedEmail: string;
    displayName: string;
    token: string;
  }>;

export type RevokeInvitationInput = TenantCommand &
  Readonly<{
    invitationId: string;
    expectedVersion: string;
    reason: string;
  }>;

export type ChangeMemberRoleInput = TenantCommand &
  Readonly<{
    membershipId: string;
    expectedVersion: string;
    role: InvitationRole;
    reason: string;
  }>;

export type SuspendMemberInput = TenantCommand &
  Readonly<{
    membershipId: string;
    expectedVersion: string;
    reason: string;
  }>;

export type RevokeMemberInput = TenantCommand &
  Readonly<{
    membershipId: string;
    expectedVersion: string;
    reason: string;
  }>;

export type TransferOwnershipInput = TenantCommand &
  Readonly<{
    currentOwnerExpectedVersion: string;
    targetMembershipId: string;
    targetExpectedVersion: string;
    reason: string;
  }>;

function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (
    normalized.length < 3 ||
    normalized.length > 512 ||
    normalized.indexOf("@") <= 0
  ) {
    throw new DomainCommandError("INVALID_RECIPIENT_EMAIL");
  }
  return normalized;
}

function requireReason(reason: string): string {
  const normalized = reason.trim();
  if (normalized.length === 0 || normalized.length > 10_000) {
    throw new DomainCommandError("INVALID_REASON");
  }
  return normalized;
}

export function generateInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInvitationToken(token: string): Buffer {
  if (!/^[A-Za-z0-9_-]{43}$/u.test(token)) {
    throw new DomainCommandError("INVALID_INVITATION_TOKEN");
  }
  return createHash("sha256").update(token, "utf8").digest();
}

async function replayedEntityResult(
  client: PoolClient,
  input: CommandIdentity,
  requestHash: Buffer,
  organizationId: string,
): Promise<EntityCommandResult | undefined> {
  const result = await client.query<ReceiptRow>(
    "SELECT request_hash, result_kind, result_ids FROM app_private.lookup_command_result($1)",
    [input.clientOperationId],
  );
  const receipt = result.rows[0];
  if (!receipt) return undefined;
  if (!receipt.request_hash.equals(requestHash)) {
    throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
  }
  const entityId = receipt.result_ids[0];
  if (!entityId) throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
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
  targetKind: "invitation" | "membership" | "organization",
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
  resultKind: "invitation" | "membership" | "organization",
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

async function lockedInvitation(
  client: PoolClient,
  invitationId: string,
): Promise<InvitationRow> {
  const result = await client.query<InvitationRow>(
    `SELECT id, organization_id, version, recipient_email, role, status,
            expires_at, accepted_membership_id, accepted_at, revoked_at
     FROM app.invitations
     WHERE id = $1
     FOR UPDATE`,
    [invitationId],
  );
  const invitation = result.rows[0];
  if (!invitation) throw new DomainCommandError("INVITATION_NOT_FOUND");
  return invitation;
}

async function lockedMembership(
  client: PoolClient,
  membershipId: string,
): Promise<MembershipRow> {
  const result = await client.query<MembershipRow>(
    `SELECT id, organization_id, user_id, version, role, status,
            display_name, activated_at, suspended_at
     FROM app.memberships
     WHERE id = $1
     FOR UPDATE`,
    [membershipId],
  );
  const membership = result.rows[0];
  if (!membership) throw new DomainCommandError("MEMBERSHIP_NOT_FOUND");
  return membership;
}

function assertVersion(actual: string, expected: string): void {
  if (actual !== expected) throw new DomainCommandError("STALE_VERSION");
}

async function assertAnotherActiveOwner(
  client: PoolClient,
  membership: MembershipRow,
): Promise<void> {
  if (membership.role !== "OWNER" || membership.status !== "ACTIVE") return;
  const result = await client.query<{ count: string }>(
    `SELECT count(*)
     FROM app.memberships
     WHERE role = 'OWNER' AND status = 'ACTIVE' AND id <> $1`,
    [membership.id],
  );
  if (result.rows[0]?.count === "0") {
    throw new DomainCommandError("LAST_ACTIVE_OWNER");
  }
}

function invitationSummary(
  invitation: Pick<InvitationRow, "role" | "status" | "version" | "expires_at">,
): Record<string, unknown> {
  return {
    expiresAt: invitation.expires_at.toISOString(),
    role: invitation.role,
    status: invitation.status,
    version: invitation.version,
  };
}

function membershipSummary(membership: MembershipRow): Record<string, unknown> {
  return {
    displayName: membership.display_name,
    role: membership.role,
    status: membership.status,
    version: membership.version,
  };
}

export async function createInvitation(
  pool: Pool,
  input: CreateInvitationInput,
): Promise<EntityCommandResult> {
  const recipientEmail = normalizeEmail(input.recipientEmail);
  const tokenHash = hashInvitationToken(input.token);
  const expiresAt = new Date(input.expiresAt);
  if (!Number.isFinite(expiresAt.getTime())) {
    throw new DomainCommandError("INVALID_INVITATION_EXPIRY");
  }
  const requestHash = hashCommandRequest({
    expiresAt: expiresAt.toISOString(),
    recipientEmail,
    recipientUserId: input.recipientUserId ?? null,
    role: input.role,
    tokenHash: tokenHash.toString("hex"),
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "CreateInvitation",
    },
    async (client) => {
      const initialReplay = await replayedEntityResult(
        client,
        input,
        requestHash,
        input.organizationId,
      );
      if (initialReplay) return initialReplay;
      await lockOrganization(client);
      const lockedReplay = await replayedEntityResult(
        client,
        input,
        requestHash,
        input.organizationId,
      );
      if (lockedReplay) return lockedReplay;
      const clock = await client.query<{ valid: boolean }>(
        "SELECT $1::timestamptz > transaction_timestamp() AS valid",
        [expiresAt.toISOString()],
      );
      if (clock.rows[0]?.valid !== true) {
        throw new DomainCommandError("INVALID_INVITATION_EXPIRY");
      }
      const invitationId = randomUUID();
      const inserted = await client.query<InvitationRow>(
        `INSERT INTO app.invitations (
           id, organization_id, provenance_source, correlation_id,
           client_operation_id, recipient_email, recipient_user_id, role,
           token_hash, expires_at, status
         ) VALUES ($1, $2, 'USER_ENTRY', $3, $4, $5, $6, $7, $8, $9, 'PENDING')
         RETURNING id, organization_id, version, recipient_email, role, status,
                   expires_at, accepted_membership_id, accepted_at, revoked_at`,
        [
          invitationId,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          recipientEmail,
          input.recipientUserId ?? null,
          input.role,
          tokenHash,
          expiresAt.toISOString(),
        ],
      );
      const invitation = inserted.rows[0];
      if (!invitation) throw new DomainCommandError("CREATE_INVITATION_FAILED");
      const outboxId = await enqueueEffect(client, {
        organizationId: input.organizationId,
        messageType: "INVITATION_EMAIL",
        payloadVersion: 1,
        payload: protectInvitation({
          organizationId: input.organizationId,
          invitationId: invitation.id,
          recipientEmail,
          token: input.token,
          expiresAt: expiresAt.toISOString(),
        }),
        idempotencyKey: invitation.id,
        correlationId: input.correlationId,
        clientOperationId: input.clientOperationId,
      });
      await appendAudit(
        client,
        input,
        "invitation",
        invitation.id,
        "invitation.create",
        null,
        { ...invitationSummary(invitation), outboxMessageId: outboxId },
        null,
      );
      await recordResult(client, input, requestHash, "invitation", [
        invitation.id,
      ]);
      return {
        organizationId: input.organizationId,
        entityId: invitation.id,
        replayed: false,
      };
    },
  );
}

export async function acceptInvitation(
  pool: Pool,
  input: AcceptInvitationInput,
): Promise<
  Readonly<{
    organizationId: string;
    invitationId: string;
    membershipId: string;
    replayed: boolean;
  }>
> {
  const verifiedEmail = normalizeEmail(input.verifiedEmail);
  const tokenHash = hashInvitationToken(input.token);
  const displayName = input.displayName.trim();
  if (displayName.length === 0 || displayName.length > 200) {
    throw new DomainCommandError("INVALID_DISPLAY_NAME");
  }
  const requestHash = hashCommandRequest({
    displayName,
    tokenHash: tokenHash.toString("hex"),
    verifiedEmail,
  });
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.verifiedUserId,
      userId: input.verifiedUserId,
      commandName: "AcceptInvitation",
    },
    async (client) => {
      const result = await client.query<{
        organization_id: string;
        invitation_id: string;
        membership_id: string;
        replayed: boolean;
      }>(
        `SELECT organization_id, invitation_id, membership_id, replayed
         FROM app_private.accept_invitation(
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
         )`,
        [
          tokenHash,
          input.verifiedUserId,
          verifiedEmail,
          displayName,
          randomUUID(),
          randomUUID(),
          randomUUID(),
          randomUUID(),
          input.correlationId,
          input.clientOperationId,
          requestHash,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new DomainCommandError("ACCEPT_INVITATION_FAILED");
      return {
        organizationId: row.organization_id,
        invitationId: row.invitation_id,
        membershipId: row.membership_id,
        replayed: row.replayed,
      };
    },
  );
}

export async function revokeInvitation(
  pool: Pool,
  input: RevokeInvitationInput,
): Promise<EntityCommandResult> {
  const reason = requireReason(input.reason);
  const requestHash = hashCommandRequest({
    expectedVersion: input.expectedVersion,
    invitationId: input.invitationId,
    reason,
  });
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "RevokeInvitation",
    },
    async (client) => {
      const replay = await replayedEntityResult(
        client,
        input,
        requestHash,
        input.organizationId,
      );
      if (replay) return replay;
      await lockOrganization(client);
      const lockedReplay = await replayedEntityResult(
        client,
        input,
        requestHash,
        input.organizationId,
      );
      if (lockedReplay) return lockedReplay;
      const invitation = await lockedInvitation(client, input.invitationId);
      assertVersion(invitation.version, input.expectedVersion);
      if (invitation.status !== "PENDING") {
        throw new DomainCommandError("INVITATION_NOT_PENDING");
      }
      const updated = await client.query<InvitationRow>(
        `UPDATE app.invitations
         SET status = 'REVOKED', revoked_at = transaction_timestamp(),
             version = version + 1
         WHERE id = $1
         RETURNING id, organization_id, version, recipient_email, role, status,
                   expires_at, accepted_membership_id, accepted_at, revoked_at`,
        [invitation.id],
      );
      const after = updated.rows[0];
      if (!after) throw new DomainCommandError("INVITATION_NOT_FOUND");
      await appendAudit(
        client,
        input,
        "invitation",
        invitation.id,
        "invitation.revoke",
        invitationSummary(invitation),
        invitationSummary(after),
        reason,
      );
      await recordResult(client, input, requestHash, "invitation", [
        invitation.id,
      ]);
      return {
        organizationId: input.organizationId,
        entityId: invitation.id,
        replayed: false,
      };
    },
  );
}

async function runMembershipMutation(
  pool: Pool,
  input: ChangeMemberRoleInput | SuspendMemberInput | RevokeMemberInput,
  commandName: "ChangeMemberRole" | "SuspendMember" | "RevokeMember",
): Promise<EntityCommandResult> {
  const reason = requireReason(input.reason);
  const role = "role" in input ? input.role : undefined;
  const requestHash = hashCommandRequest({
    expectedVersion: input.expectedVersion,
    membershipId: input.membershipId,
    reason,
    role: role ?? null,
  });
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName,
    },
    async (client) => {
      const replay = await replayedEntityResult(
        client,
        input,
        requestHash,
        input.organizationId,
      );
      if (replay) return replay;
      await lockOrganization(client);
      const lockedReplay = await replayedEntityResult(
        client,
        input,
        requestHash,
        input.organizationId,
      );
      if (lockedReplay) return lockedReplay;
      const membership = await lockedMembership(client, input.membershipId);
      assertVersion(membership.version, input.expectedVersion);

      let nextRole: MembershipRole = membership.role;
      let nextStatus: MembershipStatus = membership.status;
      let suspendedAt: "KEEP" | "NOW" | "CLEAR" = "KEEP";
      if (commandName === "ChangeMemberRole") {
        if (membership.status === "REVOKED") {
          throw new DomainCommandError("MEMBERSHIP_REVOKED");
        }
        if (!role) throw new DomainCommandError("INVALID_MEMBER_ROLE");
        nextRole = role;
        if (membership.role === nextRole) {
          throw new DomainCommandError("MEMBERSHIP_ROLE_UNCHANGED");
        }
        await assertAnotherActiveOwner(client, membership);
      } else if (commandName === "SuspendMember") {
        if (membership.status !== "ACTIVE") {
          throw new DomainCommandError("MEMBERSHIP_NOT_ACTIVE");
        }
        await assertAnotherActiveOwner(client, membership);
        nextStatus = "SUSPENDED";
        suspendedAt = "NOW";
      } else {
        if (membership.status === "REVOKED") {
          throw new DomainCommandError("MEMBERSHIP_ALREADY_REVOKED");
        }
        await assertAnotherActiveOwner(client, membership);
        nextStatus = "REVOKED";
        suspendedAt = membership.suspended_at === null ? "NOW" : "KEEP";
      }

      const afterSummary = {
        ...membershipSummary(membership),
        role: nextRole,
        status: nextStatus,
        version: (BigInt(membership.version) + 1n).toString(),
      };
      await appendAudit(
        client,
        input,
        "membership",
        membership.id,
        `membership.${commandName === "ChangeMemberRole" ? "role" : commandName === "SuspendMember" ? "suspend" : "revoke"}`,
        membershipSummary(membership),
        afterSummary,
        reason,
      );
      await recordResult(client, input, requestHash, "membership", [
        membership.id,
      ]);

      const updated = await client.query<MembershipRow>(
        `UPDATE app.memberships
         SET role = $1,
             status = $2,
             suspended_at = CASE $3
               WHEN 'NOW' THEN transaction_timestamp()
               WHEN 'CLEAR' THEN NULL
               ELSE suspended_at
             END,
             version = version + 1
         WHERE id = $4
         RETURNING id, organization_id, user_id, version, role, status,
                   display_name, activated_at, suspended_at`,
        [nextRole, nextStatus, suspendedAt, membership.id],
      );
      if (!updated.rows[0])
        throw new DomainCommandError("MEMBERSHIP_NOT_FOUND");
      return {
        organizationId: input.organizationId,
        entityId: membership.id,
        replayed: false,
      };
    },
  );
}

export function changeMemberRole(
  pool: Pool,
  input: ChangeMemberRoleInput,
): Promise<EntityCommandResult> {
  return runMembershipMutation(pool, input, "ChangeMemberRole");
}

export function suspendMember(
  pool: Pool,
  input: SuspendMemberInput,
): Promise<EntityCommandResult> {
  return runMembershipMutation(pool, input, "SuspendMember");
}

export function revokeMember(
  pool: Pool,
  input: RevokeMemberInput,
): Promise<EntityCommandResult> {
  return runMembershipMutation(pool, input, "RevokeMember");
}

export async function transferOwnership(
  pool: Pool,
  input: TransferOwnershipInput,
): Promise<EntityCommandResult> {
  const reason = requireReason(input.reason);
  const requestHash = hashCommandRequest({
    currentOwnerExpectedVersion: input.currentOwnerExpectedVersion,
    previousOwnerRole: "MANAGER",
    reason,
    targetExpectedVersion: input.targetExpectedVersion,
    targetMembershipId: input.targetMembershipId,
  });
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "TransferOwnership",
    },
    async (client) => {
      const replay = await replayedEntityResult(
        client,
        input,
        requestHash,
        input.organizationId,
      );
      if (replay) return replay;
      await lockOrganization(client);
      const lockedReplay = await replayedEntityResult(
        client,
        input,
        requestHash,
        input.organizationId,
      );
      if (lockedReplay) return lockedReplay;

      const locked = await client.query<MembershipRow>(
        `SELECT id, organization_id, user_id, version, role, status,
                display_name, activated_at, suspended_at
         FROM app.memberships
         WHERE id = $1 OR user_id = app_private.context_user()
         ORDER BY id
         FOR UPDATE`,
        [input.targetMembershipId],
      );
      const currentOwner = locked.rows.find(
        (membership) => membership.user_id === input.verifiedUserId,
      );
      const target = locked.rows.find(
        (membership) => membership.id === input.targetMembershipId,
      );
      if (
        !currentOwner ||
        currentOwner.role !== "OWNER" ||
        currentOwner.status !== "ACTIVE"
      ) {
        throw new DomainCommandError("CURRENT_OWNER_NOT_ACTIVE");
      }
      if (!target || target.status !== "ACTIVE" || target.role === "OWNER") {
        throw new DomainCommandError("TRANSFER_TARGET_NOT_ELIGIBLE");
      }
      if (currentOwner.id === target.id) {
        throw new DomainCommandError("TRANSFER_TARGET_IS_CURRENT_OWNER");
      }
      assertVersion(currentOwner.version, input.currentOwnerExpectedVersion);
      assertVersion(target.version, input.targetExpectedVersion);

      await appendAudit(
        client,
        input,
        "organization",
        input.organizationId,
        "organization.transfer_ownership",
        { ownerMembershipId: currentOwner.id },
        { ownerMembershipId: target.id },
        reason,
      );
      await appendAudit(
        client,
        input,
        "membership",
        target.id,
        "membership.promote_owner",
        membershipSummary(target),
        {
          ...membershipSummary(target),
          role: "OWNER",
          version: (BigInt(target.version) + 1n).toString(),
        },
        reason,
      );
      await appendAudit(
        client,
        input,
        "membership",
        currentOwner.id,
        "membership.demote_owner",
        membershipSummary(currentOwner),
        {
          ...membershipSummary(currentOwner),
          role: "MANAGER",
          version: (BigInt(currentOwner.version) + 1n).toString(),
        },
        reason,
      );
      await recordResult(client, input, requestHash, "organization", [
        input.organizationId,
        target.id,
      ]);

      await client.query(
        "UPDATE app.memberships SET role = 'OWNER', version = version + 1 WHERE id = $1",
        [target.id],
      );
      await client.query(
        "UPDATE app.memberships SET role = 'MANAGER', version = version + 1 WHERE id = $1",
        [currentOwner.id],
      );
      return {
        organizationId: input.organizationId,
        entityId: target.id,
        replayed: false,
      };
    },
  );
}
