import "server-only";

import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";
import {
  CURRENCY_BRL,
  resolveUnitScale,
  validateMoneyMinor,
} from "../finance/money";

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

export type CatalogItemKind = "SERVICE" | "MATERIAL";
export type CatalogItemStatus = "ACTIVE" | "ARCHIVED";

export type CatalogItemRow = Readonly<{
  id: string;
  organization_id: string;
  version: string;
  code: string;
  name: string;
  kind: CatalogItemKind;
  unit: string;
  quantity_scale: number;
  default_unit_price_minor: string | null;
  currency: string;
  status: CatalogItemStatus;
  template_version: number;
  template_config: Record<string, unknown>;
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

export type CreateCatalogItemInput = TenantCommand &
  Readonly<{
    code: string;
    name: string;
    kind: CatalogItemKind;
    unit: string;
    quantityScale: number;
    defaultUnitPriceMinor?: bigint | null;
    templateConfig?: Record<string, unknown> | null;
  }>;

export type UpdateCatalogItemInput = TenantCommand &
  Readonly<{
    itemId: string;
    expectedVersion: string;
    name: string;
    kind: CatalogItemKind;
    unit: string;
    quantityScale: number;
    defaultUnitPriceMinor?: bigint | null;
    templateConfig?: Record<string, unknown> | null;
  }>;

export type ArchiveCatalogItemInput = TenantCommand &
  Readonly<{
    itemId: string;
    expectedVersion: string;
  }>;

// ============================================================================
// Normalizers and Validators
// ============================================================================

function normalizeCode(code: string): string {
  const trimmed = code.trim();
  if (trimmed.length < 1 || trimmed.length > 64) {
    throw new DomainCommandError("INVALID_CATALOG_CODE");
  }
  return trimmed;
}

function normalizeName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 200) {
    throw new DomainCommandError("INVALID_CATALOG_NAME");
  }
  return trimmed;
}

function validateKind(kind: string): CatalogItemKind {
  if (kind !== "SERVICE" && kind !== "MATERIAL") {
    throw new DomainCommandError("INVALID_CATALOG_KIND");
  }
  return kind;
}

function normalizeUnit(unit: string): string {
  const trimmed = unit.trim();
  if (trimmed.length < 1 || trimmed.length > 32) {
    throw new DomainCommandError("INVALID_CATALOG_UNIT");
  }
  return trimmed;
}

function validateQuantityScale(unit: string, scale: number): number {
  try {
    return resolveUnitScale(unit, scale);
  } catch {
    throw new DomainCommandError("INVALID_QUANTITY_SCALE");
  }
}

function normalizePrice(price?: bigint | null): bigint | null {
  if (price === undefined || price === null) return null;
  return validateMoneyMinor(price, CURRENCY_BRL);
}

function normalizeConfig(
  config?: Record<string, unknown> | null,
  required = false,
): Record<string, unknown> | undefined {
  if (config === undefined) {
    return required ? {} : undefined;
  }
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    throw new DomainCommandError("INVALID_TEMPLATE_CONFIG");
  }
  return config;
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

async function lockedCatalogItem(
  client: PoolClient,
  itemId: string,
): Promise<CatalogItemRow> {
  const result = await client.query<CatalogItemRow>(
    `SELECT id, organization_id, version, code, name, kind, unit,
            quantity_scale, default_unit_price_minor, currency, status,
            template_version, template_config, created_at, updated_at
     FROM app.catalog_items
     WHERE id = $1
     FOR UPDATE`,
    [itemId],
  );
  const item = result.rows[0];
  if (!item) throw new DomainCommandError("CATALOG_ITEM_NOT_FOUND");
  return item;
}

// ============================================================================
// Catalog Commands
// ============================================================================

export async function createCatalogItem(
  pool: Pool,
  input: CreateCatalogItemInput,
): Promise<EntityCommandResult> {
  const code = normalizeCode(input.code);
  const name = normalizeName(input.name);
  const kind = validateKind(input.kind);
  const unit = normalizeUnit(input.unit);
  const quantityScale = validateQuantityScale(unit, input.quantityScale);
  const defaultUnitPriceMinor = normalizePrice(input.defaultUnitPriceMinor);
  const templateConfig = normalizeConfig(input.templateConfig, true)!;

  const requestHash = hashCommandRequest({
    code,
    name,
    kind,
    unit,
    quantityScale,
    defaultUnitPriceMinor: defaultUnitPriceMinor?.toString() ?? null,
    templateConfig,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "CreateCatalogItem",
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

      const itemId = randomUUID();
      const insertResult = await client.query<CatalogItemRow>(
        `INSERT INTO app.catalog_items (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          code, name, kind, unit, quantity_scale, default_unit_price_minor,
          currency, status, template_version, template_config
        ) VALUES (
          $1, $2, 'USER_ENTRY', $3, $4, $5, $6, $7, $8, $9, $10,
          $11, 'ACTIVE', 1, $12
        )
        RETURNING id, organization_id, version, code, name, kind, unit,
                  quantity_scale, default_unit_price_minor, currency, status,
                  template_version, template_config, created_at, updated_at`,
        [
          itemId,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          code,
          name,
          kind,
          unit,
          quantityScale,
          defaultUnitPriceMinor === null
            ? null
            : defaultUnitPriceMinor.toString(),
          CURRENCY_BRL,
          JSON.stringify(templateConfig),
        ],
      );
      const created = insertResult.rows[0];
      if (!created) {
        throw new DomainCommandError("CATALOG_ITEM_CREATION_FAILED");
      }

      await appendAudit(
        client,
        input,
        "catalog_item",
        itemId,
        "catalog_item.create",
        null,
        {
          id: created.id,
          code: created.code,
          name: created.name,
          kind: created.kind,
          unit: created.unit,
          quantityScale: created.quantity_scale,
          defaultUnitPriceMinor: created.default_unit_price_minor,
          currency: created.currency,
          status: created.status,
          templateVersion: created.template_version,
        },
        null,
      );

      await recordResult(client, input, requestHash, "catalog_item", [itemId]);

      return {
        organizationId: input.organizationId,
        entityId: itemId,
        replayed: false,
      };
    },
  );
}

export async function updateCatalogItem(
  pool: Pool,
  input: UpdateCatalogItemInput,
): Promise<EntityCommandResult> {
  const itemId = normalizeOptionalId(input.itemId);
  if (!itemId) throw new DomainCommandError("INVALID_ITEM_ID");
  const name = normalizeName(input.name);
  const kind = validateKind(input.kind);
  const unit = normalizeUnit(input.unit);
  const quantityScale = validateQuantityScale(unit, input.quantityScale);
  const defaultUnitPriceMinor = normalizePrice(input.defaultUnitPriceMinor);
  const templateConfig = normalizeConfig(input.templateConfig);

  const requestHash = hashCommandRequest({
    itemId,
    expectedVersion: input.expectedVersion,
    name,
    kind,
    unit,
    quantityScale,
    defaultUnitPriceMinor: defaultUnitPriceMinor?.toString() ?? null,
    templateConfig: templateConfig ?? null,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "UpdateCatalogItem",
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
      const item = await lockedCatalogItem(client, itemId);

      if (item.version !== input.expectedVersion) {
        throw new DomainCommandError("STALE_VERSION");
      }

      if (item.status !== "ACTIVE") {
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      }

      const updateResult = await client.query<CatalogItemRow>(
        `UPDATE app.catalog_items
         SET name = $1,
             kind = $2,
             unit = $3,
             quantity_scale = $4,
             default_unit_price_minor = $5,
             template_version = template_version + 1,
             template_config = $6,
             version = version + 1
         WHERE id = $7
         RETURNING id, organization_id, version, code, name, kind, unit,
                   quantity_scale, default_unit_price_minor, currency, status,
                   template_version, template_config, created_at, updated_at`,
        [
          name,
          kind,
          unit,
          quantityScale,
          defaultUnitPriceMinor === null
            ? null
            : defaultUnitPriceMinor.toString(),
          JSON.stringify(templateConfig ?? item.template_config),
          itemId,
        ],
      );
      const updated = updateResult.rows[0];
      if (!updated) {
        throw new DomainCommandError("CATALOG_ITEM_UPDATE_FAILED");
      }

      await appendAudit(
        client,
        input,
        "catalog_item",
        itemId,
        "catalog_item.update",
        {
          name: item.name,
          kind: item.kind,
          unit: item.unit,
          quantityScale: item.quantity_scale,
          defaultUnitPriceMinor: item.default_unit_price_minor,
          templateVersion: item.template_version,
          version: item.version,
        },
        {
          name: updated.name,
          kind: updated.kind,
          unit: updated.unit,
          quantityScale: updated.quantity_scale,
          defaultUnitPriceMinor: updated.default_unit_price_minor,
          templateVersion: updated.template_version,
          version: updated.version,
        },
        null,
      );

      await recordResult(client, input, requestHash, "catalog_item", [itemId]);

      return {
        organizationId: input.organizationId,
        entityId: itemId,
        replayed: false,
      };
    },
  );
}

export async function archiveCatalogItem(
  pool: Pool,
  input: ArchiveCatalogItemInput,
): Promise<EntityCommandResult> {
  const itemId = normalizeOptionalId(input.itemId);
  if (!itemId) throw new DomainCommandError("INVALID_ITEM_ID");

  const requestHash = hashCommandRequest({
    itemId,
    expectedVersion: input.expectedVersion,
  });

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "ArchiveCatalogItem",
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
      const item = await lockedCatalogItem(client, itemId);

      if (item.version !== input.expectedVersion) {
        throw new DomainCommandError("STALE_VERSION");
      }

      if (item.status === "ARCHIVED") {
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      }

      const updateResult = await client.query<CatalogItemRow>(
        `UPDATE app.catalog_items
         SET status = 'ARCHIVED',
             version = version + 1
         WHERE id = $1
         RETURNING id, organization_id, version, code, name, kind, unit,
                   quantity_scale, default_unit_price_minor, currency, status,
                   template_version, template_config, created_at, updated_at`,
        [itemId],
      );
      const updated = updateResult.rows[0];
      if (!updated) {
        throw new DomainCommandError("CATALOG_ITEM_UPDATE_FAILED");
      }

      await appendAudit(
        client,
        input,
        "catalog_item",
        itemId,
        "catalog_item.archive",
        {
          status: item.status,
          version: item.version,
        },
        {
          status: updated.status,
          version: updated.version,
        },
        null,
      );

      await recordResult(client, input, requestHash, "catalog_item", [itemId]);

      return {
        organizationId: input.organizationId,
        entityId: itemId,
        replayed: false,
      };
    },
  );
}
