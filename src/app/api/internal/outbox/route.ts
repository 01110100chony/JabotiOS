import { createHash, timingSafeEqual } from "node:crypto";
import { getSystemPool } from "../../../../server/db/pool";
import { runOutboxBatch } from "../../../../server/platform/outbox-runner";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization") ?? "";
  const digest = (s: string) => createHash("sha256").update(s).digest();
  if (
    !secret ||
    secret.length < 32 ||
    !timingSafeEqual(digest(supplied), digest(`Bearer ${secret}`))
  )
    return Response.json(
      { error: "UNAUTHORIZED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  try {
    const result = await runOutboxBatch(getSystemPool());
    console.info("outbox.batch", result);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("outbox.batch.failed");
    return Response.json(
      { error: "OUTBOX_RUN_FAILED" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
