import "server-only";

/**
 * MONEY-001 Implementation Contract
 *
 * Normative Source:
 * - docs/schema_contracts/02_DOMAIN_DATA_MODEL_DETAILED.md § Dinheiro e números — MONEY-001 fechado (lines 1041-1046)
 * - docs/architecture/ARCHITECTURE_FREEZE_v1.md
 * - docs/implementation/06_IMPLEMENTATION_PLAN.md M3.2
 *
 * Requirements:
 * 1. Currency is explicitly 'BRL'. Minor exponent is 2 (cents).
 * 2. Minor units ceiling: 9_000_000_000_000_000n (9e15). Values must be in [0, 9e15].
 * 3. Lexical decimal validation: transport in string, no exponent (e/E), no thousand separators,
 *    no implicit Number conversions, rejects NaN, Infinity, -Infinity.
 * 4. Quantity scale 0..6. Standard units: UN=0, M=3, KG=3, H=2. Other units require explicit scale 0..6.
 *    Rejects digits beyond scale, negative quantities; never silently rounds quantity input.
 * 5. Single HALF_UP rounding for line subtotal: floor(q * price + 0.5) minor units.
 *    Integer discount subtracted AFTER subtotal rounding; discount > subtotal throws.
 * 6. Explicit deterministic rate distribution (Hamilton-Hare largest remainder):
 *    integer quotient + largest remainder, tie-break by position ascending, then id ascending.
 *    Sum of distributed parts must match original total exactly.
 */

export const MAX_MONEY_MINOR = 9_000_000_000_000_000n; // 9e15 minor units
export const CURRENCY_BRL = "BRL" as const;

export type Currency = typeof CURRENCY_BRL;

export type StandardUnit = "UN" | "M" | "KG" | "H";

export const STANDARD_UNIT_SCALES: Readonly<Record<StandardUnit, number>> = {
  UN: 0,
  M: 3,
  KG: 3,
  H: 2,
};

export class MoneyError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "MoneyError";
    this.code = code;
  }
}

/**
 * Asserts that the currency is explicitly 'BRL'.
 */
export function assertCurrency(currency: string): asserts currency is Currency {
  if (currency !== CURRENCY_BRL) {
    throw new MoneyError(
      "INVALID_CURRENCY",
      `Expected currency '${CURRENCY_BRL}', got '${currency}'`,
    );
  }
}

/**
 * Validates that an amount in minor units is an integer within [0, 9e15].
 */
export function validateMoneyMinor(
  amountMinor: bigint,
  currency: string = CURRENCY_BRL,
): bigint {
  assertCurrency(currency);
  if (amountMinor < 0n) {
    throw new MoneyError(
      "NEGATIVE_AMOUNT",
      `Money amount cannot be negative: ${amountMinor}`,
    );
  }
  if (amountMinor > MAX_MONEY_MINOR) {
    throw new MoneyError(
      "AMOUNT_EXCEEDS_CEILING",
      `Money amount ${amountMinor} exceeds ceiling ${MAX_MONEY_MINOR}`,
    );
  }
  return amountMinor;
}

/**
 * Parses and validates an integer minor units value from string or bigint.
 * Rejects floating point, exponents, thousand separators, NaN, and Infinity.
 */
export function parseMoneyMinor(
  value: bigint | string | number,
  currency: string = CURRENCY_BRL,
): bigint {
  assertCurrency(currency);

  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
      throw new MoneyError(
        "INVALID_MONEY_REPRESENTATION",
        `Invalid number representation for money minor: ${value}`,
      );
    }
    return validateMoneyMinor(BigInt(value), currency);
  }

  if (typeof value === "bigint") {
    return validateMoneyMinor(value, currency);
  }

  if (typeof value !== "string") {
    throw new MoneyError(
      "INVALID_MONEY_TYPE",
      `Expected string, bigint, or integer number, got ${typeof value}`,
    );
  }

  if (value.trim() !== value || value === "" || !/^[0-9]+$/.test(value)) {
    throw new MoneyError(
      "INVALID_MONEY_FORMAT",
      `Invalid lexical minor units format: '${value}'`,
    );
  }

  const parsed = BigInt(value);
  return validateMoneyMinor(parsed, currency);
}

export type ParsedDecimal = Readonly<{
  integerPart: bigint;
  fractionalDigits: string;
  scale: number;
  raw: bigint;
}>;

/**
 * Lexically validates and parses a non-negative decimal string.
 * Strictly forbids scientific notation (e/E), thousand separators (comma/dots as thousand),
 * whitespace, signs (+/-), NaN, Infinity.
 */
export function parseDecimal(value: string): ParsedDecimal {
  if (typeof value !== "string") {
    throw new MoneyError(
      "INVALID_DECIMAL_TYPE",
      `Expected string, got ${typeof value}`,
    );
  }

  if (value.trim() !== value) {
    throw new MoneyError(
      "INVALID_DECIMAL_FORMAT",
      `Decimal string must not contain leading or trailing whitespace: '${value}'`,
    );
  }

  if (value === "" || !/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value)) {
    throw new MoneyError(
      "INVALID_DECIMAL_FORMAT",
      `Invalid lexical decimal string format: '${value}'`,
    );
  }

  const parts = value.split(".");
  const integerPartStr = parts[0] ?? "0";
  const fractionalDigits = parts[1] ?? "";
  const scale = fractionalDigits.length;
  const integerPart = BigInt(integerPartStr);
  const raw = BigInt(integerPartStr + fractionalDigits);

  return {
    integerPart,
    fractionalDigits,
    scale,
    raw,
  };
}

/**
 * Resolves the quantity scale for a given unit.
 * Standard units: UN=0, M=3, KG=3, H=2.
 * Other units require configuredScale in [0, 6].
 */
export function resolveUnitScale(
  unit: string,
  configuredScale?: number | null,
): number {
  const normalizedUnit = unit.trim().toUpperCase();

  const standardScale = STANDARD_UNIT_SCALES[normalizedUnit as StandardUnit];

  if (configuredScale !== undefined && configuredScale !== null) {
    if (
      !Number.isInteger(configuredScale) ||
      configuredScale < 0 ||
      configuredScale > 6
    ) {
      throw new MoneyError(
        "INVALID_QUANTITY_SCALE",
        `Configured quantity scale must be an integer between 0 and 6, got ${configuredScale}`,
      );
    }
    if (standardScale !== undefined && configuredScale !== standardScale) {
      throw new MoneyError(
        "INVALID_QUANTITY_SCALE",
        `Unit '${normalizedUnit}' requires quantity scale ${standardScale}, got ${configuredScale}`,
      );
    }
    return configuredScale;
  }

  if (standardScale !== undefined) {
    return standardScale;
  }

  throw new MoneyError(
    "MISSING_QUANTITY_SCALE",
    `Unit '${unit}' is not a standard unit (UN, M, KG, H) and requires explicit configuredScale (0..6)`,
  );
}

/** Formats BRL minor units without passing through JavaScript Number. */
export function formatMoneyMinor(value: bigint | string): string {
  const minor = typeof value === "bigint" ? value : BigInt(value);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const major = absolute / 100n;
  const cents = (absolute % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${major.toString()},${cents}`;
}

export type ValidatedQuantity = Readonly<{
  unit: string;
  scale: number;
  raw: bigint;
  normalizedString: string;
}>;

/**
 * Validates a quantity decimal string for a specific unit and scale.
 * Strictly rejects extra fractional digits beyond the allowed scale (no silent rounding!).
 * Strictly rejects negative quantities, NaN, Infinity, exponents.
 */
export function validateQuantity(
  quantityStr: string,
  unit: string,
  configuredScale?: number | null,
): ValidatedQuantity {
  const scale = resolveUnitScale(unit, configuredScale);
  const parsed = parseDecimal(quantityStr);

  if (parsed.scale > scale) {
    throw new MoneyError(
      "EXCESS_QUANTITY_PRECISION",
      `Quantity '${quantityStr}' has ${parsed.scale} decimal places, but unit '${unit}' scale is ${scale}. Silent rounding is forbidden.`,
    );
  }

  // Normalize raw value to the expected scale (shift right by scale - parsed.scale)
  const scaleDifference = scale - parsed.scale;
  const rawNormalized =
    scaleDifference === 0
      ? parsed.raw
      : parsed.raw * 10n ** BigInt(scaleDifference);

  // Build canonical string representation with exact scale decimal places
  let normalizedString: string;
  if (scale === 0) {
    normalizedString = parsed.integerPart.toString();
  } else {
    const paddedFraction = parsed.fractionalDigits.padEnd(scale, "0");
    normalizedString = `${parsed.integerPart}.${paddedFraction}`;
  }

  return {
    unit: unit.trim().toUpperCase(),
    scale,
    raw: rawNormalized,
    normalizedString,
  };
}

export type LineSubtotalInput = Readonly<{
  quantity: string;
  unit: string;
  unitPriceMinor: bigint;
  currency?: string;
  configuredScale?: number | null;
}>;

/**
 * Calculates line subtotal using single HALF_UP rounding:
 * subtotal = floor(q * price + 0.5) minor units.
 *
 * Implemented using exact integer arithmetic:
 * With q = raw / 10^scale:
 * numerator = raw * unitPriceMinor
 * denominator = 10^scale
 * quotient = numerator / denominator
 * remainder = numerator % denominator
 * If 2 * remainder >= denominator then quotient + 1 else quotient.
 */
export function calculateLineSubtotal(input: LineSubtotalInput): bigint {
  const currency = input.currency ?? CURRENCY_BRL;
  assertCurrency(currency);
  validateMoneyMinor(input.unitPriceMinor, currency);

  const quantity = validateQuantity(
    input.quantity,
    input.unit,
    input.configuredScale,
  );

  if (quantity.scale === 0) {
    const subtotal = quantity.raw * input.unitPriceMinor;
    return validateMoneyMinor(subtotal, currency);
  }

  const denominator = 10n ** BigInt(quantity.scale);
  const numerator = quantity.raw * input.unitPriceMinor;
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;

  let subtotal = quotient;
  if (2n * remainder >= denominator) {
    subtotal = quotient + 1n;
  }

  return validateMoneyMinor(subtotal, currency);
}

export type LineNetInput = Readonly<{
  subtotalMinor: bigint;
  discountMinor: bigint;
  currency?: string;
}>;

/**
 * Calculates net line total by subtracting integer discount after HALF_UP rounding.
 * Rejects discounts greater than the subtotal ("desconto superior ao subtotal falha").
 */
export function calculateLineNet(input: LineNetInput): bigint {
  const currency = input.currency ?? CURRENCY_BRL;
  assertCurrency(currency);
  validateMoneyMinor(input.subtotalMinor, currency);
  validateMoneyMinor(input.discountMinor, currency);

  if (input.discountMinor > input.subtotalMinor) {
    throw new MoneyError(
      "DISCOUNT_EXCEEDS_SUBTOTAL",
      `Line discount ${input.discountMinor} exceeds subtotal ${input.subtotalMinor}`,
    );
  }

  return input.subtotalMinor - input.discountMinor;
}

export type RateioItemInput = Readonly<{
  id: string;
  position: number;
  weight: bigint;
}>;

export type RateioItemResult = Readonly<{
  id: string;
  position: number;
  amountMinor: bigint;
}>;

export type DistributeAmountInput = Readonly<{
  totalAmountMinor: bigint;
  items: readonly RateioItemInput[];
  currency?: string;
}>;

/**
 * Deterministic rate distribution (MONEY-001 rateio):
 * Uses the Hamilton-Hare method (integer quotient + largest remainders).
 * Tie-breaking rules from contract:
 * 1. Highest remainder first
 * 2. Tie-break: position ascending
 * 3. Tie-break: id (UUID) ascending (lexicographical)
 *
 * Invariant: Sum of distributed parts must equal totalAmountMinor exactly.
 */
export function distributeAmount(
  input: DistributeAmountInput,
): RateioItemResult[] {
  const currency = input.currency ?? CURRENCY_BRL;
  assertCurrency(currency);
  validateMoneyMinor(input.totalAmountMinor, currency);

  if (input.items.length === 0) {
    if (input.totalAmountMinor === 0n) return [];
    throw new MoneyError(
      "EMPTY_DISTRIBUTION_TARGET",
      "Cannot distribute non-zero amount across zero items",
    );
  }

  let totalWeight = 0n;
  for (const item of input.items) {
    if (item.weight < 0n) {
      throw new MoneyError(
        "NEGATIVE_WEIGHT",
        `Rate distribution weight cannot be negative for item ${item.id}: ${item.weight}`,
      );
    }
    totalWeight += item.weight;
  }

  if (totalWeight === 0n) {
    if (input.totalAmountMinor === 0n) {
      return input.items.map((item) => ({
        id: item.id,
        position: item.position,
        amountMinor: 0n,
      }));
    }
    throw new MoneyError(
      "ZERO_TOTAL_WEIGHT",
      "Cannot distribute positive amount across items with zero total weight",
    );
  }

  type Intermediate = {
    index: number;
    id: string;
    position: number;
    baseQuota: bigint;
    remainder: bigint;
  };

  const intermediates: Intermediate[] = [];
  let allocatedSum = 0n;

  for (let i = 0; i < input.items.length; i++) {
    const item = input.items[i]!;
    const product = input.totalAmountMinor * item.weight;
    const baseQuota = product / totalWeight;
    const remainder = product % totalWeight;

    allocatedSum += baseQuota;
    intermediates.push({
      index: i,
      id: item.id,
      position: item.position,
      baseQuota,
      remainder,
    });
  }

  const remainderUnits = Number(input.totalAmountMinor - allocatedSum);
  if (remainderUnits < 0 || remainderUnits > input.items.length) {
    throw new MoneyError(
      "DISTRIBUTION_INTERNAL_ERROR",
      `Unexpected remainder units count: ${remainderUnits}`,
    );
  }

  // Sort candidates for remaining unit distribution
  // 1. Remainder descending
  // 2. Position ascending
  // 3. ID ascending (lexicographical)
  const ranked = [...intermediates].sort((a, b) => {
    if (b.remainder !== a.remainder) {
      return b.remainder > a.remainder ? 1 : -1;
    }
    if (a.position !== b.position) {
      return a.position - b.position;
    }
    return a.id.localeCompare(b.id);
  });

  const bonusAwardedIndices = new Set<number>();
  for (let i = 0; i < remainderUnits; i++) {
    bonusAwardedIndices.add(ranked[i]!.index);
  }

  const results: RateioItemResult[] = intermediates.map((inter) => ({
    id: inter.id,
    position: inter.position,
    amountMinor:
      inter.baseQuota + (bonusAwardedIndices.has(inter.index) ? 1n : 0n),
  }));

  // Verify invariant: sum(allocated) === totalAmountMinor
  const finalSum = results.reduce((acc, curr) => acc + curr.amountMinor, 0n);
  if (finalSum !== input.totalAmountMinor) {
    throw new MoneyError(
      "DISTRIBUTION_SUM_MISMATCH",
      `Distributed sum ${finalSum} does not match original total ${input.totalAmountMinor}`,
    );
  }

  return results;
}
