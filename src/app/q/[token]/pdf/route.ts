import { getPublicPool } from "@/server/db/pool";
import { publicQuoteDownload } from "@/server/customers-sales/public-quote";
import { supabaseStorageProvider } from "@/server/files/storage-provider";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/u.test(token))
    return new Response("Indisponível", { status: 404, headers });
  const url = process.env.SUPABASE_URL,
    publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY,
    inspectionKey = process.env.STORAGE_ADMIN_KEY;
  if (!url || !publishableKey || !inspectionKey)
    return new Response("Arquivo temporariamente indisponível", {
      status: 503,
      headers,
    });
  try {
    const signed = await publicQuoteDownload(
      getPublicPool(),
      token,
      supabaseStorageProvider({ url, publishableKey, inspectionKey }),
    );
    return new Response(null, {
      status: 303,
      headers: { ...headers, Location: signed },
    });
  } catch {
    return new Response("Indisponível", { status: 404, headers });
  }
}
