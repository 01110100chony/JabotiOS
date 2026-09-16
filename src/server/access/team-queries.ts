import "server-only";

import type { Pool } from "pg";

import { withTransactionContext } from "../db/transaction-context";
import { hashInvitationToken } from "./team-commands";

type TenantQueryContext = Readonly<{
  organizationId: string;
  verifiedUserId: string;
}>;

export type TeamMemberView = Readonly<{
  id: string;
  user_id: string;
  role: "OWNER" | "MANAGER" | "WORKER";
  status: "ACTIVE" | "SUSPENDED" | "REVOKED";
  display_name: string;
  activated_at: Date;
  suspended_at: Date | null;
  version: string;
}>;

export type PendingInvitationView = Readonly<{
  id: string;
  recipient_email: string;
  role: "MANAGER" | "WORKER";
  expires_at: Date;
  version: string;
}>;

export type VerifiedInvitationView = Readonly<{
  invitation_id: string;
  organization_id: string;
  organization_name: string;
  recipient_email: string;
  invited_role: "MANAGER" | "WORKER";
  invitation_status: "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";
  expires_at: Date;
}>;

export async function teamRoster(
  pool: Pool,
  context: TenantQueryContext,
): Promise<ReadonlyArray<TeamMemberView>> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "TeamRoster",
    },
    async (client) =>
      (
        await client.query<TeamMemberView>(
          `SELECT id, user_id, role, status, display_name, activated_at,
                  suspended_at, version
           FROM app.memberships
           ORDER BY
             CASE role WHEN 'OWNER' THEN 1 WHEN 'MANAGER' THEN 2 ELSE 3 END,
             display_name,
             id`,
        )
      ).rows,
  );
}

export async function pendingInvitations(
  pool: Pool,
  context: TenantQueryContext,
): Promise<ReadonlyArray<PendingInvitationView>> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "PendingInvitations",
    },
    async (client) =>
      (
        await client.query<PendingInvitationView>(
          `SELECT id, recipient_email, role, expires_at, version
           FROM app.invitations
           WHERE status = 'PENDING'
             AND expires_at > transaction_timestamp()
           ORDER BY expires_at, id`,
        )
      ).rows,
  );
}

export async function inspectInvitationAfterTokenVerification(
  pool: Pool,
  input: Readonly<{
    token: string;
    verifiedUserId: string;
    verifiedEmail: string;
  }>,
): Promise<VerifiedInvitationView | undefined> {
  const verifiedEmail = input.verifiedEmail.trim().toLowerCase();
  const tokenHash = hashInvitationToken(input.token);
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.verifiedUserId,
      userId: input.verifiedUserId,
      commandName: "InspectInvitationAfterTokenVerification",
    },
    async (client) =>
      (
        await client.query<VerifiedInvitationView>(
          `SELECT invitation_id, organization_id, organization_name,
                  recipient_email, invited_role, invitation_status, expires_at
           FROM app_private.inspect_invitation_after_token_verification($1, $2, $3)`,
          [tokenHash, input.verifiedUserId, verifiedEmail],
        )
      ).rows[0],
  );
}
