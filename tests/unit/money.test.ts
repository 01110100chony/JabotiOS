import { describe, expect, test } from "vitest";

import {
  MAX_MONEY_MINOR,
  assertCurrency,
  calculateLineNet,
  calculateLineSubtotal,
  distributeAmount,
  formatMoneyMinor,
  parseDecimal,
  parseMoneyMinor,
  resolveUnitScale,
  validateMoneyMinor,
  validateQuantity,
} from "../../src/server/finance/money";

describe("MONEY-001: Currency and Ceiling", () => {
  test("enforces currency BRL strictly", () => {
    expect(() => assertCurrency("BRL")).not.toThrow();
    expect(() => assertCurrency("USD")).toThrow(/INVALID_CURRENCY/);
    expect(() => assertCurrency("EUR")).toThrow(/INVALID_CURRENCY/);
    expect(() => assertCurrency("brl")).toThrow(/INVALID_CURRENCY/);
  });

  test("enforces minor units ceiling (9e15)", () => {
    expect(MAX_MONEY_MINOR).toBe(9_000_000_000_000_000n);
    expect(validateMoneyMinor(0n)).toBe(0n);
    expect(validateMoneyMinor(9_000_000_000_000_000n)).toBe(
      9_000_000_000_000_000n,
    );

    // Exceeds ceiling
    expect(() => validateMoneyMinor(9_000_000_000_000_001n)).toThrow(
      /AMOUNT_EXCEEDS_CEILING/,
    );
    expect(() => validateMoneyMinor(10_000_000_000_000_000n)).toThrow(
      /AMOUNT_EXCEEDS_CEILING/,
    );

    // Negative amount rejected
    expect(() => validateMoneyMinor(-1n)).toThrow(/NEGATIVE_AMOUNT/);
  });

  test("parses minor units from string and bigint without floating point", () => {
    expect(parseMoneyMinor("0")).toBe(0n);
    expect(parseMoneyMinor("100")).toBe(100n);
    expect(parseMoneyMinor("9000000000000000")).toBe(9_000_000_000_000_000n);

    // Rejects invalid strings
    expect(() => parseMoneyMinor("1.5")).toThrow(/INVALID_MONEY_FORMAT/);
    expect(() => parseMoneyMinor("1,000")).toThrow(/INVALID_MONEY_FORMAT/);
    expect(() => parseMoneyMinor("1e5")).toThrow(/INVALID_MONEY_FORMAT/);
    expect(() => parseMoneyMinor("NaN")).toThrow(/INVALID_MONEY_FORMAT/);
    expect(() => parseMoneyMinor("-50")).toThrow(/INVALID_MONEY_FORMAT/);
    expect(() => parseMoneyMinor(" 100 ")).toThrow(/INVALID_MONEY_FORMAT/);

    // Number conversions: safe integers allowed, floats rejected
    expect(parseMoneyMinor(100)).toBe(100n);
    expect(() => parseMoneyMinor(10.5)).toThrow(/INVALID_MONEY_REPRESENTATION/);
    expect(() => parseMoneyMinor(NaN)).toThrow(/INVALID_MONEY_REPRESENTATION/);
    expect(() => parseMoneyMinor(Infinity)).toThrow(
      /INVALID_MONEY_REPRESENTATION/,
    );
  });
});

describe("MONEY-001: Lexical Decimal Parsing and Scale Rules", () => {
  test("parses valid decimal strings without exponential or thousands separators", () => {
    expect(parseDecimal("0")).toEqual({
      integerPart: 0n,
      fractionalDigits: "",
      scale: 0,
      raw: 0n,
    });
    expect(parseDecimal("10")).toEqual({
      integerPart: 10n,
      fractionalDigits: "",
      scale: 0,
      raw: 10n,
    });
    expect(parseDecimal("0.5")).toEqual({
      integerPart: 0n,
      fractionalDigits: "5",
      scale: 1,
      raw: 5n,
    });
    expect(parseDecimal("123.4567")).toEqual({
      integerPart: 123n,
      fractionalDigits: "4567",
      scale: 4,
      raw: 1234567n,
    });
  });

  test("rejects invalid decimal formats (exponents, separators, signs, NaN)", () => {
    expect(() => parseDecimal("1e5")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("1E-3")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("1,000.00")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("1.000,00")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("+5.0")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("-5.0")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("NaN")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("Infinity")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal(" 1.0")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("1.0 ")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal(".5")).toThrow(/INVALID_DECIMAL_FORMAT/);
    expect(() => parseDecimal("5.")).toThrow(/INVALID_DECIMAL_FORMAT/);
  });

  test("resolves default unit scales: UN=0, M=3, KG=3, H=2", () => {
    expect(resolveUnitScale("UN")).toBe(0);
    expect(resolveUnitScale("un")).toBe(0);
    expect(resolveUnitScale("M")).toBe(3);
    expect(resolveUnitScale("KG")).toBe(3);
    expect(resolveUnitScale("H")).toBe(2);

    // Other units require explicit configuredScale
    expect(() => resolveUnitScale("L")).toThrow(/MISSING_QUANTITY_SCALE/);
    expect(resolveUnitScale("L", 2)).toBe(2);
    expect(resolveUnitScale("CUSTOM", 6)).toBe(6);
    expect(() => resolveUnitScale("UN", 1)).toThrow(/INVALID_QUANTITY_SCALE/);
    expect(() => resolveUnitScale("M", 2)).toThrow(/INVALID_QUANTITY_SCALE/);
    expect(() => resolveUnitScale("CUSTOM", 7)).toThrow(
      /INVALID_QUANTITY_SCALE/,
    );
    expect(() => resolveUnitScale("CUSTOM", -1)).toThrow(
      /INVALID_QUANTITY_SCALE/,
    );
  });

  test("formats minor units exactly without Number conversion", () => {
    expect(formatMoneyMinor(0n)).toBe("0,00");
    expect(formatMoneyMinor("9000000000000000")).toBe("90000000000000,00");
  });

  test("validates quantity without silent rounding", () => {
    // UN (scale 0): whole numbers only
    const un = validateQuantity("5", "UN");
    expect(un.scale).toBe(0);
    expect(un.raw).toBe(5n);
    expect(un.normalizedString).toBe("5");

    // UN with decimal digits must throw, never silently round!
    expect(() => validateQuantity("5.1", "UN")).toThrow(
      /EXCESS_QUANTITY_PRECISION/,
    );

    // M (scale 3): up to 3 decimals
    const m = validateQuantity("2.5", "M");
    expect(m.scale).toBe(3);
    expect(m.raw).toBe(2500n);
    expect(m.normalizedString).toBe("2.500");

    const mExact = validateQuantity("2.123", "M");
    expect(mExact.raw).toBe(2123n);

    // M with 4 decimals must throw!
    expect(() => validateQuantity("2.1234", "M")).toThrow(
      /EXCESS_QUANTITY_PRECISION/,
    );

    // H (scale 2): up to 2 decimals
    const h = validateQuantity("1.5", "H");
    expect(h.scale).toBe(2);
    expect(h.raw).toBe(150n);
    expect(h.normalizedString).toBe("1.50");

    expect(() => validateQuantity("1.555", "H")).toThrow(
      /EXCESS_QUANTITY_PRECISION/,
    );
  });
});

describe("MONEY-001: HALF_UP Line Subtotal and Discount", () => {
  test("reproduces the contract oracle: 0.005 * 100 minor = 0.5 -> 1 minor", () => {
    // 0.005 * 100 minor units = 0.5 minor units -> floor(0.5 + 0.5) = 1
    const subtotal = calculateLineSubtotal({
      quantity: "0.005",
      unit: "M", // scale 3
      unitPriceMinor: 100n,
    });
    expect(subtotal).toBe(1n);
  });

  test("reproduces contract rule: two lines of 0.5 minor each totalize 2, not 1", () => {
    const line1 = calculateLineSubtotal({
      quantity: "0.005",
      unit: "M",
      unitPriceMinor: 100n,
    });
    const line2 = calculateLineSubtotal({
      quantity: "0.005",
      unit: "M",
      unitPriceMinor: 100n,
    });
    expect(line1).toBe(1n);
    expect(line2).toBe(1n);
    expect(line1 + line2).toBe(2n);
  });

  test("verifies HALF_UP rounding boundaries", () => {
    // 0.004 * 100 = 0.4 -> floor(0.4 + 0.5) = 0
    expect(
      calculateLineSubtotal({
        quantity: "0.004",
        unit: "M",
        unitPriceMinor: 100n,
      }),
    ).toBe(0n);

    // 0.005 * 100 = 0.5 -> floor(0.5 + 0.5) = 1
    expect(
      calculateLineSubtotal({
        quantity: "0.005",
        unit: "M",
        unitPriceMinor: 100n,
      }),
    ).toBe(1n);

    // 0.006 * 100 = 0.6 -> floor(0.6 + 0.5) = 1
    expect(
      calculateLineSubtotal({
        quantity: "0.006",
        unit: "M",
        unitPriceMinor: 100n,
      }),
    ).toBe(1n);

    // 0.015 * 100 = 1.5 -> floor(1.5 + 0.5) = 2
    expect(
      calculateLineSubtotal({
        quantity: "0.015",
        unit: "M",
        unitPriceMinor: 100n,
      }),
    ).toBe(2n);

    // 0.014 * 100 = 1.4 -> floor(1.4 + 0.5) = 1
    expect(
      calculateLineSubtotal({
        quantity: "0.014",
        unit: "M",
        unitPriceMinor: 100n,
      }),
    ).toBe(1n);
  });

  test("calculates line net by subtracting discount after rounding", () => {
    const subtotal = 1000n; // R$ 10.00
    const net = calculateLineNet({
      subtotalMinor: subtotal,
      discountMinor: 150n, // R$ 1.50
    });
    expect(net).toBe(850n);

    // Zero discount
    expect(
      calculateLineNet({
        subtotalMinor: subtotal,
        discountMinor: 0n,
      }),
    ).toBe(1000n);

    // Discount equals subtotal: net is 0
    expect(
      calculateLineNet({
        subtotalMinor: subtotal,
        discountMinor: 1000n,
      }),
    ).toBe(0n);

    // Discount exceeds subtotal: must throw ("desconto superior ao subtotal falha")
    expect(() =>
      calculateLineNet({
        subtotalMinor: subtotal,
        discountMinor: 1001n,
      }),
    ).toThrow(/DISCOUNT_EXCEEDS_SUBTOTAL/);
  });
});

describe("MONEY-001: Deterministic Rate Distribution (Hamilton-Hare)", () => {
  test("distributes exact amount without losing or creating a single cent", () => {
    // R$ 10.00 (1000 minor) across 3 equal items (weight 1)
    // 1000 / 3 = 333 each, remainder 1
    // Top remainder goes to position 1
    const result = distributeAmount({
      totalAmountMinor: 1000n,
      items: [
        { id: "item-a", position: 1, weight: 1n },
        { id: "item-b", position: 2, weight: 1n },
        { id: "item-c", position: 3, weight: 1n },
      ],
    });

    expect(result).toEqual([
      { id: "item-a", position: 1, amountMinor: 334n },
      { id: "item-b", position: 2, amountMinor: 333n },
      { id: "item-c", position: 3, amountMinor: 333n },
    ]);

    const sum = result.reduce((acc, curr) => acc + curr.amountMinor, 0n);
    expect(sum).toBe(1000n);
  });

  test("uses position and UUID tie-breaking on equal remainders", () => {
    // 10 cents across 4 items with equal weight
    // 10 / 4 = 2 base quota, remainder 2 cents
    // Items with positions 1 and 2 should get the extra cents
    const result = distributeAmount({
      totalAmountMinor: 10n,
      items: [
        { id: "item-4", position: 4, weight: 1n },
        { id: "item-2", position: 2, weight: 1n },
        { id: "item-1", position: 1, weight: 1n },
        { id: "item-3", position: 3, weight: 1n },
      ],
    });

    expect(result).toEqual([
      { id: "item-4", position: 4, amountMinor: 2n },
      { id: "item-2", position: 2, amountMinor: 3n }, // gets bonus (pos 2)
      { id: "item-1", position: 1, amountMinor: 3n }, // gets bonus (pos 1)
      { id: "item-3", position: 3, amountMinor: 2n },
    ]);

    const sum = result.reduce((acc, curr) => acc + curr.amountMinor, 0n);
    expect(sum).toBe(10n);
  });

  test("breaks ties by UUID if positions are identical", () => {
    const result = distributeAmount({
      totalAmountMinor: 1n,
      items: [
        { id: "bbb", position: 1, weight: 1n },
        { id: "aaa", position: 1, weight: 1n },
      ],
    });

    // "aaa" is lexicographically smaller than "bbb", so "aaa" wins the 1 cent
    expect(result).toEqual([
      { id: "bbb", position: 1, amountMinor: 0n },
      { id: "aaa", position: 1, amountMinor: 1n },
    ]);
  });

  test("handles zero total amount gracefully", () => {
    const result = distributeAmount({
      totalAmountMinor: 0n,
      items: [
        { id: "item-1", position: 1, weight: 50n },
        { id: "item-2", position: 2, weight: 50n },
      ],
    });

    expect(result).toEqual([
      { id: "item-1", position: 1, amountMinor: 0n },
      { id: "item-2", position: 2, amountMinor: 0n },
    ]);
  });

  test("rejects distribution on zero total weight when amount is positive", () => {
    expect(() =>
      distributeAmount({
        totalAmountMinor: 100n,
        items: [
          { id: "item-1", position: 1, weight: 0n },
          { id: "item-2", position: 2, weight: 0n },
        ],
      }),
    ).toThrow(/ZERO_TOTAL_WEIGHT/);
  });
});
