import { expect, type APIRequestContext } from "@playwright/test";
import { runTestSql } from "../support/postgres";
export async function waitForIssuedQuotePdf(
  request: APIRequestContext,
  quoteId: string,
) {
  if (!/^[0-9a-f-]{36}$/u.test(quoteId)) throw Error("INVALID_TEST_QUOTE_ID");
  const secret = process.env.CRON_SECRET;
  if (!secret) throw Error("E2E_CRON_SECRET_MISSING");
  // At-least-once delivery can legitimately retry a bounded transient provider failure.
  // Observe the real current-claim worker and exact target READY+DONE; never force availability.
  await expect
    .poll(
      async () => {
        const processed = await request.get("/api/internal/outbox", {
          headers: { authorization: `Bearer ${secret}` },
          timeout: 45000,
        });
        expect(processed.status()).toBe(200);
        return runTestSql(
          `SELECT EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id JOIN app.outbox_messages m ON m.organization_id=a.organization_id AND m.payload->>'quoteId'=a.quote_id::text WHERE a.quote_id='${quoteId}' AND a.purpose='PDF' AND o.status='READY' AND m.message_type='QUOTE_PDF' AND m.status='DONE')`,
        );
      },
      { timeout: 90000, intervals: [1000, 2000, 4000] },
    )
    .toBe("t");
}
