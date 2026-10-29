import { generateKeyPairSync, randomUUID } from "node:crypto";
import type { CookieOptions } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { refreshAuthSession } from "../../src/server/auth/proxy";
import {
  clearSupabaseSessionCookies,
  createSupabaseServerClient,
} from "../../src/server/auth/supabase";
import { verifiedSessionOrNull } from "../../src/server/auth/session";

const jar = vi.hoisted(
  () =>
    new Map<string, { name: string; value: string; options?: CookieOptions }>(),
);
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [...jar.values()],
    set: (name: string, value: string, options: CookieOptions) =>
      jar.set(name, { name, value, options }),
    delete: (name: string) => jar.delete(name),
  }),
}));
const userA = {
  id: randomUUID(),
  email: "a@example.test",
  aud: "authenticated",
  created_at: "2026-10-01T12:00:00Z",
};
const userB = { ...userA, id: randomUUID(), email: "b@example.test" };
const encoded = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
function session(user = userA) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${encoded({ alg: "HS256", typ: "JWT" })}.${encoded({ sub: user.id, aud: "authenticated", exp })}.c3ludGhldGlj`,
    refresh_token: "synthetic-refresh",
    expires_at: exp,
    expires_in: 3600,
    token_type: "bearer",
    user,
  };
}
beforeEach(() => {
  jar.clear();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SUPABASE_URL", "https://audit-project.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "synthetic-public-key");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = new URL(
        typeof input === "string" || input instanceof URL ? input : input.url,
      );
      const user = url.port === "55321" ? userB : userA;
      if (url.pathname === "/auth/v1/token")
        return Response.json(session(user));
      if (url.pathname === "/auth/v1/user") return Response.json(user);
      if (url.pathname === "/auth/v1/.well-known/jwks.json")
        return Response.json({
          keys: [
            {
              kid: "synthetic-key",
              kty: "RSA",
              alg: "RS256",
              use: "sig",
              n: "AQAB",
              e: "AQAB",
            },
          ],
        });
      throw Error("UNEXPECTED_SYNTHETIC_AUTH_REQUEST");
    }),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test.each([
  ["http://127.0.0.1:54321", "http://127.0.0.1:55321"],
  ["https://192.168.1.10:54321", "https://192.168.1.10:55321"],
])(
  "local provider %s keeps its session and logout independent from %s",
  async (a, b) => {
    vi.stubEnv("SUPABASE_URL", a);
    const first = await createSupabaseServerClient();
    expect(
      (
        await first.auth.signInWithPassword({
          email: userA.email,
          password: "synthetic-password",
        })
      ).error,
    ).toBeNull();
    vi.stubEnv("SUPABASE_URL", b);
    const second = await createSupabaseServerClient();
    expect(
      (
        await second.auth.signInWithPassword({
          email: userB.email,
          password: "synthetic-password",
        })
      ).error,
    ).toBeNull();
    const families = new Set(
      [...jar.keys()]
        .filter((name) => /^sb-.+-auth-token(?:\.\d+)?$/u.test(name))
        .map((name) => name.replace(/\.\d+$/u, "")),
    );
    expect(families.size).toBe(2);
    vi.stubEnv("SUPABASE_URL", a);
    expect(
      (await (await createSupabaseServerClient()).auth.getSession()).data
        .session?.user.id,
    ).toBe(userA.id);
    await clearSupabaseSessionCookies();
    vi.stubEnv("SUPABASE_URL", b);
    expect(
      (await (await createSupabaseServerClient()).auth.getSession()).data
        .session?.user.id,
    ).toBe(userB.id);
  },
);

test.each([
  ["numeric token", { ...session(), access_token: 123 }],
  [
    "unsupported algorithm",
    {
      ...session(),
      access_token: `${encoded({ alg: "RS512", kid: "synthetic-key" })}.${encoded({ exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`,
    },
  ],
  [
    "invalid header JSON",
    {
      ...session(),
      access_token: `eA.${encoded({ exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`,
    },
  ],
  [
    "null header",
    {
      ...session(),
      access_token: `${encoded(null)}.${encoded({ exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`,
    },
  ],
  [
    "invalid payload JSON",
    { ...session(), access_token: `${encoded({ alg: "HS256" })}.eA.c2ln` },
  ],
  ["invalid cookie JSON", "not-json"],
])(
  "proxy removes only malformed owned chunks (%s), allowing the login route to recover",
  async (_label, value) => {
    const request = new NextRequest("https://app.example/login");
    const wire =
      value === "not-json" ? "base64-bm90LWpzb24" : `base64-${encoded(value)}`;
    request.cookies.set("sb-audit-project-auth-token.0", wire.slice(0, 30));
    request.cookies.set("sb-audit-project-auth-token.1", wire.slice(30));
    request.cookies.set("sb-other-auth-token", "other-project");
    request.cookies.set("sb-audit-project-auth-token.unrelated", "unrelated");
    const response = await refreshAuthSession(request);
    for (const suffix of ["0", "1"]) {
      const name = `sb-audit-project-auth-token.${suffix}`;
      expect(request.cookies.has(name)).toBe(false);
      expect(response.cookies.get(name)).toMatchObject({
        value: "",
        maxAge: 0,
        httpOnly: true,
        secure: true,
        path: "/",
      });
    }
    expect(request.cookies.get("sb-other-auth-token")?.value).toBe(
      "other-project",
    );
    expect(
      request.cookies.get("sb-audit-project-auth-token.unrelated")?.value,
    ).toBe("unrelated");
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  },
);

test("a local ambiguous legacy session cannot block a fresh login or be cleared as another project's session", async () => {
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  const legacy = `base64-${encoded({ ...session(), access_token: 123 })}`;
  const request = new NextRequest("http://127.0.0.1:3260/login");
  request.cookies.set("sb-127-auth-token", legacy);
  jar.set("sb-127-auth-token", { name: "sb-127-auth-token", value: legacy });
  await refreshAuthSession(request);
  expect(request.cookies.get("sb-127-auth-token")?.value).toBe(legacy);
  const client = await createSupabaseServerClient();
  expect(
    (
      await client.auth.signInWithPassword({
        email: userA.email,
        password: "synthetic-password",
      })
    ).error,
  ).toBeNull();
  await clearSupabaseSessionCookies();
  expect(jar.get("sb-127-auth-token")?.value).toBe(legacy);
});

test("proxy preserves a structurally valid session during a transient provider failure", async () => {
  const request = new NextRequest("https://app.example/organizations");
  const value = `base64-${encoded(session())}`;
  request.cookies.set("sb-audit-project-auth-token", value);
  vi.mocked(fetch).mockImplementation(async () =>
    Response.json({ message: "synthetic outage" }, { status: 503 }),
  );
  const response = await refreshAuthSession(request);
  expect(request.cookies.get("sb-audit-project-auth-token")?.value).toBe(value);
  expect(response.cookies.getAll()).toHaveLength(0);
  expect(vi.mocked(fetch)).toHaveBeenCalled();
});

test("ordinary hosted provider keeps its existing cookie namespace", async () => {
  const client = await createSupabaseServerClient();
  expect(
    (
      await client.auth.signInWithPassword({
        email: userA.email,
        password: "synthetic-password",
      })
    ).error,
  ).toBeNull();
  expect(jar.has("sb-audit-project-auth-token")).toBe(true);
});

test("a claims-verifier failure preserves cookies and never grants BFF access, while password login can recover", async () => {
  const key = "sb-audit-project-auth-token";
  const publicKey = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  }).publicKey.export({ format: "jwk" });
  const value = `base64-${encoded({ ...session(), access_token: `${encoded({ alg: "RS256", kid: "synthetic-mismatch" })}.${encoded({ exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln` })}`;
  const request = new NextRequest("https://app.example/organizations");
  request.cookies.set(key, value);
  jar.set(key, { name: key, value });
  vi.mocked(fetch).mockImplementation(async (input: string | URL | Request) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    if (url.pathname === "/auth/v1/.well-known/jwks.json")
      return Response.json({
        keys: [
          { ...publicKey, alg: "ES256", kid: "synthetic-mismatch", use: "sig" },
        ],
      });
    if (url.pathname === "/auth/v1/user")
      return Response.json(
        { message: "synthetic invalid JWT", code: "bad_jwt" },
        { status: 401 },
      );
    if (url.pathname === "/auth/v1/token") return Response.json(session());
    throw Error("UNEXPECTED_SYNTHETIC_AUTH_REQUEST");
  });
  const response = await refreshAuthSession(request);
  expect(request.cookies.get(key)?.value).toBe(value);
  expect(response.cookies.getAll()).toHaveLength(0);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(console.warn).toHaveBeenCalledWith("auth.proxy.claims_unavailable");
  expect(await verifiedSessionOrNull()).toBeNull();
  const client = await createSupabaseServerClient();
  expect(
    (
      await client.auth.signInWithPassword({
        email: userA.email,
        password: "synthetic-password",
      })
    ).error,
  ).toBeNull();
  expect(jar.get(key)?.value).not.toBe(value);
});
