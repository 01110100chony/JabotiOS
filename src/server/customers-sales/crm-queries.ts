import "server-only";

import type { Pool } from "pg";

import { withTransactionContext } from "../db/transaction-context";
import type {
  CustomerKind,
  CustomerStatus,
  EntityStatus,
} from "./crm-commands";

export type TenantQueryContext = Readonly<{
  organizationId: string;
  verifiedUserId: string;
}>;

export type CustomerSummaryView = Readonly<{
  id: string;
  display_name: string;
  kind: CustomerKind;
  email: string | null;
  phone: string | null;
  document_number: string | null;
  status: CustomerStatus;
  version: string;
  created_at: Date;
  updated_at: Date;
}>;

export type CustomerDetailView = CustomerSummaryView &
  Readonly<{
    anonymized_at: Date | null;
  }>;

export type ContactView = Readonly<{
  id: string;
  customer_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  operational_visible: boolean;
  status: EntityStatus;
  version: string;
  created_at: Date;
  updated_at: Date;
}>;

export type ServiceLocationView = Readonly<{
  id: string;
  customer_id: string;
  label: string;
  address_line: string;
  city: string;
  region: string;
  postal_code: string | null;
  instructions: string | null;
  status: EntityStatus;
  version: string;
  created_at: Date;
  updated_at: Date;
}>;

export type AssignedCustomerContextView = Readonly<{
  id: string;
  display_name: string;
  kind: CustomerKind;
}>;

export type AssignedOperationalContactView = Readonly<{
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
}>;

export type AssignedLocationView = Readonly<{
  id: string;
  label: string;
  address_line: string;
  city: string;
  region: string;
  postal_code: string | null;
  instructions: string | null;
}>;

export type CustomerSearchParams = Readonly<{
  prefix?: string;
  status?: CustomerStatus;
  limit?: number;
  offset?: number;
}>;

export async function customerSearch(
  pool: Pool,
  context: TenantQueryContext,
  params: CustomerSearchParams = {},
): Promise<
  Readonly<{ items: ReadonlyArray<CustomerSummaryView>; total: number }>
> {
  const limit = Math.max(1, Math.min(params.limit ?? 50, 100));
  const offset = Math.max(0, params.offset ?? 0);
  const prefix = params.prefix ? params.prefix.trim().toLowerCase() : null;
  const status = params.status ?? null;

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "CustomerSearch",
    },
    async (client) => {
      const whereConditions: string[] = [
        "organization_id = app_private.context_org()",
      ];
      const values: unknown[] = [];

      if (prefix) {
        values.push(`${prefix}%`);
        whereConditions.push(`lower(display_name) LIKE $${values.length}`);
      }

      if (status) {
        values.push(status);
        whereConditions.push(`status = $${values.length}`);
      }

      const whereClause = whereConditions.join(" AND ");

      const countResult = await client.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM app.customers WHERE ${whereClause}`,
        values,
      );
      const total = parseInt(countResult.rows[0]?.total ?? "0", 10);

      values.push(limit);
      const limitParamIndex = values.length;
      values.push(offset);
      const offsetParamIndex = values.length;

      const itemsResult = await client.query<CustomerSummaryView>(
        `SELECT id, display_name, kind, email, phone, document_number,
                status, version, created_at, updated_at
         FROM app.customers
         WHERE ${whereClause}
         ORDER BY lower(display_name), id
         LIMIT $${limitParamIndex} OFFSET $${offsetParamIndex}`,
        values,
      );

      return {
        items: itemsResult.rows,
        total,
      };
    },
  );
}

export async function customerHistory(
  pool: Pool,
  context: TenantQueryContext,
  customerId: string,
): Promise<CustomerDetailView | undefined> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "CustomerHistory",
    },
    async (client) => {
      const result = await client.query<CustomerDetailView>(
        `SELECT id, display_name, kind, email, phone, document_number,
                status, version, anonymized_at, created_at, updated_at
         FROM app.customers
         WHERE id = $1 AND organization_id = app_private.context_org()`,
        [customerId],
      );
      return result.rows[0];
    },
  );
}

export async function customerContacts(
  pool: Pool,
  context: TenantQueryContext,
  customerId: string,
  status?: EntityStatus,
): Promise<ReadonlyArray<ContactView>> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "CustomerContacts",
    },
    async (client) => {
      const conditions = [
        "customer_id = $1",
        "organization_id = app_private.context_org()",
      ];
      const values: unknown[] = [customerId];

      if (status) {
        values.push(status);
        conditions.push(`status = $${values.length}`);
      }

      const result = await client.query<ContactView>(
        `SELECT id, customer_id, name, email, phone, operational_visible,
                status, version, created_at, updated_at
         FROM app.contacts
         WHERE ${conditions.join(" AND ")}
         ORDER BY name, id`,
        values,
      );
      return result.rows;
    },
  );
}

export async function customerLocations(
  pool: Pool,
  context: TenantQueryContext,
  customerId: string,
  status?: EntityStatus,
): Promise<ReadonlyArray<ServiceLocationView>> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "CustomerLocations",
    },
    async (client) => {
      const conditions = [
        "customer_id = $1",
        "organization_id = app_private.context_org()",
      ];
      const values: unknown[] = [customerId];

      if (status) {
        values.push(status);
        conditions.push(`status = $${values.length}`);
      }

      const result = await client.query<ServiceLocationView>(
        `SELECT id, customer_id, label, address_line, city, region,
                postal_code, instructions, status, version, created_at, updated_at
         FROM app.service_locations
         WHERE ${conditions.join(" AND ")}
         ORDER BY label, id`,
        values,
      );
      return result.rows;
    },
  );
}

export async function assignedCustomerContext(
  pool: Pool,
  context: TenantQueryContext,
  customerId: string,
): Promise<AssignedCustomerContextView | undefined> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "AssignedCustomerContext",
    },
    async (client) => {
      const result = await client.query<AssignedCustomerContextView>(
        `SELECT id, display_name, kind
         FROM app.customers
         WHERE id = $1 AND organization_id = app_private.context_org()`,
        [customerId],
      );
      return result.rows[0];
    },
  );
}

export async function assignedOperationalContacts(
  pool: Pool,
  context: TenantQueryContext,
  customerId: string,
): Promise<ReadonlyArray<AssignedOperationalContactView>> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "AssignedOperationalContacts",
    },
    async (client) => {
      const result = await client.query<AssignedOperationalContactView>(
        `SELECT id, name, phone, email
         FROM app.contacts
         WHERE customer_id = $1
           AND operational_visible = true
           AND status = 'ACTIVE'
           AND organization_id = app_private.context_org()
         ORDER BY name, id`,
        [customerId],
      );
      return result.rows;
    },
  );
}

export async function assignedLocation(
  pool: Pool,
  context: TenantQueryContext,
  locationId: string,
): Promise<AssignedLocationView | undefined> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: context.organizationId,
      userId: context.verifiedUserId,
      commandName: "AssignedLocation",
    },
    async (client) => {
      const result = await client.query<AssignedLocationView>(
        `SELECT id, label, address_line, city, region, postal_code, instructions
         FROM app.service_locations
         WHERE id = $1 AND organization_id = app_private.context_org()`,
        [locationId],
      );
      return result.rows[0];
    },
  );
}
