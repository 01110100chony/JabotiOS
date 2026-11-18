"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";

import { ACTIVE_ORGANIZATION_COOKIE } from "@/app/auth-constants";
import { assertSameOriginAction } from "@/server/auth/session";
import { safeInternalPath } from "@/server/auth/redirect";
import {
  clearLoginAttempts,
  consumeLoginAttempt,
} from "@/server/auth/rate-limit";
import {
  clearSupabaseSessionCookies,
  createSupabaseServerClient,
} from "@/server/auth/supabase";

function normalizedEmail(formData: FormData): string | null {
  const value = formData.get("email");
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    return null;
  }
  return email;
}

function passwordValue(formData: FormData): string | null {
  const value = formData.get("password");
  return typeof value === "string" && value.length >= 8 && value.length <= 128
    ? value
    : null;
}

export async function loginAction(formData: FormData): Promise<never> {
  await assertSameOriginAction();
  const email = normalizedEmail(formData);
  const password = passwordValue(formData);
  const nextValue = formData.get("next");
  const nextPath = safeInternalPath(
    typeof nextValue === "string" ? nextValue : null,
  );
  if (!email || !password) redirect("/login?error=invalid_credentials");

  const requestHeaders = await headers();
  const address =
    requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const attemptKey = `${address}:${email}`;
  if (!consumeLoginAttempt(attemptKey)) {
    redirect("/login?error=rate_limited");
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error)
    redirect(
      isAuthRetryableFetchError(error)
        ? "/login?error=auth_unavailable"
        : "/login?error=invalid_credentials",
    );
  clearLoginAttempts(attemptKey);
  redirect(nextPath);
}

export async function logoutAction(): Promise<never> {
  await assertSameOriginAction();
  const supabase = await createSupabaseServerClient();
  const cookieStore = await cookies();
  try {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) console.warn("auth.logout.provider_unavailable");
  } catch {
    console.warn("auth.logout.provider_unavailable");
  } finally {
    // An expired-session refresh can fail before the SDK removes local storage.
    await clearSupabaseSessionCookies();
    cookieStore.delete(ACTIVE_ORGANIZATION_COOKIE);
  }
  redirect("/login?logged_out=1");
}
