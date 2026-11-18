# M7.2 — Linear production and exact quantity balances

Status: PASS. Final focused concurrency9/9 PASS, including the final negatives.
Starting/M7.1 revision `aa9ff90`; plan v1.1-final and canonical hash unchanged.
Branch `codex/m7-textile-operation`; no normative changes or new dependencies.

Scope: Start/HoldProductionOrder, Start/Complete/SkipOperation, RecordQuantity,
RecordGood/Loss, OpenRework/RecordReworkPass/ResolveRework, operation balances and
management-only security_invoker production_item_balances. Two forward migrations
019/020;35 migrations,33 tables. Migration020 grants only schema usage after the
first view test exposed that missing grant; explicit view SELECT remains separate.

Real PostgreSQL cases prove independent item+unit conservation, g+l+p≤I, terminal
g+l=I/p=0, no partial transfer, exact six-place transport, distinct rework pending
versus effort, initial/intermediate/final/all skips, active assigned worker scope,
optimistic concurrent writes, replay/hash mismatch, pause and atomic audit failure.
The helper derives predecessor availability without exposing sibling operations.
The invoker view returns no rows for worker/missing/cross-tenant context.

Observed gates: concurrency8/8, RLS5/5, DB4/4 (including empty replay and populated
upgrade), unit54/54, typecheck/lint/format/build/diff-check PASS. The final ninth
concurrency test adds missing/suspended responsible and paused/worker negatives.
Standard environment Node24.14.1/pnpm11.19.0/PG18.6/Next16.3.5; actual runtime roles
on isolated54331. Real Storage9/9 retained from unchanged M7.1 file surface.

Independent read-only specialist found no blocking M7.2 defect. Its M7.3 warning
is carried forward: compensating a pre-start scope reduction after startup must
not change frozen initial input; only agreed changes. That command does not exist
in M7.2. M7.3 must close this case before exposing compensation.

No finance, delivery, correction, analytics milestone or UI completion is claimed.
No provider/production/remote mutation. Inherited release finding M5-SEC-001 remains.
