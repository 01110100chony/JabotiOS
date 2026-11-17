import { randomUUID } from "node:crypto";
import type { CookieOptions } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  createSupabaseRouteClient,
  createSupabaseServerClient,
} from "../../src/server/auth/supabase";
import { refreshAuthSession } from "../../src/server/auth/proxy";
import { GET as callback } from "../../src/app/auth/callback/route";

const jar = vi.hoisted(
  () =>
    new Map<
      string,
      {
        name: string;
        value: string;
        options: CookieOptions;
      }
    >(),
);
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar.values()],
    set: (name: string, value: string, options: CookieOptions) => {
      jar.set(name, { name, value, options });
    },
  }),
}));

const storageKey = "sb-audit-project-auth-token";
const user = {
  id: randomUUID(),
  aud: "authenticated",
  role: "authenticated",
  email: "synthetic@example.test",
  created_at: "2026-10-01T12:00:00Z",
};
function session(expiresAt: number) {
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      aud: "authenticated",
      role: "authenticated",
      exp: expiresAt,
    }),
  ).toString("base64url");
  return {
    access_token: `${header}.${payload}.c3ludGhldGlj`,
    refresh_token: "synthetic-refresh-token",
    token_type: "bearer",
    expires_in: expiresAt - Math.floor(Date.now() / 1000),
    expires_at: expiresAt,
    user,
  };
}

beforeEach(() => {
  jar.clear();
  vi.stubEnv("SUPABASE_URL", "https://audit-project.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "synthetic-public-key");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = new URL(
        typeof input === "string" || input instanceof URL ? input : input.url,
      );
      if (url.pathname === "/auth/v1/token")
        return Response.json(session(Math.floor(Date.now() / 1000) + 3600));
      if (url.pathname === "/auth/v1/user") return Response.json(user);
      throw Error("UNEXPECTED_SYNTHETIC_AUTH_REQUEST");
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test.each(["production", "development"])(
  "SSR sign-in keeps session tokens HttpOnly and uses the app %s transport policy",
  async (mode) => {
    vi.stubEnv("NODE_ENV", mode);
    const client = await createSupabaseServerClient();
    const result = await client.auth.signInWithPassword({
      email: user.email,
      password: "synthetic-password",
    });
    expect(result.error).toBeNull();
    const cookies = [...jar.values()].filter((cookie) =>
      cookie.name.startsWith(storageKey),
    );
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies) {
      expect(cookie.options).toMatchObject({
        httpOnly: true,
        secure: mode === "production",
        sameSite: "lax",
        path: "/",
      });
      expect(cookie.value).toBeTruthy();
    }
  },
);

test.each(["production", "development"])(
  "route sign-in preserves protected session cookie attributes in %s",
  async (mode) => {
    vi.stubEnv("NODE_ENV", mode);
    const response = NextResponse.next();
    const client = createSupabaseRouteClient(
      new NextRequest("https://app.example/auth/callback"),
      response,
    );
    const result = await client.auth.signInWithPassword({
      email: user.email,
      password: "synthetic-password",
    });
    expect(result.error).toBeNull();
    const cookies = response.cookies
      .getAll()
      .filter((cookie) => cookie.name.startsWith(storageKey));
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies)
      expect(cookie).toMatchObject({
        httpOnly: true,
        secure: mode === "production",
        sameSite: "lax",
        path: "/",
      });
  },
);

test.each(["production", "development"])(
  "proxy refresh cannot downgrade protected session cookies in %s",
  async (mode) => {
    vi.stubEnv("NODE_ENV", mode);
    const request = new NextRequest("https://app.example/organizations");
    request.cookies.set(
      storageKey,
      `base64-${Buffer.from(JSON.stringify(session(Math.floor(Date.now() / 1000) - 3600))).toString("base64url")}`,
    );
    const response = await refreshAuthSession(request);
    const cookies = response.cookies
      .getAll()
      .filter((cookie) => cookie.name.startsWith(storageKey));
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies)
      expect(cookie).toMatchObject({
        httpOnly: true,
        secure: mode === "production",
        sameSite: "lax",
        path: "/",
      });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  },
);

test("PKCE callback retains protected cookies and an internal destination", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const request = new NextRequest(
    "https://app.example/auth/callback?code=synthetic-code&next=/organizations",
  );
  request.cookies.set(
    `${storageKey}-code-verifier`,
    `base64-${Buffer.from(JSON.stringify("synthetic-verifier")).toString("base64url")}`,
  );
  const response = await callback(request);
  expect(response.headers.get("location")).toBe(
    "https://app.example/organizations",
  );
  expect(response.headers.get("cache-control")).toBe(
    "private, no-cache, no-store, must-revalidate, max-age=0",
  );
  const cookies = response.cookies
    .getAll()
    .filter((cookie) => cookie.name.startsWith(storageKey));
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies)
    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
    });
});
