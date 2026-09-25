import "server-only";

import type { Pool } from "pg";

import { withTransactionContext } from "../db/transaction-context";
import type {
  CatalogItemKind,
  CatalogItemRow,
  CatalogItemStatus,
} from "./catalog-commands";

export type CatalogListItem = Readonly<{
  id: string;
  organizationId: string;
  version: string;
  code: string;
  name: string;
  kind: CatalogItemKind;
  unit: string;
  quantityScale: number;
  defaultUnitPriceMinor: string | null;
  currency: string;
  status: CatalogItemStatus;
  templateVersion: number;
  createdAt: string;
  updatedAt: string;
}>;

export type ActiveCatalogFilter = Readonly<{
  organizationId: string;
  verifiedUserId: string;
  kind?: CatalogItemKind;
  searchPrefix?: string;
  limit?: number;
  offset?: number;
}>;

export async function activeCatalog(
  pool: Pool,
  filter: ActiveCatalogFilter,
): Promise<CatalogListItem[]> {
  const limit = Math.max(1, Math.min(filter.limit ?? 50, 100));
  const offset = Math.max(0, filter.offset ?? 0);

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: filter.organizationId,
      userId: filter.verifiedUserId,
      commandName: "ActiveCatalog",
    },
    async (client) => {
      const conditions: string[] = [
        "organization_id = app_private.context_org()",
        "status = 'ACTIVE'",
      ];
      const params: (string | number)[] = [];

      if (filter.kind) {
        params.push(filter.kind);
        conditions.push(`kind = $${params.length}`);
      }

      if (filter.searchPrefix && filter.searchPrefix.trim() !== "") {
        params.push(`${filter.searchPrefix.trim().toLowerCase()}%`);
        conditions.push(`lower(name) LIKE $${params.length}`);
      }

      params.push(limit);
      const limitParamIdx = params.length;
      params.push(offset);
      const offsetParamIdx = params.length;

      const result = await client.query<CatalogItemRow>(
        `SELECT id, organization_id, version, code, name, kind, unit,
                quantity_scale, default_unit_price_minor, currency, status,
                template_version, created_at, updated_at
         FROM app.catalog_items
         WHERE ${conditions.join(" AND ")}
         ORDER BY lower(name) ASC, id ASC
         LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
        params,
      );

      return result.rows.map((row) => ({
        id: row.id,
        organizationId: row.organization_id,
        version: row.version,
        code: row.code,
        name: row.name,
        kind: row.kind,
        unit: row.unit,
        quantityScale: row.quantity_scale,
        defaultUnitPriceMinor: row.default_unit_price_minor,
        currency: row.currency,
        status: row.status,
        templateVersion: row.template_version,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      }));
    },
  );
}

export async function catalogItemById(
  pool: Pool,
  params: {
    organizationId: string;
    verifiedUserId: string;
    itemId: string;
  },
): Promise<
  | (CatalogListItem & {
      templateConfig: Record<string, unknown>;
    })
  | null
> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: params.organizationId,
      userId: params.verifiedUserId,
      commandName: "ActiveCatalog",
    },
    async (client) => {
      const result = await client.query<CatalogItemRow>(
        `SELECT id, organization_id, version, code, name, kind, unit,
                quantity_scale, default_unit_price_minor, currency, status,
                template_version, template_config, created_at, updated_at
         FROM app.catalog_items
         WHERE organization_id = app_private.context_org()
           AND id = $1`,
        [params.itemId],
      );

      const row = result.rows[0];
      if (!row) return null;

      return {
        id: row.id,
        organizationId: row.organization_id,
        version: row.version,
        code: row.code,
        name: row.name,
        kind: row.kind,
        unit: row.unit,
        quantityScale: row.quantity_scale,
        defaultUnitPriceMinor: row.default_unit_price_minor,
        currency: row.currency,
        status: row.status,
        templateVersion: row.template_version,
        templateConfig: row.template_config,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      };
    },
  );
}

export async function catalogTemplate(
  pool: Pool,
  params: {
    organizationId: string;
    verifiedUserId: string;
    itemId: string;
  },
): Promise<{
  itemId: string;
  templateVersion: number;
  templateConfig: Record<string, unknown>;
} | null> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: params.organizationId,
      userId: params.verifiedUserId,
      commandName: "CatalogTemplate",
    },
    async (client) => {
      const result = await client.query<{
        id: string;
        template_version: number;
        template_config: Record<string, unknown>;
      }>(
        `SELECT id, template_version, template_config
         FROM app.catalog_items
         WHERE organization_id = app_private.context_org()
           AND id = $1`,
        [params.itemId],
      );

      const row = result.rows[0];
      if (!row) return null;

      return {
        itemId: row.id,
        templateVersion: row.template_version,
        templateConfig: row.template_config,
      };
    },
  );
}
