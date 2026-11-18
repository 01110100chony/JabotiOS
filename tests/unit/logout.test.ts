import { afterEach, beforeEach, expect, test, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  signOut: vi.fn(),
  origin: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...mocks.jar].map(([name, value]) => ({ name, value })),
    delete: (name: string) => mocks.jar.delete(name),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { signOut: mocks.signOut } }),
}));
vi.mock("../../src/server/auth/session", () => ({
  assertSameOriginAction: mocks.origin,
  verifiedSessionOrNull: async () => null,
}));
import { logoutAction } from "../../src/app/actions/auth";

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://audit-project.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "synthetic-public-key");
  mocks.jar.clear();
  for (const name of [
    "sb-audit-project-auth-token",
    "sb-audit-project-auth-token.0",
    "sb-audit-project-auth-token.1",
    "sb-other-auth-token",
    "sb-audit-project-auth-token.unrelated",
    "theme",
    "jabotios-active-organization",
  ])
    mocks.jar.set(name, "synthetic");
  mocks.origin.mockReset().mockResolvedValue(undefined);
  mocks.signOut.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test.each(["error-result", "exception"])(
  "logout clears own credentials even when identity is unavailable and signout returns %s",
  async (failure) => {
    if (failure === "exception")
      mocks.signOut.mockRejectedValue(new Error("provider unavailable"));
    else
      mocks.signOut.mockResolvedValue({
        error: new Error("provider unavailable"),
      });
    await expect(logoutAction()).rejects.toThrow(
      "REDIRECT:/login?logged_out=1",
    );
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect([...mocks.jar.keys()].sort()).toEqual([
      "sb-audit-project-auth-token.unrelated",
      "sb-other-auth-token",
      "theme",
    ]);
  },
);

test("cross-origin logout cannot clear credentials or invoke the provider", async () => {
  mocks.origin.mockRejectedValue(new Error("INVALID_REQUEST_ORIGIN"));
  await expect(logoutAction()).rejects.toThrow("INVALID_REQUEST_ORIGIN");
  expect(mocks.signOut).not.toHaveBeenCalled();
  expect(mocks.jar.has("sb-audit-project-auth-token.0")).toBe(true);
});
