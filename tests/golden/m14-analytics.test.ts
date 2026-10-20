import { afterAll, expect, test } from "vitest";
import {
  correctionPool,
  financeFixture,
  financeIdentity,
  obligation,
  pay,
} from "../support/corrections";
import { analyticsReport } from "../../src/server/analytics/report";
import { metricCatalog } from "../../src/server/analytics/model";
const pool = correctionPool();
afterAll(() => pool.end());
test("M14 all 44 contracts are addressable under actual runtime in one report", async () => {
  const f = await financeFixture(pool);
  const r = await analyticsReport(pool, {
    ...financeIdentity(f),
    group: "all",
  });
  expect(r.metrics.map((m) => m.id)).toEqual(Object.keys(metricCatalog));
  expect(r.metrics.find((m) => m.id === "MC-013")?.value).toBeNull();
  expect(r.metrics.find((m) => m.id === "MC-043")?.value).toBeNull();
  expect(r.metrics.find((m) => m.id === "MC-006")?.value).toBe("0");
});
test("MC-002 MC-004 MC-006 MC-027 MC-028 canonical money survives N:N allocations", async () => {
  const f = await financeFixture(pool),
    a = await obligation(pool, f, "6000"),
    b = await obligation(pool, f, "4000");
  await pay(pool, f, "12000", [
    { receivableId: a, amountMinor: "6000" },
    { receivableId: b, amountMinor: "4000" },
  ]);
  const r = await analyticsReport(pool, {
    ...financeIdentity(f),
    group: "all",
  });
  expect(r.metrics.find((m) => m.id === "MC-002")?.value).toBe("12000");
  expect(r.metrics.find((m) => m.id === "MC-004")?.value).toBe("12000");
  expect(r.metrics.find((m) => m.id === "MC-006")?.value).toBe("0");
  expect(r.metrics.find((m) => m.id === "MC-027")?.value).toBe("10000");
  expect(r.metrics.find((m) => m.id === "MC-028")?.value).toBe("12000");
  expect(r.metrics.find((m) => m.id === "MC-035")?.components).toMatchObject({
    net_principal: "12000",
    nonrecurrence: "10000",
    unallocated: "2000",
  });
});
