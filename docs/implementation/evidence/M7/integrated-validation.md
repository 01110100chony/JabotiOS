# M7 — Integrated Textile validation

Status: PASS; M7.1, M7.2 and M7.3 complete. User authorized M7.1→M7.2→M7.3.
Branch `codex/m7-textile-operation`, starting M6 closure `357d97e`. Plan v1.1-final
canonical LF hash `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Normative architecture/domain/schema/errata/finance/metrics/validation identities
were checked before implementation; none were edited.

M7.1 `aa9ff90`: six Textile tables, tenant-safe FKs and conversion XOR, named
preparation/assignment commands, private attachments and actual JWT Storage scope.
M7.2 `1fa71c9`: sequential execution, exact processing/rework conservation,
skip/bypass semantics, worker operation balances and final operational view.
M7.3: append-only corrections/final loss/scope/delivery/cancellation, private
authenticated BFF/mobile UI, source conversion navigation and correction batches.

| Gate                             | Final observed result                                   |
| -------------------------------- | ------------------------------------------------------- |
| `pnpm db:reset:test`             | PASS, dedicated standalone test database only           |
| `pnpm db:migrate:test`           | PASS,36 forward migrations                              |
| `pnpm db:check`                  | PASS,33 app tables,0 public relations,PG18.6            |
| `pnpm test:unit`                 | 54/54 PASS                                              |
| `pnpm test:db`                   | 44/44 PASS, empty replay and populated upgrade included |
| `pnpm test:rls`                  | 70/70 PASS, actual runtime roles                        |
| `pnpm test:concurrency`          | 110/110 PASS, independent real connections              |
| `pnpm test:storage`              | 9/9 PASS, actual Supabase Auth/Storage policies         |
| Production browser               | 15/15 PASS, complete prior + M7 scenarios               |
| Format/lint/typecheck/build/diff | PASS, final evidence formatting checked                 |

Standalone suites were run sequentially because they share durable test outbox
fixtures. Test/migration owner credentials are confined to DDL/fixtures; RLS and
command gates use app_user_runtime, app_public_runtime and app_system_runtime.
Storage tests use provider JWT identities and the independent Storage authorization
path. They do not infer object permission from transaction-local app context.

Reproducibility: Node24.14.1/pnpm11.19.0/Next16.3.5/TS6.0.3/Vitest5.0.0/
Playwright1.63.0/SupabaseCLI2.117.0. Set `DOCKER_CONTEXT=default`. PostgreSQL18.6
standalone runs on54331. For Storage set `JABOTIOS_STORAGE_TEST_API_PORT=58321`;
its harness creates/stops only `jabotios-storage-test-58321` on58321/58322. Browser
uses `JABOTIOS_TEST_SUPABASE_WORKDIR` pointing to a dedicated temporary project
`jabotios-m7-e2e-9b8b` on59321/59322 and `JABOTIOS_E2E_PORT=3200`, with
`JABOTIOS_E2E_PRODUCTION=1` after build. Build/type generation precede browser
startup; do not rebuild `.next` while serving its production test application.
Global browser setup intentionally resets only this disposable provider fixture.

Real cases cover tenant A/B, missing/empty/invalid context, pool reuse and revoked
membership/assignment, composite FKs, W/P/S boundaries, immutable quantity facts,
stale/replay/hash mismatch, concurrent Field/Textile conversion, operation ordering,
all skip positions, per-item/unit conservation, unresolved rework and effort-only
passes, no partial transfer, final operation grain, downstream-preserving
compensation, frozen initial input, partial delivery, explicit scope agreement,
delivery-versus-loss and overcompensation races, terminal correction/no reopening.

Independent read-only specialist review completed without remaining blocking
findings after the correction fixes. No dependency additions, unrelated cleanup,
normative amendments, production/remote actions, push, merge or deployment.
Existing user previews/providers3100/55321/56321 were preserved.

Scope ends at M7. Financial and analytics milestones are not claimed. No automatic
debt, inventory, PCP/MRP/BOM/WMS/capacity/lots/graph routing were introduced. Hosted
pooler/deployment evidence and inherited M5-SEC-001 remain later release concerns.

Final total:302/302 applicable tests PASS, zero final failures or skips. Final
integrated browser run15/15 PASS. The previously failing auth callback expectation
now uses configured port/protocol and the unchanged loopback hostname allowlist;
it continues to reject the external redirect. No application Auth code changed.
The mobile Textile case also passed independently and twice during harness repair.
See ../M7.3/validation.md for corrected findings and inspected mobile screenshots.

Validated M7.3 code commit: `4994e454001ff06076393fdfdcf10795daed2140`.
The following closure changes documentation only. Exact changed paths are recorded
by `git show --stat 4994e454001ff06076393fdfdcf10795daed2140`.
