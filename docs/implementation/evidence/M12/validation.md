# M12 — provider-neutral payments, inbox and reconciliation

Status: IN_PROGRESS. M12.1–M12.3 implemented; final integrated validation and
M12.4 Finance Gate remain in progress. No PASS is claimed from authored code.

Authorization: user requested M12 from the frontend integrated through M11 on
2026-10-19. Base `codex/oficina-m11-integration`,
`c144dbbb53b1f28f97cd65fc82642855476202d0`; clean initial checkout. Branch
`codex/m12-provider-neutral`; worktree
`C:/Users/garot/.codex/worktrees/b3e3/JabotiOS`. Approved plan
`docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical LF SHA256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
All eight normative identities and all three identical plan copies verified.
M4, M11 and Oficina UI integration are the satisfied prerequisites.

## Implemented surface

M12.1 realizes02 E24/E32/E33/E44/E46/E47 and03 T24/T32/T33/T44/T46/T47,
nullable T25.attempt_id, every typed T46 FK, global authenticated account identity,
observation root/successor uniqueness and strengthened same-payment lineage.
Six new tenant tables bring the active prefix to48; manual payments retainNULL
attempts and require no artificial account. FORCE RLS and narrow NOLOGIN helpers
keep USER, PUBLIC_CAPABILITY and SYSTEM distinct. Nine forward migrations were
retained as applied history; previous migrations and normative documents were
not edited. The final chain has51 migrations, distinct from the48-table count.

M12.2 supplies a small provider port and a test-only HMAC fake, durable verified
inbox persistence, claims/leases, bounded retry, owner replay, guarded raw purge,
canonical confirmation, settlement/fee/dispute/confirmation observations and
semantic reversal/restoration identity. No production PSP adapter or webhook
endpoint is installed. Existing finance effects were extracted for reuse on the
same transaction handle, preserving their independent mathematical guards.

M12.3 adds evidence-backed reconciliation/link/distinct/reject, typed identity
binding and canonical reads. Similar customer/value/civil-date only opensPENDING;
proof must positively identify the same money or a distinct transfer. Original
manual facts and raw external references survive corrections. Current financial
read models keep fees and disputes separate from principal, and distinguish
unknown fee from proven zero. These are financial reads, not M14's44 metrics.

The Oficina screen exposes safe account metadata, reconciliation/history and
inbox status to OWNER/MANAGER. Actions reauthenticate and derive membership/
tenant, reject extra/duplicate fields and preserve operation keys on errors.
Invalid evidence may be rejected; only OWNER may replay. Positive link/distinct
remain application commands tested against the fake proof adapter; the browser
cannot invent arbitrary proof before M15 installs a validated real adapter.
Payment detail shows safe observations and organization-local availability dates.

## Physical decisions

- IMPLEMENTATION_DECISION-FIN-011: normalized provider facts and positive proof
  stay at a narrow adapter port. Exact signed bytes are copied and hashed; tenant
  derives only from the authenticated environment/provider/account tuple. The
  fake lives under tests/support. M15 retains integration/attempt lifecycle and
  real provider adoption. No unused provider methods/deferred scaffolding.
- IMPLEMENTATION_DECISION-FIN-012: SYSTEM finance scope derives from a live
  inbox token/generation/account and the durable resource. Exact completed
  receipt replay exposes IDs/outcome without restoring write authority. L-FIN
  locks organization→accounts→payments→receivables→origin facts; final inbox
  CAS is last. A lost claim rolls back facts/audit/receipt. Provider reads run
  before locks. Defaults: batch20, invocation45s, provider read10s, lease90s,
  eight attempts and persisted bounded jitter. No lease renewal is needed.
- IMPLEMENTATION_DECISION-FIN-013: observation groups have one current head;
  authoritative successors explicitly cite predecessor evidence. DISPUTE groups
  OPEN/CLOSED by reference. Confirmation evidence may predate a manually entered
  confirmation without changing its immutable money/date; original proof time
  remains in the observation. Fees are cumulative known values, including zero.
- IMPLEMENTATION_DECISION-FIN-014: aliases resolve through immutable duplicate
  correction facts. Subsequent events apply to the canonical payment without
  moving references. VOID discovers/locks proven accounts before payments and
  refuses cross-account/environment or externally proven amount/customer merges.
  Existing financial registration-order retries also cover the new writers.
  Missing payment/reversal identities remain durable until authoritative evidence
  and controlled replay resolve the specific case in the financial transaction.
- IMPLEMENTATION_DECISION-FIN-015: raw purge requires OWNER, an adopted
  RAW_PROVIDER policy, elapsed retained TTL and no pending/reconciliation hold.
  Held financial receipt metadata on either the original or canonical payment
  also blocks purge. Event key/hash/minimal evidence and every canonical fact
  remain intact. Policy adoption and broader retention remain M16 work.

## Review and verification ledger

Independent read-only contract/golden scouting preceded implementation. Separate
writers owned only bounded test or UI files. Independent adversarial review found
and closed initial out-of-order recovery, completed-receipt scope, tenant civil
date, attempt/manual dedupe, current-claim resource scope, alias account/value,
restoration-case closure and related legal-hold issues. Closure review found no
further actionable active-M12 finding. Coordinator alone closes the milestone.

Recorded narrow results before final regression:13 new financial goldens,
6 schema tests,6 RLS tests and18 concurrency/lifecycle cases passed. Unit54,
format/lint/typecheck and production build also passed before the final hardening;
final runs below supersede these preliminary results. Failed development runs
were corrected through forward migrations and explicit assertions, never by
weakening invariants. Test reports/logs are retained under test-results/m12-*.

Reproduction uses Node24.14.1, pnpm11.19.0, Next16.3.5, PostgreSQL18.6;
DOCKER_CONTEXT=default, JABOTIOS_TEST_COMPOSE_PROJECT=jabotios-m12-b3e3-test,
JABOTIOS_TEST_PG_PORT=54351. Suites sharing this database run sequentially with
actual app_user_runtime/app_system_runtime/app_public_runtime credentials and
pg.Pool connection reuse. These are not owner/BYPASSRLS requests and do not prove
a hosted transaction pooler. The disposable namespace is separate from all
existing previews/providers. No production data or real PSP operation is used.

M12.4 will execute scripts/test/finance-gate.mjs on a committed implementation.
It requires a clean implementation, the same SHA before/after both complete
financial/concurrency suites, zero failure/skip and every literalFG001–052.
FG039/040 live in concurrency; FG051 has two variants. Case count is never
substituted for52 unique contract IDs. Its manifest retains coverage, runtime,
migrations and each concurrency result; full reports/logs remain locally.

## Residual scope

Inherited M5-SEC-001 and hosted-pooler/release evidence remain later gates. No real
PSP sandbox/production adoption, M13 recurrence, M14 analytics44/44 or M16 legal
policy adoption/release is claimed. Existing previews, dependencies, storage
policies, accepted snapshots and all earlier execution/finance facts are preserved.
No push, merge, tag or deploy is authorized or performed.
