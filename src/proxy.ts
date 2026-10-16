import { NextResponse, type NextRequest } from "next/server";

import { refreshAuthSession } from "@/server/auth/proxy";

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/api/internal/outbox")
    return NextResponse.next({ request });
  return refreshAuthSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
