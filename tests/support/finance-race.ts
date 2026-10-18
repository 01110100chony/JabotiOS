import { expect } from "vitest";
import { runtimePool } from "./outbox";
import { setTransactionContext } from "../../src/server/db/transaction-context";
import type { FinanceFixture } from "./corrections";
import type { Pool } from "pg";
export async function financeRace<A, B>(
  f: FinanceFixture,
  first: (p: Pool) => Promise<A>,
  second: (p: Pool) => Promise<B>,
) {
  const p1 = runtimePool("user", 1),
    p2 = runtimePool("user", 1),
    guard = runtimePool("user", 1),
    blocker = await guard.connect();
  let calls: Promise<PromiseSettledResult<A | B>[]> | undefined;
  try {
    const c1 = await p1.connect(),
      c2 = await p2.connect(),
      ids = [
        (await c1.query<{ pid: number }>("SELECT pg_backend_pid() pid")).rows[0]
          ?.pid,
        (await c2.query<{ pid: number }>("SELECT pg_backend_pid() pid")).rows[0]
          ?.pid,
      ];
    c1.release();
    c2.release();
    await blocker.query("BEGIN");
    await setTransactionContext(blocker, {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "WriteOffReceivable",
    });
    await blocker.query("SELECT app_private.lock_organization()");
    calls = Promise.allSettled([first(p1), second(p2)]);
    let waiting = 0;
    for (let i = 0; i < 150; i++) {
      waiting = Number(
        (
          await blocker.query<{ n: string }>(
            "SELECT count(DISTINCT pid)::text n FROM pg_locks WHERE pid=ANY($1::int[]) AND NOT granted",
            [ids],
          )
        ).rows[0]?.n,
      );
      if (waiting === 2) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(
      waiting,
      "both real transactions must wait behind the financial root",
    ).toBe(2);
    await blocker.query("ROLLBACK");
    return await calls;
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
    if (calls) await calls;
    await Promise.all([p1.end(), p2.end(), guard.end()]);
  }
}
