import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { presentedQuote } from "@/server/customers-sales/quote-queries";
import { authorizedDownload } from "@/server/files/object-commands";
import { supabaseStorageProvider } from "@/server/files/storage-provider";
import { getApplicationPool } from "@/server/db/pool";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; quoteId: string }> },
) {
  const session = await requireVerifiedSession().catch(() => null);
  if (!session)
    return new Response("Acesso necessário", { status: 401, headers });
  const { slug, quoteId } = await params;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(quoteId))
    return new Response("Indisponível", { status: 404, headers });
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org || !["OWNER", "MANAGER"].includes(org.role))
    return new Response("Indisponível", { status: 404, headers });
  const input = { organizationId: org.id, verifiedUserId: session.userId },
    q = await presentedQuote(pool, { ...input, quoteId });
  if (!q?.pdf_id || q.pdf_status !== "READY")
    return new Response("PDF indisponível", { status: 404, headers });
  const url = process.env.SUPABASE_URL,
    publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY,
    inspectionKey = process.env.STORAGE_ADMIN_KEY;
  if (!url || !publishableKey || !inspectionKey)
    return new Response("Arquivo temporariamente indisponível", {
      status: 503,
      headers,
    });
  const signed = await authorizedDownload(
    pool,
    { ...input, objectId: q.pdf_id },
    supabaseStorageProvider({ url, publishableKey, inspectionKey }),
  );
  return new Response(null, {
    status: 303,
    headers: { ...headers, Location: signed },
  });
}
