import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { analyticsReport, reportOptions } from "@/server/analytics/report";
import { analyticsCsv } from "@/server/analytics/export";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const session = await requireVerifiedSession().catch(() => null);
  if (!session)
    return new Response("Acesso necessário", { status: 401, headers });
  const { slug } = await params,
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org)
    return new Response("Acesso indisponível", { status: 403, headers });
  const query: Record<string, string | string[]> = {};
  for (const [k, v] of new URL(request.url).searchParams) {
    if (Object.hasOwn(query, k)) query[k] = [];
    else query[k] = v;
  }
  try {
    const report = await analyticsReport(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      ...reportOptions(query),
    });
    return new Response(analyticsCsv(report), {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="jabotios-indicadores.csv"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (
      e instanceof Error &&
      [
        "FORBIDDEN",
        "INVALID_ANALYTICS_PARAMETERS",
        "INVALID_RECURRENCE_DATE",
        "ANALYTICS_CURRENT_SNAPSHOT_REQUIRED",
      ].includes(e.message)
    )
      return new Response("Parâmetros ou escopo indisponíveis", {
        status: e.message === "FORBIDDEN" ? 403 : 400,
        headers,
      });
    throw e;
  }
}
