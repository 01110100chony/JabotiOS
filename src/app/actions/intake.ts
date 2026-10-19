"use server";
import { formRedirect, recoverFormAction } from "./form-result";

import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import {
  closeRequest,
  createServiceRequest,
  qualifyRequest,
  type ServiceRequestSource,
} from "@/server/customers-sales/intake-commands";
import { getApplicationPool } from "@/server/db/pool";

import { requiredClientOperationId } from "./operation-id";

export async function createServiceRequestAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const description = formData.get("description") as string;
    const source = (formData.get("source") as ServiceRequestSource) || "MANUAL";
    const customerId = (formData.get("customerId") as string) || null;

    if (!slug || !description) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/intake?error=missing_fields`,
      );
    }

    const pool = getApplicationPool();
    const org = await resolveOrganizationBySlug(pool, session.userId, slug);
    if (!org) formRedirect("/organizations?error=membership_required");
    if (org.role !== "OWNER" && org.role !== "MANAGER") {
      formRedirect(`/o/${encodeURIComponent(slug)}?error=unauthorized`);
    }

    const clientOperationId = requiredClientOperationId(
      formData,
      `/o/${encodeURIComponent(slug)}/intake`,
    );
    const correlationId = crypto.randomUUID();

    await createServiceRequest(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      description,
      source,
      customerId: customerId || null,
    });

    formRedirect(`/o/${encodeURIComponent(slug)}/intake`);
  });
}

export async function qualifyRequestAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const requestId = formData.get("requestId") as string;
    const expectedVersion = formData.get("expectedVersion") as string;
    const customerId = (formData.get("customerId") as string) || null;

    if (!slug || !requestId || !expectedVersion) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/intake?error=missing_fields`,
      );
    }

    const pool = getApplicationPool();
    const org = await resolveOrganizationBySlug(pool, session.userId, slug);
    if (!org) formRedirect("/organizations?error=membership_required");
    if (org.role !== "OWNER" && org.role !== "MANAGER") {
      formRedirect(`/o/${encodeURIComponent(slug)}?error=unauthorized`);
    }

    const clientOperationId = requiredClientOperationId(
      formData,
      `/o/${encodeURIComponent(slug)}/intake`,
    );
    const correlationId = crypto.randomUUID();

    await qualifyRequest(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      requestId,
      expectedVersion,
      customerId: customerId || null,
    });

    formRedirect(`/o/${encodeURIComponent(slug)}/intake`);
  });
}

export async function closeRequestAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const requestId = formData.get("requestId") as string;
    const expectedVersion = formData.get("expectedVersion") as string;
    const reason = (formData.get("reason") as string) || null;

    if (!slug || !requestId || !expectedVersion) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/intake?error=missing_fields`,
      );
    }

    const pool = getApplicationPool();
    const org = await resolveOrganizationBySlug(pool, session.userId, slug);
    if (!org) formRedirect("/organizations?error=membership_required");
    if (org.role !== "OWNER" && org.role !== "MANAGER") {
      formRedirect(`/o/${encodeURIComponent(slug)}?error=unauthorized`);
    }

    const clientOperationId = requiredClientOperationId(
      formData,
      `/o/${encodeURIComponent(slug)}/intake`,
    );
    const correlationId = crypto.randomUUID();

    await closeRequest(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      requestId,
      expectedVersion,
      reason,
    });

    formRedirect(`/o/${encodeURIComponent(slug)}/intake`);
  });
}
