import { testDatabaseUrl } from "../support/postgres";
import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Pool } from "pg";

import {
  acceptInvitation,
  changeMemberRole,
  createInvitation,
  generateInvitationToken,
  revokeInvitation,
  revokeMember,
  suspendMember,
  transferOwnership,
} from "../../src/server/access/team-commands";
import {
  DomainCommandError,
  createOrganization,
} from "../../src/server/access/organization-commands";
import {
  pendingInvitations,
  teamRoster,
} from "../../src/server/access/team-queries";
import { runTestSql } from "../support/postgres";

const userPool = new Pool({
  connectionString: testDatabaseUrl("app_user_runtime"),
  max: 8,
});

const owner = randomUUID();
const recipient = randomUUID();
const secondRecipient = randomUUID();
const wrongRecipient = randomUUID();
const transferTarget = randomUUID();
const raceOwnerA = randomUUID();
const raceOwnerB = randomUUID();
const runKey = randomUUID().replaceAll("-", "");
const emails = {
  owner: `team-owner-${runKey}@example.test`,
  recipient: `team-recipient-${runKey}@example.test`,
  secondRecipient: `second-recipient-${runKey}@example.test`,
  wrongRecipient: `wrong-recipient-${runKey}@example.test`,
  transferTarget: `transfer-target-${runKey}@example.test`,
  raceOwnerA: `race-owner-a-${runKey}@example.test`,
  raceOwnerB: `race-owner-b-${runKey}@example.test`,
} as const;

beforeAll(() => {
  runTestSql(`
    INSERT INTO auth.users(id, email) VALUES
      ('${owner}', '${emails.owner}'),
      ('${recipient}', '${emails.recipient}'),
      ('${secondRecipient}', '${emails.secondRecipient}'),
      ('${wrongRecipient}', '${emails.wrongRecipient}'),
      ('${transferTarget}', '${emails.transferTarget}'),
      ('${raceOwnerA}', '${emails.raceOwnerA}'),
      ('${raceOwnerB}', '${emails.raceOwnerB}');
  `);
});

afterAll(async () => {
  await userPool.end();
});

async function createFixtureOrganization(
  verifiedUserId: string,
  label: string,
): Promise<{ organizationId: string; membershipId: string }> {
  const result = await createOrganization(userPool, {
    verifiedUserId,
    name: label,
    slug: `${label.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}-${randomUUID()}`,
    timezone: "UTC",
    fieldEnabled: true,
    textileEnabled: false,
    ownerDisplayName: `${label} owner`,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  });
  return {
    organizationId: result.organizationId,
    membershipId: result.membershipId,
  };
}

describe("M2.1 invitation and team command concurrency", () => {
  test("accepts exactly once under concurrent delivery and never persists plaintext token", async () => {
    const fixture = await createFixtureOrganization(owner, "Double accept");
    const token = generateInvitationToken();
    const createOperationId = randomUUID();
    const created = await createInvitation(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: owner,
      recipientEmail: emails.recipient.toUpperCase(),
      recipientUserId: recipient,
      role: "WORKER",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      token,
      clientOperationId: createOperationId,
      correlationId: randomUUID(),
    });
    expect(created.replayed).toBe(false);
    await expect(
      createInvitation(userPool, {
        organizationId: fixture.organizationId,
        verifiedUserId: owner,
        recipientEmail: emails.recipient,
        recipientUserId: recipient,
        role: "MANAGER",
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        token,
        clientOperationId: createOperationId,
        correlationId: randomUUID(),
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<DomainCommandError>>({
        code: "IDEMPOTENCY_HASH_MISMATCH",
      }),
    );

    const firstInput = {
      verifiedUserId: recipient,
      verifiedEmail: emails.recipient,
      displayName: "Recipient",
      token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    } as const;
    const secondInput = {
      ...firstInput,
      displayName: "Ignored retry name",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    };
    const [first, second] = await Promise.all([
      acceptInvitation(userPool, firstInput),
      acceptInvitation(userPool, secondInput),
    ]);
    expect(first.membershipId).toBe(second.membershipId);
    expect([first.replayed, second.replayed].sort()).toEqual([false, true]);
    expect(
      runTestSql(`
        SELECT
          (SELECT count(*) FROM app.memberships
           WHERE organization_id = '${fixture.organizationId}' AND user_id = '${recipient}') || '|' ||
          (SELECT count(*) FROM app.invitations
           WHERE id = '${created.entityId}' AND status = 'ACCEPTED') || '|' ||
          (SELECT encode(token_hash, 'hex') = encode(digest_placeholder, 'hex')
           FROM (
             SELECT token_hash, decode('${createHash("sha256").update(token).digest("hex")}', 'hex') AS digest_placeholder
             FROM app.invitations WHERE id = '${created.entityId}'
           ) AS token_check);
      `),
    ).toBe("1|1|true");
    expect(
      runTestSql(`
        SELECT count(*)
        FROM app.audit_events
        WHERE organization_id = '${fixture.organizationId}'
          AND (before_summary::text LIKE '%${token}%' OR after_summary::text LIKE '%${token}%');
      `),
    ).toBe("0");
  });

  test("rejects wrong recipient, expired and revoked invitations", async () => {
    const fixture = await createFixtureOrganization(
      secondRecipient,
      "Invite guards",
    );
    const token = generateInvitationToken();
    await createInvitation(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: secondRecipient,
      recipientEmail: emails.recipient,
      recipientUserId: recipient,
      role: "WORKER",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    await expect(
      acceptInvitation(userPool, {
        verifiedUserId: wrongRecipient,
        verifiedEmail: emails.wrongRecipient,
        displayName: "Wrong",
        token,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
      }),
    ).rejects.toThrow(/INVITATION_NOT_AVAILABLE/u);

    const expiredToken = generateInvitationToken();
    runTestSql(`
      INSERT INTO app.invitations (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        recipient_email, recipient_user_id, role, token_hash, expires_at, status
      ) VALUES ('${randomUUID()}', '${fixture.organizationId}', 'SYSTEM', '${randomUUID()}',
        '${randomUUID()}', '${emails.wrongRecipient}', '${wrongRecipient}', 'WORKER',
        decode('${createHash("sha256").update(expiredToken).digest("hex")}', 'hex'),
        now() - interval '1 second', 'PENDING');
    `);
    await expect(
      acceptInvitation(userPool, {
        verifiedUserId: wrongRecipient,
        verifiedEmail: emails.wrongRecipient,
        displayName: "Expired",
        token: expiredToken,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
      }),
    ).rejects.toThrow(/INVITATION_EXPIRED/u);

    const revokedToken = generateInvitationToken();
    const revoked = await createInvitation(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: secondRecipient,
      recipientEmail: emails.secondRecipient,
      recipientUserId: secondRecipient,
      role: "MANAGER",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      token: revokedToken,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    await revokeInvitation(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: secondRecipient,
      invitationId: revoked.entityId,
      expectedVersion: "1",
      reason: "Invitation superseded",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    await expect(
      acceptInvitation(userPool, {
        verifiedUserId: secondRecipient,
        verifiedEmail: emails.secondRecipient,
        displayName: "Revoked",
        token: revokedToken,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
      }),
    ).rejects.toThrow(/INVITATION_REVOKED/u);
  });

  test("serializes last-owner demotion so exactly one command succeeds", async () => {
    const fixture = await createFixtureOrganization(raceOwnerA, "Owner race");
    const secondOwnerMembershipId = randomUUID();
    runTestSql(`
      INSERT INTO app.memberships (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        user_id, role, status, display_name, activated_at
      ) VALUES ('${secondOwnerMembershipId}', '${fixture.organizationId}', 'SYSTEM',
        '${randomUUID()}', '${randomUUID()}', '${raceOwnerB}', 'OWNER', 'ACTIVE',
        'Race owner B', now());
    `);
    const settled = await Promise.allSettled([
      changeMemberRole(userPool, {
        organizationId: fixture.organizationId,
        verifiedUserId: raceOwnerA,
        membershipId: fixture.membershipId,
        expectedVersion: "1",
        role: "MANAGER",
        reason: "Concurrent transfer A",
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
      }),
      changeMemberRole(userPool, {
        organizationId: fixture.organizationId,
        verifiedUserId: raceOwnerB,
        membershipId: secondOwnerMembershipId,
        expectedVersion: "1",
        role: "MANAGER",
        reason: "Concurrent transfer B",
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
      }),
    ]);
    expect(settled.filter(({ status }) => status === "fulfilled")).toHaveLength(
      1,
    );
    expect(settled.filter(({ status }) => status === "rejected")).toHaveLength(
      1,
    );
    expect(
      runTestSql(`
        SELECT count(*) FROM app.memberships
        WHERE organization_id = '${fixture.organizationId}'
          AND role = 'OWNER' AND status = 'ACTIVE';
      `),
    ).toBe("1");
  });

  test("runs role, suspension, revocation and ownership transfer as named commands", async () => {
    const fixture = await createFixtureOrganization(owner, "Team lifecycle");
    const token = generateInvitationToken();
    await createInvitation(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: owner,
      recipientEmail: emails.transferTarget,
      recipientUserId: transferTarget,
      role: "WORKER",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    const accepted = await acceptInvitation(userPool, {
      verifiedUserId: transferTarget,
      verifiedEmail: emails.transferTarget,
      displayName: "Transfer target",
      token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    await changeMemberRole(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: owner,
      membershipId: accepted.membershipId,
      expectedVersion: "1",
      role: "MANAGER",
      reason: "Operational promotion",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    await suspendMember(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: owner,
      membershipId: accepted.membershipId,
      expectedVersion: "2",
      reason: "Temporary suspension",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    const secondToken = generateInvitationToken();
    const reinvite = await createInvitation(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: owner,
      recipientEmail: emails.transferTarget,
      recipientUserId: transferTarget,
      role: "WORKER",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      token: secondToken,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    expect(reinvite.replayed).toBe(false);
    await acceptInvitation(userPool, {
      verifiedUserId: transferTarget,
      verifiedEmail: emails.transferTarget,
      displayName: "Ignored name",
      token: secondToken,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    await transferOwnership(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: owner,
      currentOwnerExpectedVersion: "1",
      targetMembershipId: accepted.membershipId,
      targetExpectedVersion: "4",
      reason: "Planned ownership transfer",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    const roster = await teamRoster(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: transferTarget,
    });
    expect(
      roster.map(({ user_id, role, status }) => ({ user_id, role, status })),
    ).toEqual(
      expect.arrayContaining([
        { user_id: owner, role: "MANAGER", status: "ACTIVE" },
        { user_id: transferTarget, role: "OWNER", status: "ACTIVE" },
      ]),
    );
    await revokeMember(userPool, {
      organizationId: fixture.organizationId,
      verifiedUserId: transferTarget,
      membershipId: fixture.membershipId,
      expectedVersion: "2",
      reason: "Former owner departed",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    await expect(
      pendingInvitations(userPool, {
        organizationId: fixture.organizationId,
        verifiedUserId: transferTarget,
      }),
    ).resolves.toEqual([]);
  });
});
