"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ACTIVE_ORGANIZATION_COOKIE } from "@/app/auth-constants";
import { myOrganizationChoices } from "@/server/access/organization-context";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export async function chooseOrganizationAction(
  formData: FormData,
): Promise<never> {
  await assertSameOriginAction();
  const session = await requireVerifiedSession();
  const organizationId = formData.get("organizationId");
  if (
    typeof organizationId !== "string" ||
    !UUID_PATTERN.test(organizationId)
  ) {
    redirect("/organizations?error=invalid_organization");
  }

  const choices = await myOrganizationChoices(
    getApplicationPool(),
    session.userId,
  );
  const selected = choices.find((choice) => choice.id === organizationId);
  if (!selected) redirect("/organizations?error=membership_required");

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ORGANIZATION_COOKIE, selected.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect(`/o/${encodeURIComponent(selected.slug)}`);
}
