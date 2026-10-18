import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, test, expect } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  textileFixture,
  textileDraft,
  textileIdentity as identity,
} from "../support/textile";
import { runTestSql } from "../support/postgres";
import { createProductionOrder } from "../../src/server/execution/textile-commands";
import {
  assignedOperations,
  productionItems,
} from "../../src/server/execution/textile-queries";
const pool = runtimePool("user");
let f: Awaited<ReturnType<typeof textileFixture>>,
  orderId: string,
  itemId: string,
  opId: string,
  wrongItem: string,
  wrongOp: string;
beforeAll(async () => {
  f = await textileFixture(pool);
  orderId = (await createProductionOrder(pool, textileDraft(f))).orderId;
  const second = (await createProductionOrder(pool, textileDraft(f))).orderId;
  itemId =
    (await productionItems(pool, { ...identity(f), orderId }))[0]?.id ?? "";
  opId =
    (await assignedOperations(pool, { ...identity(f), orderId }))[0]?.id ?? "";
  wrongItem =
    (await productionItems(pool, { ...identity(f), orderId: second }))[0]?.id ??
    "";
  wrongOp =
    (await assignedOperations(pool, { ...identity(f), orderId: second }))[0]
      ?.id ?? "";
});
afterAll(() => pool.end());
function event(
  i: {
    item?: string;
    op?: string;
    quantity?: string;
    unit?: string;
    kind?: string;
    original?: string;
    reason?: string;
  } = {},
) {
  const id = randomUUID();
  return {
    id,
    sql: `INSERT INTO app.production_quantity_events(id,organization_id,provenance_source,correlation_id,client_operation_id,order_id,item_id,operation_id,unit,kind,quantity,occurred_at,original_event_id,reason) VALUES('${id}','${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'${orderId}','${i.item ?? itemId}','${i.op ?? opId}','${i.unit ?? "UN"}','${i.kind ?? "GOOD"}',${i.quantity ?? "1"},now(),${i.original ? `'${i.original}'` : "NULL"},${i.reason ? `'${i.reason}'` : "NULL"});`,
  };
}
test("quantity facts enforce wrong-order FK, unit, scale, shape and finite positivity", () => {
  for (const p of [
    { item: wrongItem },
    { op: wrongOp },
    { unit: "KG" },
    { quantity: "0.1" },
    { quantity: "0" },
    { quantity: "'NaN'" },
    { kind: "COMPENSATION" },
    { kind: "FINAL_LOSS" },
    { kind: "SCOPE_REDUCTION" },
  ])
    expect(() => runTestSql(event(p).sql)).toThrow();
});
test("append-only events and same-grain compensation origin are enforced in database", () => {
  const first = event();
  runTestSql(first.sql);
  expect(() =>
    runTestSql(
      `UPDATE app.production_quantity_events SET quantity=2 WHERE id='${first.id}'`,
    ),
  ).toThrow();
  expect(() =>
    runTestSql(
      `DELETE FROM app.production_quantity_events WHERE id='${first.id}'`,
    ),
  ).toThrow();
  const compensation = event({
    kind: "COMPENSATION",
    original: first.id,
    reason: "Recording error",
  });
  runTestSql(compensation.sql);
  expect(() =>
    runTestSql(
      event({
        kind: "COMPENSATION",
        original: compensation.id,
        reason: "Invalid chain",
      }).sql,
    ),
  ).toThrow();
});
test("FORCE RLS and helper privileges do not expose SECURITY DEFINER functions to PUBLIC", () => {
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='app_private' AND p.proname LIKE '%textile%' AND p.prosecdef AND EXISTS(SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')",
    ),
  ).toBe("0");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_roles WHERE rolname IN ('app_user_runtime','app_public_runtime','app_system_runtime','app_authz_reader','app_storage_reader') AND(rolsuper OR rolbypassrls)",
    ),
  ).toBe("0");
});
