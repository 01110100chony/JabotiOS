import { afterEach, expect, test, vi } from "vitest";
const mocks = vi.hoisted(() => ({ run: vi.fn(), pool: {} }));
vi.mock("../../src/server/db/pool", () => ({
  getSystemPool: () => mocks.pool,
}));
vi.mock("../../src/server/platform/outbox-runner", () => ({
  runOutboxBatch: mocks.run,
}));
import { GET } from "../../src/app/api/internal/outbox/route";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  mocks.run.mockReset();
});
test("authorized cron route awaits batch completion and returns aggregate counters only", async () => {
  const secret = "s".repeat(40);
  vi.stubEnv("CRON_SECRET", secret);
  vi.spyOn(console, "info").mockImplementation(() => {});
  let resolve:
    | ((r: {
        claimed: number;
        done: number;
        retried: number;
        terminal: number;
        stale: number;
      }) => void)
    | undefined;
  mocks.run.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  let settled = false;
  const response = GET(
    new Request("https://example.test/api/internal/outbox", {
      headers: { authorization: `Bearer ${secret}` },
    }),
  ).then((r) => {
    settled = true;
    return r;
  });
  await Promise.resolve();
  expect(settled).toBe(false);
  expect(mocks.run).toHaveBeenCalledWith(mocks.pool);
  if (!resolve) throw new Error("runner not awaited");
  resolve({ claimed: 1, done: 1, retried: 0, terminal: 0, stale: 0 });
  const result = await response;
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({
    claimed: 1,
    done: 1,
    retried: 0,
    terminal: 0,
    stale: 0,
  });
  expect(result.headers.get("cache-control")).toBe("no-store");
});
test("batch failure is awaited and returns sanitized 503", async () => {
  vi.stubEnv("CRON_SECRET", "s".repeat(40));
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.run.mockRejectedValue(new Error("sensitive internal details"));
  const response = await GET(
    new Request("https://example.test/api/internal/outbox", {
      headers: { authorization: `Bearer ${"s".repeat(40)}` },
    }),
  );
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "OUTBOX_RUN_FAILED" });
});
