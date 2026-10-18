# M11 — effective reversal and principal restoration

Status: PASS — M11.1/M11.2/M11.3 complete.

Authorization: user requested M10 and M11 if feasible on2026-10-18. M10 passed
at aff5d694b45d42374103964ee3b4a053c64163b1. Starting branch
codex/m11-reversals, clean worktree C:/Users/garot/.codex/worktrees/82d4/JabotiOS.
Approved plan docs/implementation/06_IMPLEMENTATION_PLAN.md v1.1-final,
canonical LF SHA2566ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d.
No normative changes or dependencies.

M11.1 realizes02 E27/E28/E29 and03 T27/T28/T29. Forward migration
202610180006_m11_1_reversal_restoration.sql adds immutable payment_reversals
and payment_restorations, final allocation-reversal cause XOR and reinforced
same-tenant/payment/currency FKs. Both new tables use FORCE RLS and FIN access;
the locking role has only narrow function access and no fact updates. Current
payment balances independently preaggregate reversals, restorations,
allocations and allocation reversals.42 app tables/42 migrations; no extra
domain tables. Existing migration history is preserved.

M11.2 implements ReversePayment/RecordEffectiveReversal with the exact
pre-operation bound max(0,r-U)<=x<=min(r,A), r<=G-R, explicit selected origins
and per-allocation remaining limits. Reversal and withdrawal facts, audit and
receipt commit atomically under L-FIN. CHARGEBACK is an effective fact;
pending dispute is rejected. Evidence and reason are required. Money remains
decimal strings/bigint throughout. No provider call, refund dispatch or
financial outbox is introduced.

M11.3 implements RestorePayment against one specific reversal and its
remaining restorable amount. Restoration decreases R and increases U; it
never revives old allocations. Existing AllocatePayment is reused explicitly.
Queries expose reversals, remaining/restorable balances, restorations and
withdrawal effects with pagination. Authenticated BFF actions derive tenant
and membership, deny WORKER, and dispatch closed typed inputs. Mobile forms
retain values/operation IDs on errors and clear only on confirmed success.
Origin selection includes the receivable label and available amount.

Decisions and review repairs:

- IMPLEMENTATION_DECISION-FIN-009: a temporary SQL delta/window query checks
  every effective-time prefix of the affected payment before a reversal or
  restoration commits. Facts at the same timestamp are grouped atomically.
  Backdated money cannot consume a later restoration or correction release.
  PostgreSQL microseconds are preserved, without introducing a persistent
  ledger or analytics catalog.
- IMPLEMENTATION_DECISION-FIN-010: the shared financeCommand checks immutable
  tenant financial audit timestamps after acquiring the organization root
  and checking prior receipt. An older transaction restarts before any effect
  if a later-started financial command already committed first. At most3 whole
  transaction attempts reuse the same normalized payload/hash/operation ID;
  exhaustion fails explicitly. All17 active M8–M11 monetary command names are
  covered. Every current writer atomically records its audit and uses the
  same required transaction_timestamp default as its facts. Existing tenant-wide
  OWNER/MANAGER audit SELECT suffices; no grant/helper/schema expansion.
  This preserves logical conservation at historical knowledge cutoffs while
  retaining normative registration defaults and earlier migration-prefix tests.

M11 literal golden coverage:

| Contracts         | Evidence                                                                          |
| ----------------- | --------------------------------------------------------------------------------- |
| FG014/015         | Full/partial refund, exact reopened debt and stable receipt replay                |
| FG016/017/018     | U consumption, explicit withdrawal lower bound and atomic rejection               |
| FG019             | Effective chargeback with original payment preserved                              |
| FG021/022         | Specific restoration, then separate new allocation; old withdrawals intact        |
| FG035/036/037/038 | Principal/origin/withdrawal upper bounds, invalid alternatives                    |
| FG039             | Two real connections blocked at the root; allocation versus refund has one winner |
| FG045             | August payment/September effective reversal remains a negative September flow     |
| FG049             | Partial restoration followed by new reversal conserves each origin                |

Targeted M11 results: golden14/14; concurrency8/8; schema2/2 and populated
upgrade1/1; RLS2/2. The concurrency tests additionally cover same-key replay
on separate connections, competing restorations, rollback after inserted
backdated facts,101 selected allocation origins, and older reversal/allocation
transactions consuming a later-registered restoration. The latter tests use
a real older BEGIN on a one-connection runtime pool and assert fact/audit/
receipt registration timestamps and the actual T/K snapshot.

The upgrade test creates a complete populated M10 prefix, preserves every row
of all40 previous tables (including actual corrections and withdrawals), then
applies M11 and compares old columns. Empty replay and constraint/cause/FK/
immutability negatives are tested against PostgreSQL. RLS tests use actual
app_user_runtime, app_public_runtime and app_system_runtime; tenant A/B,
missing/empty/invalid context, suspended membership, WORKER denial, savepoint,
rollback, reused pool connection and narrow helper privileges are covered.

Independent read-only finance review PASS:17 writer aliases, audit watermark,
prior-prefix compatibility, payment effect chronology and snapshot formulas.
The specialist inspected tests but did not execute them; root validation is
recorded separately below.

Runtime: Node24.14.1/pnpm11.19.0/Next16.3.5/TypeScript6.0.3/Vitest5/
Playwright1.63/SupabaseCLI2.117/PostgreSQL18.6. Standalone disposable PostgreSQL
on loopback54331; actual user/public/system runtime roles have no owner or
BYPASSRLS authority. DOCKER_CONTEXT=default. Database suites run sequentially.
Browser uses isolated TEMP/jabotios-m11-e2e-82d4 on61321/61322, app3200,
JABOTIOS_TEST_SUPABASE_WORKDIR and JABOTIOS_E2E_PRODUCTION=1. Existing preview
providers and unrelated containers are preserved.

Validation commands: pnpm test:unit; pnpm test:db; pnpm test:rls;
pnpm test:concurrency; pnpm test:golden; pnpm db:check; pnpm test:e2e;
pnpm format:check; pnpm lint; pnpm typecheck; pnpm build; git diff --check.

DEFERRED_FINDING-M11-001: an initial full browser run passed19/20. One preexisting CRM create action in
the M10 scenario encountered an internal redirect fetch ECONNRESET before its
assertion; M11 itself passed. The complete20-scenario rerun passed20/20
after the shared transaction change; no retry or assertion weakening was added.
An unrelated early-closed RSC stream warning also appeared in a passing
organization-switch test. No transport refactor is included in this financial
milestone; no reproducible functional failure remains in the completed rerun.

Final production browser:20/20 PASS,390x844 mobile screenshot visually inspected,
no horizontal overflow. Both M10 scenarios, M11 reversal/restoration/reallocation,
all prior operational flows and private financial receipt access passed.
The disposable provider stopped automatically. Historical M8/M9/M10 screenshots
regenerated by the regression were restored to retain their original evidence.
Final unit54/54, lint/typecheck/build PASS. Database/RLS regression55/55 and82/82
passed after the shared helper change. Full concurrency132/132 and goldens38/38
PASS on the same integrated implementation. DB_CHECK=PASS: PostgreSQL18.6,
42 app tables/42 migrations, no public relations. No final failure or skip.
Final scoped M11 RLS2/2 also PASS with direct WORKER and empty/invalid context
assertions for both new tables. It adds no duplicate case to the distinct
total381 (unit54 + DB55 + RLS82 + concurrency132 + golden38 + browser20).

Changed surface: payment-effects.ts/payment-effect-queries.ts, financeCommand in
receivables.ts, withdrawal cause/validation in corrections.ts, conservation in
payments.ts, T/K query in correction-queries.ts; authenticated payment-effects
actions, forms, panel, payment detail and scoped CSS; forward migration006;
M11 schema/upgrade/RLS/concurrency/golden/browser tests and prior-prefix catalog
assertions; status, continuation, M10 SHA closure and this evidence/mobile image.

Residual limits: M12 owns the complete52-golden Finance Gate and provider-neutral
identity/inbox/reconciliation. M14 owns44 analytics contracts. M5-SEC-001 and
hosted pooler/release evidence remain inherited later gates. Existing independent
Storage policies are unchanged; the browser regression covers private financial
receipt access. No production mutation, external PSP effect, push, merge or
deployment is claimed.

All eight normative canonical LF hashes remain unchanged; both repository
copies of the approved plan match its expected hash. Final implementation SHA
is recorded immediately after the atomic commit. No implementation source
changed after the final production build; only stronger RLS assertions and
documentation followed it.
