import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { textileFixture, textileDraft } from "../support/textile";
import { fieldIdentity, fieldMember } from "../support/field";
import { runTestSql } from "../support/postgres";
import {
  createJob,
  scheduleVisit,
  assignVisit,
} from "../../src/server/execution/field-commands";
import { cancelVisit } from "../../src/server/execution/field-lifecycle";
import { createProductionOrder } from "../../src/server/execution/textile-commands";
import {
  createRecurrenceRule,
  generateOccurrences,
} from "../../src/server/customers-sales/recurrence-commands";
import { operationalCalendar } from "../../src/server/execution/calendar-queries";
const pool = runtimePool("user", 1);
let a: Awaited<ReturnType<typeof textileFixture>>, b: typeof a;
let worker: ReturnType<typeof fieldMember>,
  manager: typeof worker,
  visitId: string,
  overnight: string;
const window = { start: "2026-10-01", end: "2026-11-01" };
beforeAll(async () => {
  a = await textileFixture(pool);
  b = await textileFixture(pool);
  worker = fieldMember(a.organizationId);
  manager = fieldMember(a.organizationId, "MANAGER");
  for (const f of [a, b]) {
    const job = await createJob(pool, {
      ...fieldIdentity(f),
      customerId: f.customerId,
      title: f === a ? "Serviço calendário A" : "Serviço secreto B",
      addressSnapshot: "Endereço sintético",
    });
    const first = await scheduleVisit(pool, {
      ...fieldIdentity(f),
      jobId: job.jobId,
      expectedVersion: "1",
      scheduledStart: "2026-10-18T09:00:00-03:00",
      scheduledEnd: "2026-10-18T10:00:00-03:00",
    });
    if (f === a) {
      visitId = first.entityId;
      await assignVisit(pool, {
        ...fieldIdentity(f),
        visitId,
        membershipId: worker.membershipId,
        expectedVersion: "1",
      });
      const cross = await scheduleVisit(pool, {
        ...fieldIdentity(f),
        jobId: job.jobId,
        expectedVersion: "1",
        scheduledStart: "2026-10-31T23:30:00-03:00",
        scheduledEnd: "2026-11-01T00:00:00-03:00",
      });
      overnight = cross.entityId;
    }
    await createProductionOrder(pool, {
      ...textileDraft(f),
      dueDate: "2026-10-18",
    });
    const rule = await createRecurrenceRule(pool, {
      ...fieldIdentity(f),
      customerId: f.customerId,
      description: "Recorrência calendário",
      intervalUnit: "MONTH",
      intervalCount: 1,
      anchorDate: "2026-10-18",
      effectiveFrom: "2026-10-01",
    });
    await generateOccurrences(pool, {
      ...fieldIdentity(f),
      ruleId: rule.entityId,
      throughDate: "2026-11-18",
    });
  }
}, 60000);
afterAll(() => pool.end());
test("month truncation is explicit and an independent selected-day read still returns its later visit", async () => {
  const job = await createJob(pool, {
    ...fieldIdentity(a),
    customerId: a.customerId,
    title: "Agenda sintética com limite",
    addressSnapshot: "Fixture de leitura",
  });
  // Bulk fixture only, in the exclusive test database; all FK/check/RLS definitions stay intact.
  runTestSql(`INSERT INTO app.visits(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,kind,status,scheduled_start,scheduled_end,address_snapshot)
    SELECT gen_random_uuid(),'${a.organizationId}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${job.jobId}',CASE WHEN n=0 THEN 'FIRST' ELSE 'RETURN' END,'SCHEDULED',
      '2027-05-04T03:00:00Z'::timestamptz+n*interval '1 minute','2027-05-04T03:01:00Z'::timestamptz+n*interval '1 minute','Fixture de leitura' FROM generate_series(0,500) n`);
  const last = await scheduleVisit(pool, {
    ...fieldIdentity(a),
    jobId: job.jobId,
    expectedVersion: "1",
    scheduledStart: "2027-05-31T09:00:00-03:00",
    scheduledEnd: "2027-05-31T10:00:00-03:00",
  });
  const month = await operationalCalendar(pool, {
    ...fieldIdentity(a),
    start: "2027-05-01",
    end: "2027-06-01",
  });
  expect(month.events).toHaveLength(500);
  expect(month.limited).toEqual(["VISIT"]);
  expect(month.events.some((e) => e.id === last.entityId)).toBe(false);
  const day = await operationalCalendar(pool, {
    ...fieldIdentity(a),
    start: "2027-05-31",
    end: "2027-06-01",
  });
  expect(day.events.map((e) => e.id)).toEqual([last.entityId]);
  expect(day.limited).toEqual([]);
});
test("calendar reads real facts under runtime RLS, management sees three sources and A/B stay isolated", async () => {
  const result = await operationalCalendar(pool, {
    ...fieldIdentity(a),
    ...window,
  });
  expect(result.events.map((e) => e.kind)).toEqual([
    "VISIT",
    "VISIT",
    "TEXTILE_DUE",
    "RECURRENCE",
  ]);
  expect(result.events.some((e) => e.title.includes("secreto B"))).toBe(false);
  expect(result.events.find((e) => e.id === visitId)).toMatchObject({
    title: "Serviço calendário A",
    date: "2026-10-18",
    lastDate: "2026-10-18",
  });
  expect(result.events.find((e) => e.id === overnight)?.lastDate).toBe(
    "2026-10-31",
  );
  const november = await operationalCalendar(pool, {
    ...fieldIdentity(a),
    start: "2026-11-01",
    end: "2026-11-02",
  });
  expect(november.events.some((e) => e.id === overnight)).toBe(false);
  await expect(
    operationalCalendar(pool, {
      ...fieldIdentity(a),
      organizationId: b.organizationId,
      ...window,
    }),
  ).rejects.toThrow();
  const m = await operationalCalendar(pool, {
    ...fieldIdentity(a),
    verifiedUserId: manager.userId,
    ...window,
  });
  expect(m.events).toHaveLength(4);
  expect(result.limited).toEqual([]);
});
test("worker gets only the assigned visit and minimum context, with no textile or recurrence rows", async () => {
  const result = await operationalCalendar(pool, {
    ...fieldIdentity(a),
    verifiedUserId: worker.userId,
    ...window,
  });
  expect(result.events).toHaveLength(1);
  expect(result.events[0]).toMatchObject({
    id: visitId,
    kind: "VISIT",
    detail: "Endereço sintético",
  });
  expect(JSON.stringify(result)).not.toMatch(/customer_id|cost|gross|payment/u);
});
test("historical dates, cancellation opt-in and bounded date validation preserve facts", async () => {
  await cancelVisit(pool, {
    ...fieldIdentity(a),
    visitId: overnight,
    expectedVersion: "1",
    reason: "Cancelamento sintético",
  });
  expect(
    (
      await operationalCalendar(pool, { ...fieldIdentity(a), ...window })
    ).events.some((e) => e.id === overnight),
  ).toBe(false);
  expect(
    (
      await operationalCalendar(pool, {
        ...fieldIdentity(a),
        ...window,
        includeCancelled: true,
      })
    ).events.find((e) => e.id === overnight)?.status,
  ).toBe("CANCELLED");
  // A historical DST date with nonexistent civil midnight must still be queryable.
  expect(
    (
      await operationalCalendar(pool, {
        ...fieldIdentity(a),
        start: "2018-11-04",
        end: "2018-11-05",
      })
    ).events,
  ).toEqual([]);
  await expect(
    operationalCalendar(pool, {
      ...fieldIdentity(a),
      start: "2026-02-31",
      end: "2026-03-02",
    }),
  ).rejects.toThrow();
  await expect(
    operationalCalendar(pool, {
      ...fieldIdentity(a),
      start: "2026-01-01",
      end: "2026-12-01",
    }),
  ).rejects.toThrow("INVALID_CALENDAR_RANGE");
});
test("membership suspension and reused pool connections fail closed without leaving transaction context", async () => {
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${manager.membershipId}'`,
  );
  await expect(
    operationalCalendar(pool, {
      ...fieldIdentity(a),
      verifiedUserId: manager.userId,
      ...window,
    }),
  ).rejects.toThrow();
  const other = await operationalCalendar(pool, {
    ...fieldIdentity(b),
    ...window,
  });
  expect(other.events.some((e) => e.id === visitId)).toBe(false);
  expect((await pool.query("SELECT id FROM app.visits")).rows).toEqual([]);
});
