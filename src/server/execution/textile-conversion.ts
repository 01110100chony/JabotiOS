import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { parseQuoteSnapshot } from "../files/quote-pdf";
import { checkVersion } from "./field-commands";
import {
  insertProductionOrder,
  textileCommand,
  type TextileIdentity,
  type ProductionItemInput,
  type ProductionOperationInput,
} from "./textile-commands";
export async function convertRequestToTextile(
  pool: Pool,
  input: TextileIdentity & {
    requestId: string;
    expectedVersion: string;
    customerId?: string;
    title: string;
    dueDate: string;
    templateVersion: string;
    items: ProductionItemInput[];
    operations: ProductionOperationInput[];
  },
) {
  return textileCommand(
    pool,
    input,
    "ConvertRequest",
    {
      target: "TEXTILE",
      requestId: input.requestId,
      expectedVersion: input.expectedVersion,
      customerId: input.customerId ?? null,
      title: input.title,
      dueDate: input.dueDate,
      templateVersion: input.templateVersion,
      items: input.items,
      operations: input.operations,
    },
    async (c) => {
      const r = (
        await c.query<{
          id: string;
          version: string;
          status: string;
          customer_id: string | null;
          converted_job_id: string | null;
          converted_series_id: string | null;
          converted_order_id: string | null;
        }>(
          "SELECT id,version,status,customer_id,converted_job_id,converted_series_id,converted_order_id FROM app.service_requests WHERE id=$1 FOR UPDATE",
          [input.requestId],
        )
      ).rows[0];
      if (!r) throw new DomainCommandError("SERVICE_REQUEST_NOT_FOUND");
      if (
        input.customerId &&
        r.customer_id &&
        input.customerId !== r.customer_id
      )
        throw new DomainCommandError("CUSTOMER_MISMATCH");
      if (r.converted_order_id)
        return {
          entityId: r.converted_order_id,
          orderId: r.converted_order_id,
          kind: "production_order",
          auditId: r.id,
          auditKind: "service_request",
          after: { existingOrderId: r.converted_order_id },
        };
      if (r.converted_job_id || r.converted_series_id)
        throw new DomainCommandError("DESTINATION_ALREADY_CONVERTED");
      checkVersion(r.version, input.expectedVersion);
      if (r.status !== "QUALIFIED")
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      const customerId = r.customer_id ?? input.customerId;
      if (!customerId) throw new DomainCommandError("CUSTOMER_REQUIRED");
      const id = randomUUID();
      await c.query(
        "UPDATE app.service_requests SET customer_id=$2,status='CONVERTED',converted_order_id=$3,converted_at=transaction_timestamp(),version=version+1 WHERE id=$1",
        [r.id, customerId, id],
      );
      await insertProductionOrder(c, { ...input, customerId }, r.id, id);
      return {
        entityId: id,
        orderId: id,
        kind: "production_order",
        auditId: r.id,
        auditKind: "service_request",
        after: { orderId: id },
      };
    },
  );
}
export async function convertAcceptedQuoteToTextile(
  pool: Pool,
  input: TextileIdentity & {
    acceptanceId: string;
    expectedVersion: string;
    title: string;
    dueDate: string;
    templateVersion: string;
    operations: ProductionOperationInput[];
  },
) {
  return textileCommand(
    pool,
    input,
    "ConvertAcceptedQuote",
    {
      target: "TEXTILE",
      acceptanceId: input.acceptanceId,
      expectedVersion: input.expectedVersion,
      title: input.title,
      dueDate: input.dueDate,
      templateVersion: input.templateVersion,
      operations: input.operations,
    },
    async (c) => {
      const first = (
        await c.query<{ series_id: string }>(
          "SELECT series_id FROM app.quote_acceptances WHERE id=$1",
          [input.acceptanceId],
        )
      ).rows[0];
      if (!first) throw new DomainCommandError("ACCEPTANCE_NOT_FOUND");
      const s = (
        await c.query<{
          id: string;
          customer_id: string;
          service_request_id: string | null;
        }>(
          "SELECT id,customer_id,service_request_id FROM app.quote_series WHERE id=$1 FOR UPDATE",
          [first.series_id],
        )
      ).rows[0];
      if (!s) throw new DomainCommandError("ACCEPTANCE_NOT_FOUND");
      const a = (
        await c.query<{
          id: string;
          version: string;
          converted_job_id: string | null;
          converted_order_id: string | null;
          presented_snapshot: unknown;
          snapshot_sha256: Buffer;
        }>(
          "SELECT id,version,converted_job_id,converted_order_id,presented_snapshot,snapshot_sha256 FROM app.quote_acceptances WHERE id=$1 FOR UPDATE",
          [input.acceptanceId],
        )
      ).rows[0];
      if (!a) throw new DomainCommandError("ACCEPTANCE_NOT_FOUND");
      if (a.converted_order_id)
        return {
          entityId: a.converted_order_id,
          orderId: a.converted_order_id,
          kind: "production_order",
          auditId: a.id,
          auditKind: "quote_acceptance",
          after: { existingOrderId: a.converted_order_id },
        };
      if (a.converted_job_id)
        throw new DomainCommandError("DESTINATION_ALREADY_CONVERTED");
      checkVersion(a.version, input.expectedVersion);
      const snapshot = parseQuoteSnapshot(a.presented_snapshot),
        items = snapshot.items.map((i, index) => ({
          position: index + 1,
          description: i.description,
          unit: i.unit,
          quantityScale: i.quantityScale,
          plannedQuantity: i.quantity,
        }));
      const id = await insertProductionOrder(
        c,
        { ...input, customerId: s.customer_id, items },
        s.service_request_id,
      );
      await c.query(
        "UPDATE app.quote_acceptances SET converted_order_id=$2,converted_at=transaction_timestamp(),version=version+1 WHERE id=$1",
        [a.id, id],
      );
      return {
        entityId: id,
        orderId: id,
        kind: "production_order",
        auditId: a.id,
        auditKind: "quote_acceptance",
        after: {
          orderId: id,
          snapshotSha256: a.snapshot_sha256.toString("hex"),
        },
      };
    },
  );
}
