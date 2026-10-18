import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  financeFixture,
  financeIdentity as identity,
  manualObligation,
} from "../support/finance";
import { textileDraft } from "../support/textile";
import { issueReceivable } from "../../src/server/finance/receivables";
import { receivableBalance } from "../../src/server/finance/receivable-queries";
import {
  createQuoteSeries,
  createQuoteRevision,
  addQuoteItem,
  sendQuote,
  acceptQuoteManual,
} from "../../src/server/customers-sales/quote-commands";
import {
  claimOutbox,
  readClaimedOutbox,
  finalizeOutbox,
} from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
import { convertAcceptedQuoteToField } from "../../src/server/execution/field-lifecycle";
import { convertAcceptedQuoteToTextile } from "../../src/server/execution/textile-conversion";
import { runTestSql } from "../support/postgres";
const pool = runtimePool("user", 8),
  system = runtimePool("system");
afterAll(async () => {
  await Promise.all([pool.end(), system.end()]);
});
for (const destination of ["JOB", "PRODUCTION_ORDER"] as const)
  test(`FG-051: accepted Q3 alias ${destination}, concurrent issue, replay and mismatches`, async () => {
    const f = await financeFixture(pool);
    let q = await createQuoteSeries(pool, {
      ...identity(f),
      customerId: f.customerId,
      templateVersion: "quote-v1",
    });
    await addQuoteItem(pool, {
      ...identity(f),
      quoteId: q.quoteId,
      expectedVersion: "1",
      position: 1,
      description: "Serviço",
      unit: "UN",
      quantityScale: 0,
      quantity: "1",
      unitPriceMinor: "10000",
      discountMinor: "0",
    });
    const firstQuoteId = q.quoteId;
    for (const expectedVersion of ["1", "2"])
      q = await createQuoteRevision(pool, {
        ...identity(f),
        seriesId: q.seriesId,
        expectedVersion,
      });
    expect(
      runTestSql(`SELECT revision_no FROM app.quotes WHERE id='${q.quoteId}'`),
    ).toBe("3");
    expect(q.quoteId).not.toBe(firstQuoteId);
    await sendQuote(pool, {
      ...identity(f),
      quoteId: q.quoteId,
      expectedVersion: "1",
      validUntil: new Date(Date.now() + 86400000).toISOString(),
    });
    let done = false;
    for (let n = 0; n < 30 && !done; n++)
      for (const claim of await claimOutbox(system, 20)) {
        const m = await readClaimedOutbox(system, claim);
        if (
          m?.message_type === "QUOTE_PDF" &&
          typeof m.payload === "object" &&
          m.payload !== null &&
          "quoteId" in m.payload &&
          m.payload.quoteId === q.quoteId
        ) {
          await processQuotePdf(system, claim, Date.now() + 30000, {
            async put() {},
          });
          done = true;
        } else await finalizeOutbox(system, claim, { kind: "DONE" });
      }
    if (!done) throw Error("PDF_CLAIM_MISSING");
    const a = await acceptQuoteManual(pool, {
      ...identity(f),
      quoteId: q.quoteId,
      expectedVersion: "2",
      acceptorName: "Cliente",
    });
    const destinationId =
      destination === "JOB"
        ? (
            await convertAcceptedQuoteToField(pool, {
              ...identity(f),
              acceptanceId: a.entityId,
              expectedVersion: "1",
            })
          ).jobId
        : (
            await convertAcceptedQuoteToTextile(pool, {
              ...textileDraft(f),
              acceptanceId: a.entityId,
              expectedVersion: "1",
            })
          ).orderId;
    const i = {
        ...manualObligation(f),
        source: { kind: "QUOTE" as const, id: q.quoteId },
      },
      alias = {
        ...i,
        ...identity(f),
        source: { kind: destination, id: destinationId },
      };
    const results = await Promise.all([
      issueReceivable(pool, i),
      issueReceivable(pool, alias),
    ]);
    expect(results[0].entityId).toBe(results[1].entityId);
    expect(
      await receivableBalance(pool, {
        ...identity(f),
        receivableId: results[0].entityId,
      }),
    ).toMatchObject({
      principal_minor: "10000",
      outstanding_minor: "10000",
      status: "OPEN",
      origin_kind: "QUOTE",
      origin_key: q.quoteId,
      installment_no: 1,
    });
    expect(
      runTestSql(
        `SELECT count(*)||'|'||sum(principal_minor)::text FROM app.receivables WHERE organization_id='${f.organizationId}'`,
      ),
    ).toBe("1|10000");
    expect(
      runTestSql(
        `SELECT count(*) FROM app.receivables WHERE organization_id='${f.organizationId}' AND source_quote_id='${q.quoteId}' AND source_job_id IS NULL AND source_order_id IS NULL`,
      ),
    ).toBe("1");
    expect((await issueReceivable(pool, i)).replayed).toBe(true);
    await expect(
      issueReceivable(pool, {
        ...alias,
        ...identity(f),
        principalMinor: "20000",
      }),
    ).rejects.toThrow("COMMERCIAL_ORIGIN_CONFLICT");
    await expect(
      issueReceivable(pool, { ...i, ...identity(f), installmentNo: 2 }),
    ).rejects.toThrow("INSTALLMENT_AGREEMENT_REQUIRED");
    expect(
      runTestSql(
        `SELECT count(*) FROM app.audit_events WHERE organization_id='${f.organizationId}' AND source='RECEIVABLE_ISSUED'`,
      ),
    ).toBe("1");
  });
