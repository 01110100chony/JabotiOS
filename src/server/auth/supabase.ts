import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { authCookieOptions, isOwnSessionCookie } from "./cookie-policy";

function authConfiguration(): { url: string; publishableKey: string } {
  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error("AUTH_CONFIGURATION_MISSING");
  }
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" &&
    parsed.hostname !== "127.0.0.1" &&
    parsed.hostname !== "localhost"
  ) {
    throw new Error("AUTH_CONFIGURATION_INVALID");
  }
  return { url: parsed.origin, publishableKey };
}

export async function createSupabaseServerClient() {
  const configuration = authConfiguration();
  const cookieStore = await cookies();

  return createServerClient(configuration.url, configuration.publishableKey, {
    cookieOptions: authCookieOptions(configuration.url),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, options);
        });
      },
    },
  });
}

export async function clearSupabaseSessionCookies(): Promise<void> {
  const configuration = authConfiguration();
  const storageKey = authCookieOptions(configuration.url).name;
  const cookieStore = await cookies();
  for (const { name } of cookieStore.getAll()) {
    if (isOwnSessionCookie(name, storageKey)) {
      cookieStore.delete(name);
    }
  }
}

export function createSupabaseRouteClient(
  request: NextRequest,
  response: NextResponse,
) {
  const configuration = authConfiguration();
  return createServerClient(configuration.url, configuration.publishableKey, {
    cookieOptions: authCookieOptions(configuration.url),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, responseHeaders) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        Object.entries(responseHeaders).forEach(([name, value]) => {
          response.headers.set(name, value);
        });
      },
    },
  });
}

export function supabaseConfigurationAvailable(): boolean {
  return Boolean(
    process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY,
  );
}
