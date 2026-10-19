"use server";
import { formRedirect, recoverFormAction } from "./form-result";

import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import {
  addContact,
  addServiceLocation,
  archiveContact,
  archiveCustomer,
  archiveServiceLocation,
  createCustomer,
  updateCustomer,
} from "@/server/customers-sales/crm-commands";
import { getApplicationPool } from "@/server/db/pool";

import { requiredClientOperationId } from "./operation-id";

export async function createCustomerAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const displayName = formData.get("displayName") as string;
    const kind = (formData.get("kind") as "PERSON" | "BUSINESS") || "PERSON";
    const email = (formData.get("email") as string) || null;
    const phone = (formData.get("phone") as string) || null;
    const documentNumber = (formData.get("documentNumber") as string) || null;

    if (!slug || !displayName) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/customers?error=missing_fields`,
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
      `/o/${encodeURIComponent(slug)}/customers`,
    );
    const correlationId = crypto.randomUUID();

    await createCustomer(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      displayName,
      kind,
      email,
      phone,
      documentNumber,
    });

    formRedirect(`/o/${encodeURIComponent(slug)}/customers`);
  });
}

export async function updateCustomerAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const customerId = formData.get("customerId") as string;
    const expectedVersion = formData.get("expectedVersion") as string;
    const displayName = formData.get("displayName") as string;
    const kind = (formData.get("kind") as "PERSON" | "BUSINESS") || "PERSON";
    const email = (formData.get("email") as string) || null;
    const phone = (formData.get("phone") as string) || null;
    const documentNumber = (formData.get("documentNumber") as string) || null;

    if (!slug || !customerId || !expectedVersion || !displayName) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}?error=missing_fields`,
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
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
    const correlationId = crypto.randomUUID();

    await updateCustomer(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      customerId,
      expectedVersion,
      displayName,
      kind,
      email,
      phone,
      documentNumber,
    });

    formRedirect(
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
  });
}

export async function archiveCustomerAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const customerId = formData.get("customerId") as string;
    const expectedVersion = formData.get("expectedVersion") as string;

    if (!slug || !customerId || !expectedVersion) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/customers?error=missing_fields`,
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
      `/o/${encodeURIComponent(slug)}/customers`,
    );
    const correlationId = crypto.randomUUID();
    const reason =
      (formData.get("reason") as string) || "Arquivado via interface";

    await archiveCustomer(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      customerId,
      expectedVersion,
      reason,
    });

    formRedirect(`/o/${encodeURIComponent(slug)}/customers`);
  });
}

export async function addContactAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const customerId = formData.get("customerId") as string;
    const name = formData.get("name") as string;
    const email = (formData.get("email") as string) || null;
    const phone = (formData.get("phone") as string) || null;
    const operationalVisible = formData.get("operationalVisible") === "true";

    if (!slug || !customerId || !name || (!email && !phone)) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}?error=missing_fields`,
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
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
    const correlationId = crypto.randomUUID();

    await addContact(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      customerId,
      name,
      email,
      phone,
      operationalVisible,
    });

    formRedirect(
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
  });
}

export async function archiveContactAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const customerId = formData.get("customerId") as string;
    const contactId = formData.get("contactId") as string;
    const expectedVersion = formData.get("expectedVersion") as string;

    if (!slug || !customerId || !contactId || !expectedVersion) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}?error=missing_fields`,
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
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
    const correlationId = crypto.randomUUID();
    const reason =
      (formData.get("reason") as string) || "Arquivado via interface";

    await archiveContact(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      contactId,
      expectedVersion,
      reason,
    });

    formRedirect(
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
  });
}

export async function addServiceLocationAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const customerId = formData.get("customerId") as string;
    const label = formData.get("label") as string;
    const addressLine = formData.get("addressLine") as string;
    const city = formData.get("city") as string;
    const region = formData.get("region") as string;
    const postalCode = (formData.get("postalCode") as string) || null;
    const instructions = (formData.get("instructions") as string) || null;

    if (!slug || !customerId || !label || !addressLine || !city || !region) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}?error=missing_fields`,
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
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
    const correlationId = crypto.randomUUID();

    await addServiceLocation(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      customerId,
      label,
      addressLine,
      city,
      region,
      postalCode,
      instructions,
    });

    formRedirect(
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
  });
}

export async function archiveServiceLocationAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const customerId = formData.get("customerId") as string;
    const locationId = formData.get("locationId") as string;
    const expectedVersion = formData.get("expectedVersion") as string;

    if (!slug || !customerId || !locationId || !expectedVersion) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}?error=missing_fields`,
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
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
    const correlationId = crypto.randomUUID();
    const reason =
      (formData.get("reason") as string) || "Arquivado via interface";

    await archiveServiceLocation(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      serviceLocationId: locationId,
      expectedVersion,
      reason,
    });

    formRedirect(
      `/o/${encodeURIComponent(slug)}/customers/${encodeURIComponent(customerId)}`,
    );
  });
}
