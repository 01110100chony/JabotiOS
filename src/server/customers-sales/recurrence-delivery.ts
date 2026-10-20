import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { hashCommandRequest } from "../access/request-hash";
import {
  withTransactionContext,
  setTransactionContext,
} from "../db/transaction-context";
import { finalizeOutboxOnClient, type OutboxClaim } from "../platform/outbox";
import {
  generateOnClient,
  lockRule,
  recordRecurrence,
} from "./recurrence-commands";
import { recurrenceDate } from "./recurrence-calendar";

export async function processRecurrenceGeneration(
  pool: Pool,
  claim: OutboxClaim,
  deadlineAt: number,
) {
  const completed = await withTransactionContext(
    pool,
    {
      mode: "SYSTEM",
      systemOperation: "OUTBOX_DELIVER",
      organizationId: claim.organizationId,
      claimId: claim.id,
      claimToken: claim.token,
      claimGeneration: claim.generation,
      commandName: "FinalizeOutbox",
      deadlineAt,
    },
    async (c) => {
      const receipt = (
        await c.query<{ request_hash: Buffer }>(
          "SELECT request_hash FROM app_private.lookup_command_result($1)",
          [claim.token],
        )
      ).rows[0];
      return (
        receipt?.request_hash.equals(
          hashCommandRequest({
            id: claim.id,
            generation: claim.generation,
            kind: "DONE",
            errorCode: null,
          }),
        ) === true
      );
    },
  );
  if (completed) return;
  await withTransactionContext(
    pool,
    {
      mode: "SYSTEM",
      systemOperation: "RECURRENCE",
      organizationId: claim.organizationId,
      claimId: claim.id,
      claimToken: claim.token,
      claimGeneration: claim.generation,
      commandName: "GenerateOccurrences",
      deadlineAt,
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      const payload = (
        await c.query<{
          payload: {
            ruleId: string;
            revisionNo: number;
            throughDate: string;
          } | null;
        }>("SELECT app_private.recurrence_message() payload")
      ).rows[0]?.payload;
      if (!payload) throw Error("STALE_OUTBOX_CLAIM");
      recurrenceDate(payload.throughDate);
      const row = await lockRule(c, payload.ruleId);
      const identity = {
        organizationId: claim.organizationId,
        clientOperationId: claim.token,
        correlationId: claim.id,
      };
      const effect =
        row.revision_no === payload.revisionNo
          ? await generateOnClient(c, identity, row, payload.throughDate)
          : { entityId: row.id, after: { superseded: true } };
      await recordRecurrence(
        c,
        identity,
        hashCommandRequest({ command: "GenerateOccurrences", payload }),
        effect,
      );
      if (row.status === "ACTIVE" && row.revision_no === payload.revisionNo) {
        // The next daily wakeup is durable and uses the rule's civil timezone.
        await c.query(
          `INSERT INTO app.outbox_messages(id,organization_id,provenance_source,correlation_id,client_operation_id,scope,message_type,payload_version,payload,idempotency_key,available_at)
        SELECT $1,$2,'SYSTEM',$3,$4,'TENANT','RECURRENCE_GENERATE',1,
        jsonb_build_object('ruleId',$5::text,'revisionNo',$6::integer,'throughDate',(greatest((clock_timestamp() AT TIME ZONE $7)::date+1,$8::date)+90)::text),
        'recurrence:'||$5::text||':'||$6::text||':wake:'||((clock_timestamp() AT TIME ZONE $7)::date+1)::text,
        (((clock_timestamp() AT TIME ZONE $7)::date+1)::timestamp AT TIME ZONE $7)
        ON CONFLICT(organization_id,message_type,idempotency_key) DO NOTHING
`,
          [
            randomUUID(),
            claim.organizationId,
            claim.id,
            claim.token,
            row.id,
            row.revision_no,
            row.timezone,
            row.effective_from,
          ],
        );
      }
      await setTransactionContext(c, {
        mode: "SYSTEM",
        systemOperation: "OUTBOX_DELIVER",
        organizationId: claim.organizationId,
        claimId: claim.id,
        claimToken: claim.token,
        claimGeneration: claim.generation,
        commandName: "FinalizeOutbox",
        deadlineAt,
      });
      await finalizeOutboxOnClient(c, claim, { kind: "DONE" });
    },
  );
}
