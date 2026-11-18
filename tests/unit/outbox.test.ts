import { expect, test } from "vitest";
import { retryDelayMs } from "../../src/server/platform/outbox";
test("retry backoff stays in each exact base plus uniform 0–20% range", () => {
  const bases = [15, 30, 60, 120, 240, 480, 900, 900];
  for (const [i, base] of bases.entries())
    for (let sample = 0; sample < 30; sample++) {
      const delay = retryDelayMs(i + 1);
      expect(delay).toBeGreaterThanOrEqual(base * 1000);
      expect(delay).toBeLessThanOrEqual(base * 1200);
    }
  expect(() => retryDelayMs(0)).toThrow("INVALID_RETRY_ATTEMPT");
});
