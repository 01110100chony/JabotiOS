import { test, expect } from "vitest";
import {
  quantityUnits,
  assertOperationBalances,
  type OperationBalance,
} from "../../src/server/execution/textile-balances";
test("quantity transport preserves six decimals above the JavaScript integer boundary and negative invariant evidence", () => {
  expect(quantityUnits("899999999999.999999")).toBe(899999999999999999n);
  expect(quantityUnits("-0.000001")).toBe(-1n);
  expect(() => quantityUnits("1.0000001")).toThrow("INVALID_QUANTITY_BALANCE");
});
test("independent WIP example includes pending once, passes never add output, and terminal conservation is mandatory", () => {
  const b: OperationBalance = {
    item_id: "item",
    unit: "UN",
    input_quantity: "100",
    good_quantity: "60",
    loss_quantity: "5",
    pending_quantity: "10",
    rework_pass_quantity: "999",
    previous_closed: true,
  };
  expect(() => assertOperationBalances([b])).not.toThrow();
  expect(() => assertOperationBalances([b], true)).toThrow(
    "OPERATION_NOT_BALANCED",
  );
  expect(() =>
    assertOperationBalances([{ ...b, pending_quantity: "36" }]),
  ).toThrow("TEXTILE_CONSERVATION");
  expect(() =>
    assertOperationBalances([{ ...b, pending_quantity: "-1" }]),
  ).toThrow("TEXTILE_CONSERVATION");
});
