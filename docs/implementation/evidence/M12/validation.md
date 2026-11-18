# M12 — provider-neutral payments, inbox and reconciliation

Status: PASS. M12.1–M12.4 complete. Finance Gate PASS, 52 unique IDs,
0 failed/skipped; corrected browser scenario and four-width visual inspection PASS.

Authorization: user requested M12 from the frontend integrated through M11 on
2026-10-19. Base `codex/oficina-m11-integration`,
`c144dbbb53b1f28f97cd65fc82642855476202d0`; clean initial checkout. Branch
`codex/m12-provider-neutral`; worktree
`C:/Users/garot/.codex/worktrees/b3e3/JabotiOS`. Approved plan
`docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical LF SHA256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
All eight normative identities and all three identical plan copies verified.
M4, M11 and Oficina UI integration are the satisfied prerequisites.
Final implementation/test SHA: `9b1cef01a97cbd8461bba20bba4dbadc23be1ecc`.
Finance Gate SHA: `bc9e0744fb0f6eb891efa07125f1f79b1bee6289`. The only later
test change scopes the E2E locator to the exact completed-command feedback,
avoiding ambiguity with the pending status. Application source, SQL, financial
tests, runner and configs are identical to the Gate commit (verified by Git diff).
Both include the reviewed server-side success redirect and integrated RLS prefix
assertions. Subsequent closure changes are evidence/documentation only.

## Implemented surface

M12.1 realizes 02 E24/E32/E33/E44/E46/E47 and 03 T24/T32/T33/T44/T46/T47,
nullable T25.attempt_id, every typed T46 FK, global authenticated account identity,
observation root/successor uniqueness and strengthened same-payment lineage.
Six new tenant tables bring the active prefix to 48; manual payments retain NULL
attempts and require no artificial account. FORCE RLS and narrow NOLOGIN helpers
keep USER, PUBLIC_CAPABILITY and SYSTEM distinct. Nine forward migrations were
retained as applied history; previous migrations and normative documents were
not edited. The final chain has 51 migrations, distinct from the 48-table count.

M12.2 supplies a small provider port and a test-only HMAC fake, durable verified
inbox persistence, claims/leases, bounded retry, owner replay, guarded raw purge,
canonical confirmation, settlement/fee/dispute/confirmation observations and
semantic reversal/restoration identity. No production PSP adapter or webhook
endpoint is installed. Existing finance effects were extracted for reuse on the
same transaction handle, preserving their independent mathematical guards.

M12.3 adds evidence-backed reconciliation/link/distinct/reject, typed identity
binding and canonical reads. Similar customer/value/civil-date only opens PENDING;
proof must positively identify the same money or a distinct transfer. Original
manual facts and raw external references survive corrections. Current financial
read models keep fees and disputes separate from principal, and distinguish
unknown fee from proven zero. These are financial reads, not M14's 44 metrics.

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
  before locks. Defaults: batch 20, invocation 45s, provider read 10s, lease 90s,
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

Recorded narrow results before final regression: 13 new financial goldens,
6 schema tests, 6 RLS tests and 18 concurrency/lifecycle cases passed. Unit 54,
format/lint/typecheck and production build also passed before the final hardening;
final runs below supersede these preliminary results. Failed development runs
were corrected through forward migrations and explicit assertions, never by
weakening invariants. Test reports/logs are retained under test-results/m12-*.

Reproduction uses Node 24.14.1, pnpm 11.19.0, Next 16.3.5, PostgreSQL 18.6;
DOCKER_CONTEXT=default, JABOTIOS_TEST_COMPOSE_PROJECT=jabotios-m12-b3e3-test,
JABOTIOS_TEST_PG_PORT=54351. Suites sharing this database run sequentially with
actual app_user_runtime/app_system_runtime/app_public_runtime credentials and
pg.Pool connection reuse. These are not owner/BYPASSRLS requests and do not prove
a hosted transaction pooler. The disposable namespace is separate from all
existing previews/providers. No production data or real PSP operation is used.

M12.4 executed scripts/test/finance-gate.mjs on the committed implementation:
FINANCE_GATE=PASS, 52 unique IDs, 0 failed/skipped; 51 golden and 150 concurrency
tests passed. The complete suites used the same clean implementation SHA before
and after execution and every literal FG-001–052.
FG-039/040 live in concurrency; FG-051 has two variants. Case count is never
substituted for 52 unique contract IDs. Its manifest retains coverage, runtime,
migrations and each concurrency result; full reports/logs remain locally.
The runtime identity was app_user_runtime, PostgreSQL 18.6, rolsuper=false and
rolbypassrls=false; all 51 migration versions are recorded in the manifest.

## Integrated execution

| Check                                              | Result                                                                           | Local evidence                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `pnpm test:unit`                                   | 54 passed, 0 failed/skipped                                                      | `test-results/m12-unit-final.json`                   |
| `pnpm test:db`                                     | 63 passed, 0 failed/skipped                                                      | `test-results/m12-db-final.json`                     |
| `pnpm test:rls --hookTimeout=30000`                | 88 passed, 0 failed/skipped                                                      | `test-results/m12-rls-final.json`                    |
| `pnpm db:check`                                    | PASS; PostgreSQL 18.6, 48 app tables, 51 migrations, 0 public relations          | command output                                       |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | PASS                                                                             | `test-results/m12-{format,lint,typecheck}-final.log` |
| `pnpm build`                                       | PASS after the server redirect correction                                        | `test-results/m12-build-final.log`                   |
| `node scripts/test/finance-gate.mjs`               | PASS; 52 unique FG IDs, 51 golden + 150 concurrency tests, 0 failed/skipped      | `finance-gate.json`; `test-results/finance-gate/`    |
| Production browser regression                      | PASS; 25 inherited scenarios + 1 corrected focused M12 repeat, 26 distinct cases | `test-results/m12-e2e-{full,final}.log`              |

Total: 432 distinct applicable tests passed; repeated runs are not additional
cases. The complete production regression passed all 25 inherited scenarios;
its new M12 case initially failed and subsequently passed the focused rerun after
the server navigation correction and precise success-status locator. This is
explicitly combined regression evidence, not a claim of one all-green 26-case run.
All four screenshots in `screenshots/` were inspected at 320/390/768/1440;
no clipping, horizontal overflow or exposed raw payload/provider secret was found.

The final DB suite includes empty migration replay and populated M11 upgrade,
capturing every prior column of all 42 existing tables before/after all nine
forward migrations. Its physical constraint tests assert expected FK, unique,
check and append-only failures. Historical policy/table prefix assertions were
updated to exclude later M12 objects explicitly. The long four-reference test
has a local 90s budget for its many separate real-PostgreSQL subprocess probes.

Old financial RLS tests now assert exact zero rows for SYSTEM without a live
claim, matching M12's explicit grants; PUBLIC remains permission-denied, including
SYSTEM access to payment attachments. Invalid lock kinds remain rejected while
ACCOUNT is now valid and scoped. No constraint, policy or authorization was
weakened to obtain a pass. Independent review confirmed these test adaptations.
One overloaded development run timed out in the old M4 fixture hook and skipped
four cases; the complete sequential rerun above passed all 88, using a 30s hook
setup budget without changing the repository config or domain deadlines.
The first complete golden run passed 50/51; FG-008's fixture assumed its event
would be in the first queue batch despite earlier RLS fixtures. Its bounded
selector now drains unrelated test deliveries through real runtime finalization,
matching the existing concurrency fixture. FG-008 passed the targeted rerun;
the complete committed Finance Gate passed afterward, with no financial
assertion removed or domain behavior changed.

The browser found a real success-message race: revalidation removed a resolved
case/form before its client effect could navigate. Both M12 actions now redirect
on the server after the protected command, outside the failure catch. Error
responses still preserve fields/operation key; transport uncertainty retains its
original payload. The correction received independent read-only review and a
fresh production build. An initial disposable Supabase Storage startup health
timeout was resolved by a normal isolated restart. Existing previews were never
reset. Historical PNGs regenerated by inherited tests were restored to their
committed versions; only new M12 screenshots are retained. The disposable M12
provider was stopped after verification; existing previews remain untouched.

Before the final browser invocation, complete DB/RLS/golden/concurrency and static
reports were copied to `TEMP/jabotios-m12-evidence-b3e3`, outside Playwright's
cleared output directory. They were restored to the paths above afterward, and
the final unit suite was rerun (54/54) with both report and backup retained.
The committed Finance Gate manifest independently retains all 52 ID mappings,
150 concurrency results, role/version, migration versions and code SHA.

`normative-identities.json` records all eight verified normative hashes and three
identical plan copies at the integrated implementation. Dependencies/lockfile,
normative texts and previously applied migrations retain their original content.

## Residual scope

Inherited M5-SEC-001 and hosted-pooler/release evidence remain later gates. No real
PSP sandbox/production adoption, M13 recurrence, M14 analytics 44/44 or M16 legal
policy adoption/release is claimed. Existing previews, dependencies, storage
policies, accepted snapshots and all earlier execution/finance facts are preserved.
No push, merge, tag or deploy is authorized or performed.
