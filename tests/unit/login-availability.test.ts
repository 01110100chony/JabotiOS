import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  origin: vi.fn(),
  consume: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("../../src/server/auth/session", () => ({
  assertSameOriginAction: mocks.origin,
}));
vi.mock("../../src/server/auth/rate-limit", () => ({
  consumeLoginAttempt: mocks.consume,
  clearLoginAttempts: mocks.clear,
}));
vi.mock("../../src/server/auth/supabase", () => ({
  createSupabaseServerClient: async () => ({
    auth: { signInWithPassword: mocks.signIn },
  }),
  clearSupabaseSessionCookies: vi.fn(),
}));
import { loginAction } from "../../src/app/actions/auth";

beforeEach(() => {
  mocks.signIn.mockReset();
  mocks.origin.mockReset().mockResolvedValue(undefined);
  mocks.consume.mockReset().mockReturnValue(true);
  mocks.clear.mockReset();
});

function input() {
  const form = new FormData();
  form.set("email", "synthetic@example.test");
  form.set("password", "synthetic-password");
  form.set("next", "/organizations");
  return form;
}

test.each([
  {
    status: 400,
    error: new AuthApiError(
      "sensitive synthetic provider detail",
      400,
      "invalid_credentials",
    ),
    destination: "invalid_credentials",
  },
  ...[0, 503, 504].map((status) => ({
    status,
    error: new AuthRetryableFetchError(
      "sensitive synthetic provider detail",
      status,
    ),
    destination: "auth_unavailable",
  })),
])(
  "login rejects provider status $status with a generic accurate message and retains its attempt limit",
  async ({ error, destination }) => {
    mocks.signIn.mockResolvedValue({ error });
    await expect(loginAction(input())).rejects.toThrow(
      `REDIRECT:/login?error=${destination}`,
    );
    expect(mocks.consume).toHaveBeenCalledOnce();
    expect(mocks.clear).not.toHaveBeenCalled();
  },
);

test("unavailable login never bypasses a denied attempt limit", async () => {
  mocks.consume.mockReturnValue(false);
  await expect(loginAction(input())).rejects.toThrow(
    "REDIRECT:/login?error=rate_limited",
  );
  expect(mocks.signIn).not.toHaveBeenCalled();
  expect(mocks.clear).not.toHaveBeenCalled();
});

test("successful login clears only its attempt key and keeps the internal destination", async () => {
  mocks.signIn.mockResolvedValue({ error: null });
  await expect(loginAction(input())).rejects.toThrow("REDIRECT:/organizations");
  expect(mocks.clear).toHaveBeenCalledExactlyOnceWith(
    "unknown:synthetic@example.test",
  );
});
