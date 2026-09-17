import "server-only";

import { headers } from "next/headers";

import { requestOriginMatchesHost } from "./redirect";
import { createSupabaseServerClient } from "./supabase";

export type VerifiedSession = Readonly<{
  userId: string;
  email: string | null;
}>;

export class AuthenticationError extends Error {
  constructor(readonly code: "UNAUTHENTICATED" | "INVALID_REQUEST_ORIGIN") {
    super(code);
    this.name = "AuthenticationError";
  }
}

export async function verifiedSessionOrNull(): Promise<VerifiedSession | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { userId: data.user.id, email: data.user.email ?? null };
}

export async function requireVerifiedSession(): Promise<VerifiedSession> {
  const session = await verifiedSessionOrNull();
  if (!session) throw new AuthenticationError("UNAUTHENTICATED");
  return session;
}

export async function assertSameOriginAction(): Promise<void> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  if (!requestOriginMatchesHost(requestHeaders.get("origin"), host)) {
    throw new AuthenticationError("INVALID_REQUEST_ORIGIN");
  }
}
