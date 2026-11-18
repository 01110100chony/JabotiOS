import { afterEach, beforeEach, expect, test, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  origin: vi.fn(),
  resolve: vi.fn(),
  create: vi.fn(),
  run: vi.fn(),
  pool: {},
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../src/server/auth/session", () => ({
  requireVerifiedSession: mocks.session,
  assertSameOriginAction: mocks.origin,
}));
vi.mock("../../src/server/access/organization-context", () => ({
  resolveOrganizationBySlug: mocks.resolve,
}));
vi.mock("../../src/server/db/pool", () => ({
  getApplicationPool: () => mocks.pool,
}));
vi.mock("../../src/server/customers-sales/crm-commands", () => ({
  createCustomer: mocks.create,
}));
vi.mock("../../src/server/ai/orchestrator", () => ({ runCopilot: mocks.run }));
import {
  copilotAction,
  approveCopilotCustomerAction,
} from "../../src/app/actions/copilot";
import { signProposal } from "../../src/server/ai/proposals";
const scope = { organizationId: "A", verifiedUserId: "U" };
beforeEach(() => {
  vi.stubEnv("JABOTIOS_AI_ENABLED", "true");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  vi.stubEnv("ANTHROPIC_MODEL", "test");
  vi.stubEnv("JABOTIOS_AI_PROVIDER", "anthropic");
  vi.stubEnv("JABOTIOS_AI_PROPOSAL_SECRET", "t".repeat(43));
  vi.stubEnv("JABOTIOS_AI_FALLBACK", "");
  mocks.session.mockResolvedValue({ userId: "U" });
  mocks.origin.mockResolvedValue(undefined);
  mocks.resolve.mockResolvedValue({ id: "A", slug: "team", role: "OWNER" });
  mocks.run.mockResolvedValue({ text: "test" });
  mocks.create.mockResolvedValue({ entityId: "customer", replayed: false });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
test("missing session or invalid request origin never calls provider or domain", async () => {
  mocks.session.mockRejectedValueOnce(Error("UNAUTHENTICATED"));
  expect(await copilotAction("team", "x", "auto")).toEqual({
    ok: false,
    error: "UNAUTHENTICATED",
  });
  mocks.origin.mockRejectedValueOnce(Error("INVALID_REQUEST_ORIGIN"));
  expect(await approveCopilotCustomerAction("team", "x", true)).toEqual({
    ok: false,
    error: "INVALID_REQUEST_ORIGIN",
  });
  expect(mocks.run).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});
test("worker, revoked membership and foreign slug fail server-side", async () => {
  for (const org of [undefined, { id: "A", slug: "team", role: "WORKER" }]) {
    mocks.resolve.mockResolvedValueOnce(org);
    expect(await copilotAction("team", "x", "auto")).toEqual({
      ok: false,
      error: "AI_FORBIDDEN",
    });
  }
  expect(mocks.run).not.toHaveBeenCalled();
});
test("production guard and missing approval block calls", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(await copilotAction("team", "x", "auto")).toEqual({
    ok: false,
    error: "AI_DISABLED",
  });
  vi.stubEnv("NODE_ENV", "test");
  expect(await approveCopilotCustomerAction("team", "ignored", false)).toEqual({
    ok: false,
    error: "AI_APPROVAL_REQUIRED",
  });
  expect(mocks.create).not.toHaveBeenCalled();
});
test("unavailable fallback does not break primary; explicit selection disables switching", async () => {
  vi.stubEnv("JABOTIOS_AI_FALLBACK", "openai");
  vi.stubEnv("OPENAI_API_KEY", "");
  expect((await copilotAction("team", "x", "auto")).ok).toBe(true);
  expect(mocks.run.mock.calls[0]?.[0].fallback).toBeUndefined();
  vi.stubEnv("OPENAI_API_KEY", "x");
  vi.stubEnv("OPENAI_MODEL", "test");
  expect((await copilotAction("team", "x", "anthropic")).ok).toBe(true);
  expect(mocks.run.mock.calls[1]?.[0].fallback).toBeUndefined();
  await copilotAction("team", "x", "auto");
  expect(mocks.run.mock.calls[2]?.[0].fallback.id).toBe("openai");
});
test("approval reconstructs trusted actor, revalidates signature and reuses operation ID", async () => {
  const proposal = signProposal(
    { displayName: "Sintético", kind: "PERSON" },
    scope,
  );
  expect(
    (await approveCopilotCustomerAction("team", proposal.token, true)).ok,
  ).toBe(true);
  expect(
    (await approveCopilotCustomerAction("team", proposal.token, true)).ok,
  ).toBe(true);
  expect(mocks.create.mock.calls[0]?.[1]).toMatchObject({
    ...scope,
    displayName: "Sintético",
    kind: "PERSON",
  });
  expect(mocks.create.mock.calls[0]?.[1].clientOperationId).toBe(
    mocks.create.mock.calls[1]?.[1].clientOperationId,
  );
  mocks.resolve.mockResolvedValueOnce({ id: "B", slug: "team", role: "OWNER" });
  expect(
    await approveCopilotCustomerAction("team", proposal.token, true),
  ).toEqual({ ok: false, error: "AI_PROPOSAL_INVALID" });
  expect(mocks.create).toHaveBeenCalledTimes(2);
});
