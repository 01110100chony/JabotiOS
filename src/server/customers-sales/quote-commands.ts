import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";
import {
  parseMoneyMinor,
  validateQuantity,
  calculateLineSubtotal,
  calculateLineNet,
  validateMoneyMinor,
} from "../finance/money";
export type QuoteStatus =
  "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "SUPERSEDED" | "CANCELLED";
export type QuoteIdentity = Readonly<{
  organizationId: string;
  verifiedUserId: string;
  clientOperationId: string;
  correlationId: string;
}>;
export type QuoteCommandResult = Readonly<{
  organizationId: string;
  entityId: string;
  seriesId: string;
  quoteId: string;
  replayed: boolean;
}>;
type Command =
  | "CreateQuoteSeries"
  | "CreateQuoteRevision"
  | "EditDraftQuote"
  | "AddQuoteItem"
  | "EditQuoteItem"
  | "RemoveDraftQuoteItem"
  | "IssueQuoteCapability"
  | "RevokeCapability"
  | "ConvertRequest";
type Effects = {
  entityId: string;
  seriesId: string;
  quoteId: string;
  auditKind: string;
  auditId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
  reason?: string;
};
export type SeriesRow = {
  id: string;
  organization_id: string;
  customer_id: string;
  service_request_id: string | null;
  public_number: string;
  version: string;
};
export type QuoteRow = {
  id: string;
  organization_id: string;
  series_id: string;
  version: string;
  revision_no: number;
  supersedes_id: string | null;
  status: QuoteStatus;
  currency: "BRL";
  total_minor: string;
  terms: string;
  customer_name_snapshot: string;
  customer_document_snapshot: string | null;
  customer_address_snapshot: string | null;
  template_version: string;
  valid_until: Date | null;
};
const quoteColumns =
  "id,organization_id,series_id,version,revision_no,supersedes_id,status,currency,total_minor,terms,customer_name_snapshot,customer_document_snapshot,customer_address_snapshot,template_version,valid_until";
function uuid(value: string): string {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      value,
    )
  )
    throw new DomainCommandError("INVALID_ID_FORMAT");
  return value.toLowerCase();
}
function text(value: string, max: number, empty = false): string {
  const s = value.trim();
  if ((!empty && !s) || s.length > max)
    throw new DomainCommandError("INVALID_QUOTE_TEXT");
  return s;
}
function version(actual: string, expected: string): void {
  if (actual !== expected) throw new DomainCommandError("STALE_VERSION");
}
async function replay(
  client: PoolClient,
  input: QuoteIdentity,
  hash: Buffer,
): Promise<QuoteCommandResult | undefined> {
  const r = await client.query<{ request_hash: Buffer; result_ids: string[] }>(
    "SELECT request_hash,result_ids FROM app_private.lookup_command_result($1)",
    [input.clientOperationId],
  );
  const row = r.rows[0];
  if (!row) return undefined;
  if (!row.request_hash.equals(hash))
    throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
  const [entityId, seriesId, quoteId] = row.result_ids;
  if (!entityId || !seriesId || !quoteId)
    throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
  return {
    organizationId: input.organizationId,
    entityId,
    seriesId,
    quoteId,
    replayed: true,
  };
}
async function inQuoteCommand(
  pool: Pool,
  input: QuoteIdentity,
  command: Command,
  payload: Record<string, unknown>,
  work: (client: PoolClient) => Promise<Effects>,
): Promise<QuoteCommandResult> {
  const hash = hashCommandRequest(payload);
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: command,
    },
    async (client) => {
      await client.query("SELECT app_private.lock_organization()");
      const role = await client.query<{ role: string }>(
        "SELECT app_private.active_role() AS role",
      );
      if (!["OWNER", "MANAGER"].includes(role.rows[0]?.role ?? ""))
        throw new DomainCommandError("FORBIDDEN");
      const locked = await replay(client, input, hash);
      if (locked) return locked;
      const effect = await work(client);
      const policy = await client.query<{ id: string }>(
        "SELECT id FROM app.retention_policies WHERE data_class='AUDIT' ORDER BY policy_version DESC LIMIT 1",
      );
      if (!policy.rows[0])
        throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
      await client.query(
        "SELECT app_private.append_audit($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10)",
        [
          randomUUID(),
          effect.auditKind,
          effect.auditId,
          `quote.${command}`,
          effect.before === null ? null : JSON.stringify(effect.before),
          JSON.stringify(effect.after),
          effect.reason ?? null,
          policy.rows[0].id,
          input.correlationId,
          input.clientOperationId,
        ],
      );
      await client.query(
        "SELECT app_private.record_command_result($1,$2,$3,$4,$5::uuid[],$6)",
        [
          randomUUID(),
          input.clientOperationId,
          hash,
          effect.auditKind,
          [effect.entityId, effect.seriesId, effect.quoteId],
          input.correlationId,
        ],
      );
      return {
        organizationId: input.organizationId,
        entityId: effect.entityId,
        seriesId: effect.seriesId,
        quoteId: effect.quoteId,
        replayed: false,
      };
    },
  );
}
async function lockSeries(client: PoolClient, id: string): Promise<SeriesRow> {
  const r = await client.query<SeriesRow>(
    "SELECT id,organization_id,customer_id,service_request_id,public_number,version FROM app.quote_series WHERE id=$1 FOR UPDATE",
    [uuid(id)],
  );
  const row = r.rows[0];
  if (!row) throw new DomainCommandError("QUOTE_NOT_FOUND");
  return row;
}
async function draft(
  client: PoolClient,
  id: string,
  expectedVersion: string,
): Promise<QuoteRow> {
  const locator = await client.query<{ series_id: string }>(
    "SELECT series_id FROM app.quotes WHERE id=$1",
    [uuid(id)],
  );
  const seriesId = locator.rows[0]?.series_id;
  if (!seriesId) throw new DomainCommandError("QUOTE_NOT_FOUND");
  await lockSeries(client, seriesId);
  const r = await client.query<QuoteRow>(
    `SELECT ${quoteColumns} FROM app.quotes WHERE id=$1 FOR UPDATE`,
    [id],
  );
  const row = r.rows[0];
  if (!row || row.status !== "DRAFT")
    throw new DomainCommandError("QUOTE_NOT_DRAFT");
  version(row.version, expectedVersion);
  return row;
}
async function customer(client: PoolClient, id: string) {
  const r = await client.query<{
    display_name: string;
    document_number: string | null;
    status: string;
  }>(
    "SELECT display_name,document_number,status FROM app.customers WHERE id=$1",
    [uuid(id)],
  );
  const row = r.rows[0];
  if (!row || row.status !== "ACTIVE")
    throw new DomainCommandError("CUSTOMER_NOT_FOUND");
  return row;
}
async function insertSeries(
  client: PoolClient,
  input: QuoteIdentity,
  customerId: string,
  templateVersion: string,
  terms: string,
  requestId: string | null,
): Promise<{ seriesId: string; quoteId: string; publicNumber: string }> {
  const c = await customer(client, customerId),
    seriesId = randomUUID(),
    quoteId = randomUUID();
  // NUM-001: opaque UUID authority; nonsequential tenant-unique display label, no counter table.
  const publicNumber = `ORC-${new Date().getUTCFullYear()}-${seriesId.replaceAll("-", "").slice(0, 16).toUpperCase()}`;
  await client.query(
    `INSERT INTO app.quote_series(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,service_request_id,public_number) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7)`,
    [
      seriesId,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      customerId,
      requestId,
      publicNumber,
    ],
  );
  await client.query(
    `INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,status,currency,total_minor,terms,customer_name_snapshot,customer_document_snapshot,template_version) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,1,'DRAFT','BRL',0,$6,$7,$8,$9)`,
    [
      quoteId,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      seriesId,
      terms,
      c.display_name,
      c.document_number,
      templateVersion,
    ],
  );
  return { seriesId, quoteId, publicNumber };
}
export async function createQuoteSeries(
  pool: Pool,
  input: QuoteIdentity & {
    customerId: string;
    templateVersion: string;
    terms?: string;
  },
): Promise<QuoteCommandResult> {
  const payload = {
    customerId: uuid(input.customerId),
    templateVersion: text(input.templateVersion, 200),
    terms: text(input.terms ?? "", 10000, true),
  };
  return inQuoteCommand(
    pool,
    input,
    "CreateQuoteSeries",
    payload,
    async (client) => {
      const made = await insertSeries(
        client,
        input,
        payload.customerId,
        payload.templateVersion,
        payload.terms,
        null,
      );
      return {
        ...made,
        entityId: made.seriesId,
        auditKind: "quote_series",
        auditId: made.seriesId,
        before: null,
        after: { ...made, customerId: payload.customerId, revisionNo: 1 },
      };
    },
  );
}
export async function createQuoteRevision(
  pool: Pool,
  input: QuoteIdentity & { seriesId: string; expectedVersion: string },
): Promise<QuoteCommandResult> {
  const payload = {
    seriesId: uuid(input.seriesId),
    expectedVersion: input.expectedVersion,
  };
  return inQuoteCommand(
    pool,
    input,
    "CreateQuoteRevision",
    payload,
    async (client) => {
      const series = await lockSeries(client, payload.seriesId);
      version(series.version, input.expectedVersion);
      const result = await client.query<QuoteRow>(
        `SELECT ${quoteColumns} FROM app.quotes WHERE series_id=$1 ORDER BY revision_no DESC LIMIT 1`,
        [series.id],
      );
      const prior = result.rows[0];
      if (!prior) throw new DomainCommandError("QUOTE_NOT_FOUND");
      const quoteId = randomUUID();
      await client.query(
        `INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,supersedes_id,status,currency,total_minor,terms,customer_name_snapshot,customer_document_snapshot,customer_address_snapshot,template_version)
   VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,'DRAFT','BRL',$8,$9,$10,$11,$12,$13)`,
        [
          quoteId,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          series.id,
          prior.revision_no + 1,
          prior.id,
          prior.total_minor,
          prior.terms,
          prior.customer_name_snapshot,
          prior.customer_document_snapshot,
          prior.customer_address_snapshot,
          prior.template_version,
        ],
      );
      await client.query(
        `INSERT INTO app.quote_items(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,position,catalog_item_id,description,unit,quantity_scale,quantity,unit_price_minor,discount_minor,line_total_minor,currency)
   SELECT gen_random_uuid(),organization_id,'USER_ENTRY',$1,$2,$3,position,catalog_item_id,description,unit,quantity_scale,quantity,unit_price_minor,discount_minor,line_total_minor,currency FROM app.quote_items WHERE quote_id=$4`,
        [input.correlationId, input.clientOperationId, quoteId, prior.id],
      );
      await client.query(
        "UPDATE app.quote_series SET version=version+1 WHERE id=$1",
        [series.id],
      );
      return {
        entityId: quoteId,
        seriesId: series.id,
        quoteId,
        auditKind: "quote",
        auditId: quoteId,
        before: null,
        after: {
          seriesId: series.id,
          revisionNo: prior.revision_no + 1,
          supersedesId: prior.id,
          totalMinor: prior.total_minor,
        },
      };
    },
  );
}
export async function editDraftQuote(
  pool: Pool,
  input: QuoteIdentity & {
    quoteId: string;
    expectedVersion: string;
    terms: string;
    customerNameSnapshot: string;
    customerDocumentSnapshot?: string | null;
    customerAddressSnapshot?: string | null;
    templateVersion: string;
    validUntil?: string | null;
  },
): Promise<QuoteCommandResult> {
  const until =
    input.validUntil === undefined || input.validUntil === null
      ? null
      : new Date(input.validUntil);
  if (until && !Number.isFinite(until.getTime()))
    throw new DomainCommandError("INVALID_QUOTE_EXPIRY");
  const payload = {
    quoteId: uuid(input.quoteId),
    expectedVersion: input.expectedVersion,
    terms: text(input.terms, 10000, true),
    customerNameSnapshot: text(input.customerNameSnapshot, 200),
    customerDocumentSnapshot:
      input.customerDocumentSnapshot === undefined ||
      input.customerDocumentSnapshot === null
        ? null
        : text(input.customerDocumentSnapshot, 512),
    customerAddressSnapshot:
      input.customerAddressSnapshot === undefined ||
      input.customerAddressSnapshot === null
        ? null
        : text(input.customerAddressSnapshot, 10000),
    templateVersion: text(input.templateVersion, 200),
    validUntil: until?.toISOString() ?? null,
  };
  return inQuoteCommand(
    pool,
    input,
    "EditDraftQuote",
    payload,
    async (client) => {
      const q = await draft(client, payload.quoteId, input.expectedVersion);
      await client.query(
        "UPDATE app.quotes SET terms=$2,customer_name_snapshot=$3,customer_document_snapshot=$4,customer_address_snapshot=$5,template_version=$6,valid_until=$7,version=version+1 WHERE id=$1",
        [
          q.id,
          payload.terms,
          payload.customerNameSnapshot,
          payload.customerDocumentSnapshot,
          payload.customerAddressSnapshot,
          payload.templateVersion,
          payload.validUntil,
        ],
      );
      return {
        entityId: q.id,
        seriesId: q.series_id,
        quoteId: q.id,
        auditKind: "quote",
        auditId: q.id,
        before: { version: q.version },
        after: { version: (BigInt(q.version) + 1n).toString() },
      };
    },
  );
}
export type QuoteItemInput = Readonly<{
  position: number;
  catalogItemId?: string | null;
  description: string;
  unit: string;
  quantityScale: number;
  quantity: string;
  unitPriceMinor: string | bigint;
  discountMinor: string | bigint;
}>;
function itemPayload(input: QuoteItemInput) {
  if (
    !Number.isSafeInteger(input.position) ||
    input.position < 1 ||
    input.position > 2147483647
  )
    throw new DomainCommandError("INVALID_QUOTE_POSITION");
  if (
    !["string", "bigint"].includes(typeof input.unitPriceMinor) ||
    !["string", "bigint"].includes(typeof input.discountMinor)
  )
    throw new DomainCommandError("INVALID_MONEY_REPRESENTATION");
  const quantity = validateQuantity(
    input.quantity,
    input.unit,
    input.quantityScale,
  );
  if (
    quantity.raw <= 0n ||
    quantity.raw * 10n ** BigInt(6 - quantity.scale) > 999999999999999999n
  )
    throw new DomainCommandError("INVALID_QUOTE_QUANTITY");
  const price = parseMoneyMinor(input.unitPriceMinor),
    discount = parseMoneyMinor(input.discountMinor),
    subtotal = calculateLineSubtotal({
      quantity: input.quantity,
      unit: quantity.unit,
      configuredScale: quantity.scale,
      unitPriceMinor: price,
    }),
    total = calculateLineNet({
      subtotalMinor: subtotal,
      discountMinor: discount,
    });
  return {
    position: input.position,
    catalogItemId: input.catalogItemId ? uuid(input.catalogItemId) : null,
    description: text(input.description, 10000),
    unit: text(quantity.unit, 200),
    quantityScale: quantity.scale,
    quantity: quantity.normalizedString,
    unitPriceMinor: price.toString(),
    discountMinor: discount.toString(),
    lineTotalMinor: total.toString(),
  };
}
async function activeCatalogReference(
  client: PoolClient,
  id: string | null,
): Promise<void> {
  if (!id) return;
  const r = await client.query<{ status: string }>(
    "SELECT status FROM app.catalog_items WHERE id=$1",
    [id],
  );
  if (r.rows[0]?.status !== "ACTIVE")
    throw new DomainCommandError("CATALOG_ITEM_NOT_FOUND");
}
async function updateTotal(
  client: PoolClient,
  quoteId: string,
): Promise<string> {
  const r = await client.query<{ total: string }>(
    "SELECT coalesce(sum(line_total_minor),0)::text AS total FROM app.quote_items WHERE quote_id=$1",
    [quoteId],
  );
  const total = validateMoneyMinor(BigInt(r.rows[0]?.total ?? "0")).toString();
  await client.query(
    "UPDATE app.quotes SET total_minor=$2,version=version+1 WHERE id=$1",
    [quoteId, total],
  );
  return total;
}
export async function addQuoteItem(
  pool: Pool,
  input: QuoteIdentity &
    QuoteItemInput & { quoteId: string; expectedVersion: string },
): Promise<QuoteCommandResult> {
  const line = itemPayload(input),
    payload = {
      ...line,
      quoteId: uuid(input.quoteId),
      expectedVersion: input.expectedVersion,
    };
  return inQuoteCommand(
    pool,
    input,
    "AddQuoteItem",
    payload,
    async (client) => {
      const q = await draft(client, payload.quoteId, input.expectedVersion);
      await activeCatalogReference(client, line.catalogItemId);
      const id = randomUUID();
      await client.query(
        `INSERT INTO app.quote_items(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,position,catalog_item_id,description,unit,quantity_scale,quantity,unit_price_minor,discount_minor,line_total_minor,currency) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'BRL')`,
        [
          id,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          q.id,
          line.position,
          line.catalogItemId,
          line.description,
          line.unit,
          line.quantityScale,
          line.quantity,
          line.unitPriceMinor,
          line.discountMinor,
          line.lineTotalMinor,
        ],
      );
      const total = await updateTotal(client, q.id);
      return {
        entityId: id,
        seriesId: q.series_id,
        quoteId: q.id,
        auditKind: "quote_item",
        auditId: id,
        before: null,
        after: {
          quoteId: q.id,
          lineTotalMinor: line.lineTotalMinor,
          totalMinor: total,
        },
      };
    },
  );
}
export async function editQuoteItem(
  pool: Pool,
  input: QuoteIdentity &
    QuoteItemInput & {
      quoteId: string;
      itemId: string;
      expectedVersion: string;
      expectedItemVersion: string;
    },
): Promise<QuoteCommandResult> {
  const line = itemPayload(input),
    payload = {
      ...line,
      quoteId: uuid(input.quoteId),
      itemId: uuid(input.itemId),
      expectedVersion: input.expectedVersion,
      expectedItemVersion: input.expectedItemVersion,
    };
  return inQuoteCommand(
    pool,
    input,
    "EditQuoteItem",
    payload,
    async (client) => {
      const q = await draft(client, payload.quoteId, input.expectedVersion);
      await activeCatalogReference(client, line.catalogItemId);
      const old = await client.query<{ version: string }>(
        "SELECT version FROM app.quote_items WHERE id=$1 AND quote_id=$2 FOR UPDATE",
        [payload.itemId, q.id],
      );
      if (!old.rows[0]) throw new DomainCommandError("QUOTE_ITEM_NOT_FOUND");
      version(old.rows[0].version, input.expectedItemVersion);
      await client.query(
        `UPDATE app.quote_items SET position=$2,catalog_item_id=$3,description=$4,unit=$5,quantity_scale=$6,quantity=$7,unit_price_minor=$8,discount_minor=$9,line_total_minor=$10,version=version+1 WHERE id=$1`,
        [
          payload.itemId,
          line.position,
          line.catalogItemId,
          line.description,
          line.unit,
          line.quantityScale,
          line.quantity,
          line.unitPriceMinor,
          line.discountMinor,
          line.lineTotalMinor,
        ],
      );
      const total = await updateTotal(client, q.id);
      return {
        entityId: payload.itemId,
        seriesId: q.series_id,
        quoteId: q.id,
        auditKind: "quote_item",
        auditId: payload.itemId,
        before: { version: old.rows[0].version },
        after: { lineTotalMinor: line.lineTotalMinor, totalMinor: total },
      };
    },
  );
}
export async function removeDraftQuoteItem(
  pool: Pool,
  input: QuoteIdentity & {
    quoteId: string;
    itemId: string;
    expectedVersion: string;
    expectedItemVersion: string;
  },
): Promise<QuoteCommandResult> {
  const payload = {
    quoteId: uuid(input.quoteId),
    itemId: uuid(input.itemId),
    expectedVersion: input.expectedVersion,
    expectedItemVersion: input.expectedItemVersion,
  };
  return inQuoteCommand(
    pool,
    input,
    "RemoveDraftQuoteItem",
    payload,
    async (client) => {
      const q = await draft(client, payload.quoteId, input.expectedVersion);
      const old = await client.query<{ version: string }>(
        "SELECT version FROM app.quote_items WHERE id=$1 AND quote_id=$2",
        [payload.itemId, q.id],
      );
      if (!old.rows[0]) throw new DomainCommandError("QUOTE_ITEM_NOT_FOUND");
      version(old.rows[0].version, input.expectedItemVersion);
      await client.query(
        "DELETE FROM app.quote_items WHERE id=$1 AND quote_id=$2",
        [payload.itemId, q.id],
      );
      const total = await updateTotal(client, q.id);
      return {
        entityId: payload.itemId,
        seriesId: q.series_id,
        quoteId: q.id,
        auditKind: "quote_item",
        auditId: payload.itemId,
        before: { version: old.rows[0].version },
        after: { removed: true, totalMinor: total },
      };
    },
  );
}
export function generateQuoteCapabilityToken(): string {
  return randomBytes(32).toString("base64url");
}
export function hashQuoteCapabilityToken(token: string): Buffer {
  if (!/^[A-Za-z0-9_-]{43}$/u.test(token))
    throw new DomainCommandError("INVALID_CAPABILITY_TOKEN");
  return createHash("sha256").update(token).digest();
}
export async function issueQuoteCapability(
  pool: Pool,
  input: QuoteIdentity & {
    quoteId: string;
    action: "VIEW_QUOTE" | "ACCEPT_QUOTE";
    expiresAt: string;
    token: string;
  },
): Promise<QuoteCommandResult> {
  const tokenHash = hashQuoteCapabilityToken(input.token),
    expires = new Date(input.expiresAt);
  if (
    !Number.isFinite(expires.getTime()) ||
    !["VIEW_QUOTE", "ACCEPT_QUOTE"].includes(input.action)
  )
    throw new DomainCommandError("INVALID_CAPABILITY");
  const payload = {
    quoteId: uuid(input.quoteId),
    action: input.action,
    expiresAt: expires.toISOString(),
    tokenHash: tokenHash.toString("hex"),
  };
  return inQuoteCommand(
    pool,
    input,
    "IssueQuoteCapability",
    payload,
    async (client) => {
      const quote = await client.query<{ series_id: string }>(
        "SELECT series_id FROM app.quotes WHERE id=$1",
        [payload.quoteId],
      );
      const seriesId = quote.rows[0]?.series_id;
      if (!seriesId) throw new DomainCommandError("QUOTE_NOT_FOUND");
      await lockSeries(client, seriesId);
      const time = await client.query<{ valid: boolean }>(
        "SELECT $1::timestamptz>clock_timestamp() AS valid",
        [payload.expiresAt],
      );
      if (!time.rows[0]?.valid)
        throw new DomainCommandError("CAPABILITY_EXPIRED");
      const id = randomUUID();
      await client.query(
        `INSERT INTO app.public_capabilities(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,token_hash,action,expires_at) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8)`,
        [
          id,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          payload.quoteId,
          tokenHash,
          payload.action,
          payload.expiresAt,
        ],
      );
      return {
        entityId: id,
        seriesId,
        quoteId: payload.quoteId,
        auditKind: "public_capability",
        auditId: id,
        before: null,
        after: {
          quoteId: payload.quoteId,
          action: payload.action,
          expiresAt: payload.expiresAt,
        },
      };
    },
  );
}
export async function revokeCapability(
  pool: Pool,
  input: QuoteIdentity & {
    capabilityId: string;
    expectedVersion: string;
    reason: string;
  },
): Promise<QuoteCommandResult> {
  const payload = {
    capabilityId: uuid(input.capabilityId),
    expectedVersion: input.expectedVersion,
    reason: text(input.reason, 10000),
  };
  return inQuoteCommand(
    pool,
    input,
    "RevokeCapability",
    payload,
    async (client) => {
      const locator = await client.query<{
        series_id: string;
        quote_id: string;
      }>(
        "SELECT q.series_id,c.quote_id FROM app.public_capabilities c JOIN app.quotes q ON q.organization_id=c.organization_id AND q.id=c.quote_id WHERE c.id=$1",
        [payload.capabilityId],
      );
      const located = locator.rows[0];
      if (!located) throw new DomainCommandError("CAPABILITY_NOT_FOUND");
      await lockSeries(client, located.series_id);
      const r = await client.query<{
        version: string;
        revoked_at: Date | null;
      }>(
        "SELECT version,revoked_at FROM app.public_capabilities WHERE id=$1 FOR UPDATE",
        [payload.capabilityId],
      );
      const cap = r.rows[0];
      if (!cap) throw new DomainCommandError("CAPABILITY_NOT_FOUND");
      version(cap.version, input.expectedVersion);
      if (cap.revoked_at) throw new DomainCommandError("CAPABILITY_REVOKED");
      await client.query(
        "UPDATE app.public_capabilities SET revoked_at=clock_timestamp(),version=version+1 WHERE id=$1",
        [payload.capabilityId],
      );
      return {
        entityId: payload.capabilityId,
        seriesId: located.series_id,
        quoteId: located.quote_id,
        auditKind: "public_capability",
        auditId: payload.capabilityId,
        before: { revoked: false },
        after: { revoked: true },
        reason: payload.reason,
      };
    },
  );
}
export async function convertRequest(
  pool: Pool,
  input: QuoteIdentity & {
    requestId: string;
    expectedVersion: string;
    customerId?: string;
    templateVersion: string;
    terms?: string;
  },
): Promise<QuoteCommandResult> {
  const payload = {
    requestId: uuid(input.requestId),
    expectedVersion: input.expectedVersion,
    customerId: input.customerId ? uuid(input.customerId) : null,
    templateVersion: text(input.templateVersion, 200),
    terms: text(input.terms ?? "", 10000, true),
  };
  return inQuoteCommand(
    pool,
    input,
    "ConvertRequest",
    payload,
    async (client) => {
      const r = await client.query<{
        status: string;
        version: string;
        customer_id: string | null;
        converted_series_id: string | null;
      }>(
        "SELECT status,version,customer_id,converted_series_id FROM app.service_requests WHERE id=$1 FOR UPDATE",
        [payload.requestId],
      );
      const req = r.rows[0];
      if (!req) throw new DomainCommandError("SERVICE_REQUEST_NOT_FOUND");
      if (
        payload.customerId &&
        req.customer_id &&
        payload.customerId !== req.customer_id
      )
        throw new DomainCommandError("CUSTOMER_MISMATCH");
      if (req.status === "CONVERTED" && req.converted_series_id) {
        const s = await lockSeries(client, req.converted_series_id);
        const q = await client.query<{ id: string }>(
          "SELECT id FROM app.quotes WHERE series_id=$1 ORDER BY revision_no LIMIT 1",
          [s.id],
        );
        const first = q.rows[0];
        if (!first) throw new DomainCommandError("QUOTE_NOT_FOUND");
        return {
          entityId: s.id,
          seriesId: s.id,
          quoteId: first.id,
          auditKind: "service_request",
          auditId: payload.requestId,
          before: { status: "CONVERTED" },
          after: { existingSeriesId: s.id },
        };
      }
      version(req.version, input.expectedVersion);
      if (req.status !== "QUALIFIED")
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      const customerId = req.customer_id ?? payload.customerId;
      if (!customerId) throw new DomainCommandError("CUSTOMER_REQUIRED");
      const made = await insertSeries(
        client,
        input,
        customerId,
        payload.templateVersion,
        payload.terms,
        payload.requestId,
      );
      await client.query(
        "UPDATE app.service_requests SET customer_id=$2,status='CONVERTED',converted_series_id=$3,converted_at=clock_timestamp(),version=version+1 WHERE id=$1",
        [payload.requestId, customerId, made.seriesId],
      );
      return {
        ...made,
        entityId: made.seriesId,
        auditKind: "service_request",
        auditId: payload.requestId,
        before: { status: req.status },
        after: {
          status: "CONVERTED",
          seriesId: made.seriesId,
          quoteId: made.quoteId,
        },
      };
    },
  );
}
