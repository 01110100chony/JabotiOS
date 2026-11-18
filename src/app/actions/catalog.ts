"use server";
import { formRedirect, recoverFormAction } from "./form-result";

import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import {
  assertSameOriginAction,
  requireVerifiedSession,
} from "@/server/auth/session";
import {
  archiveCatalogItem,
  createCatalogItem,
  updateCatalogItem,
  type CatalogItemKind,
} from "@/server/customers-sales/catalog-commands";
import { parseMoneyMinor } from "@/server/finance/money";
import { getApplicationPool } from "@/server/db/pool";

import { requiredClientOperationId } from "./operation-id";

function parseTemplateConfig(
  value: FormDataEntryValue | null,
  required: boolean,
): Record<string, unknown> | undefined {
  if (typeof value !== "string" || value.trim() === "") {
    return required ? {} : undefined;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value.trim());
  } catch {
    throw new Error("INVALID_TEMPLATE_CONFIG");
  }

  if (parsed === null || Array.isArray(parsed) || typeof parsed !== "object") {
    throw new Error("INVALID_TEMPLATE_CONFIG");
  }
  return parsed as Record<string, unknown>;
}

export async function createCatalogItemAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const code = formData.get("code") as string;
    const name = formData.get("name") as string;
    const kind = (formData.get("kind") as CatalogItemKind) || "SERVICE";
    const unit = formData.get("unit") as string;
    const quantityScaleStr = formData.get("quantityScale") as string;
    const priceStr = formData.get("defaultUnitPriceMinor") as string | null;

    if (!slug || !code || !name || !unit || !quantityScaleStr?.trim()) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/catalog?error=missing_fields`,
      );
    }

    const pool = getApplicationPool();
    const org = await resolveOrganizationBySlug(pool, session.userId, slug);
    if (!org) formRedirect("/organizations?error=membership_required");
    if (org.role !== "OWNER" && org.role !== "MANAGER") {
      formRedirect(`/o/${encodeURIComponent(slug)}?error=unauthorized`);
    }

    const quantityScale = Number(quantityScaleStr);
    let defaultUnitPriceMinor: bigint | null = null;
    if (priceStr && priceStr.trim() !== "") {
      defaultUnitPriceMinor = parseMoneyMinor(priceStr.trim());
    }

    let templateConfig: Record<string, unknown>;
    try {
      templateConfig = parseTemplateConfig(
        formData.get("templateConfig"),
        true,
      )!;
    } catch {
      formRedirect(`/o/${encodeURIComponent(slug)}/catalog?error=invalid_json`);
    }

    const clientOperationId = requiredClientOperationId(
      formData,
      `/o/${encodeURIComponent(slug)}/catalog`,
    );
    const correlationId = crypto.randomUUID();

    await createCatalogItem(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      code,
      name,
      kind,
      unit,
      quantityScale,
      defaultUnitPriceMinor,
      ...(templateConfig === undefined ? {} : { templateConfig }),
    });

    formRedirect(`/o/${encodeURIComponent(slug)}/catalog`);
  });
}

export async function updateCatalogItemAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const itemId = formData.get("itemId") as string;
    const expectedVersion = formData.get("expectedVersion") as string;
    const name = formData.get("name") as string;
    const kind = (formData.get("kind") as CatalogItemKind) || "SERVICE";
    const unit = formData.get("unit") as string;
    const quantityScaleStr = formData.get("quantityScale") as string;
    const priceStr = formData.get("defaultUnitPriceMinor") as string | null;

    if (
      !slug ||
      !itemId ||
      !expectedVersion ||
      !name ||
      !unit ||
      !quantityScaleStr?.trim()
    ) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/catalog?error=missing_fields`,
      );
    }

    const pool = getApplicationPool();
    const org = await resolveOrganizationBySlug(pool, session.userId, slug);
    if (!org) formRedirect("/organizations?error=membership_required");
    if (org.role !== "OWNER" && org.role !== "MANAGER") {
      formRedirect(`/o/${encodeURIComponent(slug)}?error=unauthorized`);
    }

    const quantityScale = Number(quantityScaleStr);
    let defaultUnitPriceMinor: bigint | null = null;
    if (priceStr && priceStr.trim() !== "") {
      defaultUnitPriceMinor = parseMoneyMinor(priceStr.trim());
    }

    let templateConfig: Record<string, unknown> | undefined;
    try {
      templateConfig = parseTemplateConfig(
        formData.get("templateConfig"),
        false,
      );
    } catch {
      formRedirect(`/o/${encodeURIComponent(slug)}/catalog?error=invalid_json`);
    }

    const clientOperationId = requiredClientOperationId(
      formData,
      `/o/${encodeURIComponent(slug)}/catalog`,
    );
    const correlationId = crypto.randomUUID();

    await updateCatalogItem(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      itemId,
      expectedVersion,
      name,
      kind,
      unit,
      quantityScale,
      defaultUnitPriceMinor,
      ...(templateConfig === undefined ? {} : { templateConfig }),
    });

    formRedirect(`/o/${encodeURIComponent(slug)}/catalog`);
  });
}

export async function archiveCatalogItemAction(formData: FormData) {
  return recoverFormAction(async () => {
    await assertSameOriginAction();
    const session = await requireVerifiedSession();
    const slug = formData.get("slug") as string;
    const itemId = formData.get("itemId") as string;
    const expectedVersion = formData.get("expectedVersion") as string;

    if (!slug || !itemId || !expectedVersion) {
      formRedirect(
        `/o/${encodeURIComponent(slug)}/catalog?error=missing_fields`,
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
      `/o/${encodeURIComponent(slug)}/catalog`,
    );
    const correlationId = crypto.randomUUID();

    await archiveCatalogItem(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      clientOperationId,
      correlationId,
      itemId,
      expectedVersion,
    });

    formRedirect(`/o/${encodeURIComponent(slug)}/catalog`);
  });
}
