import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { safeInternalPath } from "@/server/auth/redirect";
import { createSupabaseRouteClient } from "@/server/auth/supabase";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const nextPath = safeInternalPath(request.nextUrl.searchParams.get("next"));
  const code = request.nextUrl.searchParams.get("code");
  if (!code || code.length > 2048) {
    const errorResponse = NextResponse.redirect(
      new URL("/login?error=callback", request.url),
    );
    errorResponse.headers.set("Cache-Control", "private, no-store");
    return errorResponse;
  }

  const response = NextResponse.redirect(new URL(nextPath, request.url));
  response.headers.set("Cache-Control", "private, no-store");
  const supabase = createSupabaseRouteClient(request, response);
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    const errorResponse = NextResponse.redirect(
      new URL("/login?error=callback", request.url),
    );
    errorResponse.headers.set("Cache-Control", "private, no-store");
    return errorResponse;
  }
  return response;
}
