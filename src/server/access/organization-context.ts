import "server-only";

import type { Pool } from "pg";

import { withTransactionContext } from "../db/transaction-context";
import { myOrganizations } from "./organization-queries";

export type OrganizationRole = "OWNER" | "MANAGER" | "WORKER";

export type OrganizationChoice = Readonly<{
  id: string;
  name: string;
  slug: string;
  timezone: string;
  role: OrganizationRole;
}>;

export type OwnerOrganizationSettings = OrganizationChoice &
  Readonly<{
    currency: string;
    status: string;
    fieldEnabled: boolean;
    textileEnabled: boolean;
    planLabel: string;
    accessState: string;
    memberLimit: number;
    objectQuotaBytes: string;
    version: string;
  }>;

async function organizationChoice(
  pool: Pool,
  verifiedUserId: string,
  organizationId: string,
): Promise<OrganizationChoice | undefined> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId,
      userId: verifiedUserId,
      commandName: "CurrentOrganization",
    },
    async (client) =>
      (
        await client.query<{
          id: string;
          name: string;
          slug: string;
          timezone: string;
          role: OrganizationRole;
        }>(
          `SELECT organization.id, organization.name, organization.slug,
                  organization.timezone, app_private.active_role() AS role
           FROM app.organizations AS organization
           WHERE organization.id = app_private.context_org()
             AND app_private.active_role() IS NOT NULL`,
        )
      ).rows[0],
  );
}

export async function myOrganizationChoices(
  pool: Pool,
  verifiedUserId: string,
): Promise<readonly OrganizationChoice[]> {
  const memberships = await myOrganizations(pool, verifiedUserId);
  const choices: OrganizationChoice[] = [];
  for (const membership of memberships) {
    const choice = await organizationChoice(
      pool,
      verifiedUserId,
      membership.organization_id,
    );
    if (choice) choices.push(choice);
  }
  return choices;
}

export async function resolveOrganizationBySlug(
  pool: Pool,
  verifiedUserId: string,
  slug: string,
): Promise<OrganizationChoice | undefined> {
  const choices = await myOrganizationChoices(pool, verifiedUserId);
  return choices.find((choice) => choice.slug === slug);
}

export async function ownerOrganizationSettings(
  pool: Pool,
  verifiedUserId: string,
  organizationId: string,
): Promise<OwnerOrganizationSettings | undefined> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId,
      userId: verifiedUserId,
      commandName: "OrganizationSettings",
    },
    async (client) =>
      (
        await client.query<{
          id: string;
          name: string;
          slug: string;
          timezone: string;
          role: OrganizationRole;
          currency: string;
          status: string;
          field_enabled: boolean;
          textile_enabled: boolean;
          plan_label: string;
          access_state: string;
          member_limit: number;
          object_quota_bytes: string;
          version: string;
        }>(
          `SELECT organization.id, organization.name, organization.slug,
                  organization.timezone, app_private.active_role() AS role,
                  organization.currency, organization.status,
                  organization.field_enabled, organization.textile_enabled,
                  organization.plan_label, organization.access_state,
                  organization.member_limit, organization.object_quota_bytes,
                  organization.version
           FROM app.organizations AS organization
           WHERE organization.id = app_private.context_org()
             AND app_private.active_role() = 'OWNER'`,
        )
      ).rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        timezone: row.timezone,
        role: row.role,
        currency: row.currency,
        status: row.status,
        fieldEnabled: row.field_enabled,
        textileEnabled: row.textile_enabled,
        planLabel: row.plan_label,
        accessState: row.access_state,
        memberLimit: row.member_limit,
        objectQuotaBytes: row.object_quota_bytes,
        version: row.version,
      }))[0],
  );
}
