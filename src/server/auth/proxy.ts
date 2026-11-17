import "server-only";

import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import {
  authCookieOptions,
  isOwnSessionCookie,
  malformedSessionCookie,
} from "./cookie-policy";

export async function refreshAuthSession(
  request: NextRequest,
): Promise<NextResponse> {
  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const cookieOptions = authCookieOptions(url);
  if (
    await malformedSessionCookie(cookieOptions.name, request.cookies.getAll())
  ) {
    const invalid = request.cookies
      .getAll()
      .filter(({ name }) => isOwnSessionCookie(name, cookieOptions.name));
    for (const { name } of invalid) request.cookies.delete(name);
    response = NextResponse.next({ request });
    for (const { name } of invalid)
      response.cookies.set({ ...cookieOptions, name, value: "", maxAge: 0 });
  }
  const supabase = createServerClient(url, publishableKey, {
    cookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, responseHeaders) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        Object.entries(responseHeaders).forEach(([name, value]) => {
          response.headers.set(name, value);
        });
      },
    },
  });

  try {
    await supabase.auth.getClaims();
  } catch {
    // Refresh/claims verification in the proxy grants no access. Keep cookies on
    // operational/SDK failures; each protected BFF request still requires getUser.
    // In particular, a malformed old session must not block password sign-in.
    console.warn("auth.proxy.claims_unavailable");
  }
  if (
    request.nextUrl.pathname.startsWith("/organizations") ||
    request.nextUrl.pathname.startsWith("/o/")
  ) {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}
