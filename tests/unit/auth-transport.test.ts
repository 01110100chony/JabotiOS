import { randomUUID } from "node:crypto";

import { describe, expect, test } from "vitest";

import {
  requestOriginMatchesHost,
  safeInternalPath,
} from "../../src/server/auth/redirect";
import {
  clearLoginAttempts,
  consumeLoginAttempt,
} from "../../src/server/auth/rate-limit";

describe("M2.2 authentication transport guards", () => {
  test("allows only internal callback destinations", () => {
    expect(safeInternalPath("/organizations?from=callback")).toBe(
      "/organizations?from=callback",
    );
    expect(safeInternalPath("https://evil.example/steal")).toBe(
      "/organizations",
    );
    expect(safeInternalPath("//evil.example/steal")).toBe("/organizations");
    expect(safeInternalPath("/\\evil.example/steal")).toBe("/organizations");
  });

  test("requires a valid same-host action origin", () => {
    expect(requestOriginMatchesHost("https://app.example", "app.example")).toBe(
      true,
    );
    expect(
      requestOriginMatchesHost("https://evil.example", "app.example"),
    ).toBe(false);
    expect(requestOriginMatchesHost(null, "app.example")).toBe(false);
    expect(requestOriginMatchesHost("invalid", "app.example")).toBe(false);
  });

  test("bounds login attempts and resets the window", () => {
    const key = randomUUID();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(consumeLoginAttempt(key, 1_000)).toBe(true);
    }
    expect(consumeLoginAttempt(key, 1_000)).toBe(false);
    expect(consumeLoginAttempt(key, 301_001)).toBe(true);
    clearLoginAttempts(key);
    expect(consumeLoginAttempt(key, 301_001)).toBe(true);
  });
});
