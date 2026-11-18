import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { authorizedFieldDownload } from "@/server/execution/field-files";
import { supabaseStorageProvider } from "@/server/files/storage-provider";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; objectId: string }> },
) {
  const session = await requireVerifiedSession().catch(() => null);
  if (!session)
    return new Response("Acesso necessário", { status: 401, headers });
  const { slug, objectId } = await params;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(objectId))
    return new Response("Indisponível", { status: 404, headers });
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) return new Response("Indisponível", { status: 404, headers });
  const url = process.env.SUPABASE_URL,
    publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY,
    inspectionKey = process.env.STORAGE_ADMIN_KEY;
  if (!url || !publishableKey || !inspectionKey)
    return new Response("Arquivo temporariamente indisponível", {
      status: 503,
      headers,
    });
  try {
    const signed = await authorizedFieldDownload(
      pool,
      { organizationId: org.id, verifiedUserId: session.userId, objectId },
      supabaseStorageProvider({ url, publishableKey, inspectionKey }),
    );
    return new Response(null, {
      status: 303,
      headers: { ...headers, Location: signed },
    });
  } catch (e) {
    if (
      e instanceof Error &&
      ["OBJECT_NOT_FOUND", "OBJECT_NOT_READY"].includes(e.message)
    )
      return new Response("Indisponível", { status: 404, headers });
    throw e;
  }
}
