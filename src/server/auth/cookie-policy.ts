import "server-only";
import { createHash } from "node:crypto";
import { combineChunks, stringFromBase64URL } from "@supabase/ssr";

export function authCookieOptions(providerUrl: string) {
  const provider = new URL(providerUrl);
  const prefix = provider.hostname.split(".")[0];
  if (!prefix) throw Error("AUTH_CONFIGURATION_INVALID");
  // Cookie scope ignores ports. Local/LAN/nonstandard providers must not share
  // the SDK's hostname-prefix key; ordinary hosted Supabase keys stay unchanged.
  const scoped =
    provider.port !== "" ||
    provider.hostname === "localhost" ||
    /^[0-9.]+$/u.test(provider.hostname) ||
    provider.hostname.startsWith("[");
  const identity = scoped
    ? createHash("sha256").update(provider.origin).digest("hex").slice(0, 32)
    : prefix;
  return {
    name: `sb-${identity}-auth-token`,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };
}

export function isOwnSessionCookie(name: string, key: string): boolean {
  return (
    name === key ||
    (name.startsWith(`${key}.`) && /^\d+$/u.test(name.slice(key.length + 1)))
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function malformedSessionCookie(
  key: string,
  cookies: ReadonlyArray<{ name: string; value: string }>,
): Promise<boolean> {
  const raw = await combineChunks(
    key,
    (name) => cookies.find((cookie) => cookie.name === name)?.value,
  );
  if (raw === null)
    return cookies.some((cookie) => isOwnSessionCookie(cookie.name, key));
  // Structure only, using the pinned SSR encoding/chunk utilities. Decoded claims
  // never establish identity: protected BFF requests must still call getUser.
  try {
    const session: unknown = JSON.parse(
      raw.startsWith("base64-") ? stringFromBase64URL(raw.slice(7)) : raw,
    );
    if (
      !record(session) ||
      typeof session.access_token !== "string" ||
      typeof session.refresh_token !== "string" ||
      typeof session.expires_at !== "number" ||
      !Number.isFinite(session.expires_at)
    )
      return true;
    const parts = session.access_token.split(".");
    const [headerPart, claimsPart, signature] = parts;
    if (
      parts.length !== 3 ||
      !headerPart ||
      !claimsPart ||
      !signature ||
      parts.some((part) => !/^[A-Za-z0-9_-]+$/u.test(part))
    )
      return true;
    const header: unknown = JSON.parse(stringFromBase64URL(headerPart));
    const claims: unknown = JSON.parse(stringFromBase64URL(claimsPart));
    return (
      !record(header) ||
      typeof header.alg !== "string" ||
      !(
        header.alg.startsWith("HS") ||
        header.alg === "RS256" ||
        header.alg === "ES256"
      ) ||
      !record(claims) ||
      typeof claims.exp !== "number" ||
      !Number.isFinite(claims.exp)
    );
  } catch {
    return true;
  }
}
