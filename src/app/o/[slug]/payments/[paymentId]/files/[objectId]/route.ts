import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { paymentObjectMetadata } from "@/server/finance/payment-files";
import { supabaseStorageProvider } from "@/server/files/storage-provider";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
export async function GET(
  _request: Request,
  {
    params,
  }: { params: Promise<{ slug: string; paymentId: string; objectId: string }> },
) {
  const session = await requireVerifiedSession().catch(() => null);
  if (!session)
    return new Response("Acesso necessário", { status: 401, headers });
  const { slug, paymentId, objectId } = await params;
  if (
    ![paymentId, objectId].every((v) =>
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(v),
    )
  )
    return new Response("Indisponível", { status: 404, headers });
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org || org.role === "WORKER")
    return new Response("Indisponível", { status: 404, headers });
  const o = await paymentObjectMetadata(pool, {
    organizationId: org.id,
    verifiedUserId: session.userId,
    objectId,
  }).catch((e) => {
    if (
      e instanceof Error &&
      ["OBJECT_NOT_FOUND", "FORBIDDEN"].includes(e.message)
    )
      return null;
    throw e;
  });
  if (!o || o.payment_id !== paymentId || o.status !== "READY")
    return new Response("Indisponível", { status: 404, headers });
  const url = process.env.SUPABASE_URL,
    publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY,
    inspectionKey = process.env.STORAGE_ADMIN_KEY;
  if (!url || !publishableKey || !inspectionKey)
    return new Response("Arquivo temporariamente indisponível", {
      status: 503,
      headers,
    });
  const signed = await supabaseStorageProvider({
    url,
    publishableKey,
    inspectionKey,
  }).signDownload(o);
  return new Response(null, {
    status: 303,
    headers: { ...headers, Location: signed },
  });
}
