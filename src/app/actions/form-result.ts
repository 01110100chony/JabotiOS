import "server-only";
import { randomUUID } from "node:crypto";
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { recordReturnPath, recordLink } from "../navigation-context";

// UI transport adapter for existing named actions. It neither chooses a command
// nor changes authorization, normalization, transaction or domain error handling.
class FormNavigation extends Error {
  constructor(readonly location: string) {
    super("FORM_NAVIGATION");
  }
}
export function formRedirect(location: string): never {
  throw new FormNavigation(location);
}
export async function finishFormAction(
  location: string,
  forceNavigation = false,
) {
  const referer = (await headers()).get("referer");
  let samePage = false;
  try {
    samePage = Boolean(
      referer &&
      new URL(referer).pathname ===
        new URL(location, "http://form.invalid").pathname,
    );
  } catch {}
  const target = new URL(location, "http://form.invalid");
  const base = /^\/o\/[^/]+/u.exec(target.pathname)?.[0];
  if (base && referer && recordReturnPath(location, base)) {
    try {
      const source = new URL(referer);
      const clean = recordReturnPath(
        source.pathname + source.search + source.hash,
        base,
      );
      const sourceContext = clean
        ? new URL(clean, "http://form.invalid")
        : null;
      if (samePage && sourceContext) {
        for (const [key, value] of sourceContext.searchParams) {
          if (
            !["returnTo", "retryOperation", "originKey"].includes(key) &&
            !target.searchParams.has(key)
          )
            target.searchParams.set(key, value);
        }
        location = target.pathname + target.search + target.hash;
      }
      const previous = samePage
        ? (sourceContext?.searchParams.get("returnTo") ?? undefined)
        : (clean ?? undefined);
      const ordinaryCreation =
        !samePage &&
        !source.search &&
        source.pathname ===
          target.pathname.slice(0, target.pathname.lastIndexOf("/"));
      if (!ordinaryCreation) location = recordLink(location, previous, base);
    } catch {
      /* Invalid navigation metadata cannot change the domain result. */
    }
  }
  // Navigation across pages must finish on the server: revalidation can remove
  // the source form before a client effect receives its successful result.
  if (!samePage || forceNavigation) redirect(location);
  return { error: "", nextOperationId: randomUUID(), redirectTo: location };
}
export async function recoverFormAction(work: () => Promise<never>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof FormNavigation) {
      const target = new URL(error.location, "http://form.invalid");
      const code = target.searchParams.get("error");
      if (
        !error.location.startsWith("/o/") ||
        (code &&
          [
            "unauthorized",
            "forbidden",
            "FORBIDDEN",
            "owner_required",
            "membership_required",
          ].includes(code))
      )
        redirect(error.location);
      if (code) return { error: code };
      revalidatePath(target.pathname);
      const organizationSlug = /^\/o\/([^/]+)(?:\/|$)/u.exec(
        target.pathname,
      )?.[1];
      if (organizationSlug) {
        revalidatePath(`/o/${organizationSlug}`);
        revalidatePath(`/o/${organizationSlug}/attention`);
      }
      return finishFormAction(error.location);
    }
    unstable_rethrow(error);
    const code =
      error instanceof Error &&
      "code" in error &&
      typeof error.code === "string"
        ? error.code
        : error instanceof Error
          ? error.message
          : "";
    return {
      error: /^[A-Z][A-Z0-9_]{0,99}$/u.test(code) ? code : "COMMAND_FAILED",
    };
  }
}
