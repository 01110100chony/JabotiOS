# Current continuation — Security & Integrity Hardening complete locally

User-authorized audit/fixes on codex/jabotios-security-hardening, worktree
jabotios-security-hardening/JabotiOS. Base ae9e0a740ed616cbde8772007ddbc6fd0dced4ce;
final code233a7c8b6dc53d2419cb01af36586baa936e9521. Application/build/browser
checkpoint dda14fc; Auth recoverya41d41d. Final YAML-only CI variables pass
semantic actionlint. No code changes remain under the authorized bounded plan.

627 distinct selected PASS: unit106,DB67,RLS128,golden106,concurrency174,real
Storage11,production-browser35, all52FG/44MC. No final skips/retries/flaky cases.
Node24.22.1/pnpm11.19/Next16.4.1;63 migrations/50 tables, runtime roles not
owner/superuser/BYPASSRLS; static/build/format/diff PASS. Component SHAs, exact
case/command hashes and prior failures are explicit in docs/audits/evidence/
security-integrity-20261028.json. Audit/backlog and execution plan are adjacent.

Fourteen bounded findings corrected, including cookie recovery without manual
clearing and independent local provider keys. Original3260 preview is untouched;
changes are isolated for review. Local key migration requires a fresh login and
restart of pending local PKCE flows; ambiguous legacy cookies are not imported.
BFF getUser/membership/RLS stay authoritative even if proxy claims refresh fails.

Actual GitHub evidence:2cf71c0 CI passed;ae9e0a7 EXP CI failed disposable-workdir
guard in test2, then exceeded the20-minute job limit during progress28. New
workflow uses exclusive temp preparation, three independent20-minute validation
jobs and strict always-running foundation3/3. Exact CLI was replayed locally on
a fresh provider and all35 browser tests passed. No new remote CI, push, merge,
deploy, tag, production migration or real PSP was run. Do not infer remote PASS.

Own PostgreSQL54481 stopped, its synthetic volume retained. Own E2E64721/64722/
app3271 and Storage64821/64822 stopped by runners; pre-existing providers remain
untouched.95 historical PNGs restored/verified;47 replacements retained in task
TEMP archive. Raw synthetic logs are ignored and copied to the task archive.

Commercial pilot remains unapproved: hosted pooler/roles/Storage/TLS/log/runtime,
global abuse controls, adopted retention and joint DB/object restore evidence are
open release gates; residual Auth availability and accumulated capacity need
measurement. No M15/M16/M17 activation. Earlier EXP/M14 notes below are historical
and do not authorize push for this audit.

# Current continuation — EXP-00–07 complete

Approved pilot experience v1.0 complete on codex/m14-pilot-analytics, b3e3/JabotiOS. Application/migration cefc141455666a04d87ea43958ac44b35a2b05f5; test-selector closure 7be6769f69ca41243e2d4f6c28174402bab3bb68. Final 578 distinct selected cases PASS: unit65,DB67,RLS128,concurrency167,golden106,actual Storage11,production-browser34. Full52 FG/44 MC literal coverage,63 migrations/50 tables, format/lint/typecheck/build/diff PASS. Five scopes integrated; new explicit Field PDF2 with V1 preserved, Textile closure in application. No new feature work remains under this plan.

Current report evidence/EXP/EXP-07-validation.md, gates/case map/security review/image-preservation and PDF layout proof. Local/synthetic only; inherited M14-PERF-001/M5-SEC-001 and hosted-pooler/release evidence remain outside EXP. Next stream-close navigation diagnostic remains disclosed, no cause/fix invented. Browser first attempt had three stale selectors; subsequent workshop navigation timeout retained, isolated same-source/timeouts pass; final distinct31+2+1 selection explicit. Storage startup first failed before tests; same namespace restarted healthy without bypass then actual suite passed. No subagents. User authorized push/tests; recheck remote before non-force push; no merge/deploy/tag/production/PSP. No M15/M16/M17 reclassification.

Own PostgreSQL54371 and Supabase65421/65422 preserved; test server3260 stops after runs, separate Storage65521 provider stopped by runner. Historical captures verified/restored; final8 images retained separately. Older continuation notes below are historical and do not reopen completed EXP steps.

# Current continuation — EXP-05 complete, EXP-06 in progress

Latest committed application 707e83e6e090ac065349d1d08206a51d78c14235 on codex/m14-pilot-analytics, b3e3/JabotiOS. Approved PILOT_EXPERIENCE_PLAN.md v1.0 hash84cb53ac4d8c00aa41382f16aa6543c2147f532fda5a92045d0fff9cbfa64b7e. EXP-00–05 PASS. Customer real RLS6/unit61/production browser1 + inherited M3 browser1 pass;8 final images inspected, actual query plans recorded. Full financial52/analytics44/storage/integrated regression remains EXP-07.

EXP-06 started independently while customer browser ran, as recorded before edits in its preflight/ledger. Its PDF files/action/Field page/unit fixtures are known uncommitted work, not part of EXP-05. V1 baseline checksum895093c214d70713bbdedc8685595779c07e43f9ec08e5f17d62a50487314312 pinned before renderer edit. PDF skill read, artifact marker successfully run exactly once for3 outputs. Bundled Poppler/Python available; V2 unit/render/security/browser work not complete. Keep historical PDFs/outbox V1, explicit model2 for new app emissions. No Textile PDF.

No subagents. User authorizes necessary tests, Supabase and push; no push yet. Do not merge/tag/deploy/mutate production/activate PSP or reclassify milestones. Preserve local namespaces54371/65421/65422/3260 and all other previews. Raw reports TEMP/jabotios-exp-*. Earlier history follows.

# Current continuation — EXP-04 complete

Approved PILOT_EXPERIENCE_PLAN.md v1.0, hash84cb53ac4d8c00aa41382f16aa6543c2147f532fda5a92045d0fff9cbfa64b7e. Worktree b3e3/JabotiOS on codex/m14-pilot-analytics. Latest implementation 4955ed67db96e26fdfc1696f56d6bbd426ea2517. EXP-00–04 PASS; EXP-05 customer memory, EXP-06 Field PDF V2 and EXP-07 integrated regression remain. No new subagents. User authorizes tests/Supabase/push; no push yet, no merge/tag/deploy/production/PSP.

EXP-04 real runtime RLS10/concurrency19/unit61, final MANAGER production browser and inherited OWNER/WORKER production browser pass. Eight quantity/composition captures inspected, reduced motion and keyboard checked. Complete totals independent of25-row pages,101 named-command facts, original/compensation navigation, exact units, closed-order historical labeling, correction review preserves drafts. Existing domain writers unchanged. Query plans local only; no new schema/policy/grant/dependency. See evidence/EXP/EXP-04-validation.md and gates manifest. Prior failed test attempts retained and explained.

Continue with EXP-05 after its ledger preflight. Preserve task namespaces PostgreSQL54371 and Supabase65421/65422, app3260; do not reset other providers. Prior details/history follow.

# Current continuation — approved pilot experience EXP v1.0

Worktree C:/Users/garot/.codex/worktrees/b3e3/JabotiOS, branch codex/m14-pilot-analytics. User approved PILOT_EXPERIENCE_PLAN.md v1.0 (canonical LF84cb53ac4d8c00aa41382f16aa6543c2147f532fda5a92045d0fff9cbfa64b7e), starting M14 SHA2cf71c0. No branch switch/reset. EXP-00/01/02/03 PASS; latest application SHAc113684ba4a1c701ff7f6cc914d6a0768328e6a4. EXP-04–07 are next, not complete. Ledger and evidence/EXP contain scope, commands, identities and limitations.

EXP-03 has real authorized lineage, canonical obligation lookup, exact request/occurrence history and bounded internal return navigation. RuntimeRLS4, unit61, final production-browser1 and static/build/visual pass. Eight new synthetic PNGs inspected. Earlier inherited browser passes and failed fixture/locator attempts remain disclosed; full integrated finance52/metrics44/storage/browser regression remains EXP-07. Next logged an RSC destination-stream-close diagnostic in a passing navigation run; no cause/fix is claimed.

Local PostgreSQL jabotios-exp-b3e3 at54371 and Supabase TEMP/jabotios-exp-e2e-b3e3 at65421/65422 remain owned by this task. Browser test server3260 stops after each run; do not reset other providers/previews. Historical PNG backups: TEMP/jabotios-exp-historical-pngs/manifest.json. Raw reports: TEMP/jabotios-exp-*.json/log. Node24.14.1/pnpm11.19.0/Next16.3.5,62 migrations. No new schema/policy/dependency or official metric. No subagents used for execution.

User authorizes necessary tests, Supabase tooling and push. No push yet. Before pushing, verify remote branch progression; never force push. No merge/tag/deploy/production mutation/PSP or M15/M16/M17 activation. Latest documentary closure follows the application commit. The sections below preserve prior M14 history, not the current EXP status.

# Continuation — M14 lean pilot analytics

M14 is PASS on `codex/m14-pilot-analytics`, worktree
`C:/Users/garot/.codex/worktrees/b3e3/JabotiOS`. Start SHA
`13da01defe5fe3b897899b76b61af597197e8f90`; final implementation/test SHA
`8ac6ad451ad60fce0ba9461cf7525401c779050e`. Production application source is
identical to `45733bb5dd8e17881d47650193d2999ef8a0acd4`. Approved plan v1.1-final
and normative identities are unchanged. Ledger: `IMPLEMENTATION_STATUS.md`;
current evidence: `docs/implementation/evidence/M14/`.

All 44 MC contracts and 52 FG IDs are covered. Unit 60/DB 67/golden 106/RLS 99/
concurrency 162/browser 29 = 523 distinct PASS, 64 new M14 tests; final suites have
zero failure/skip. Static/build/catalog/diff PASS. Six O/M default cards, three
assigned-only W cards, groups on request and exact authenticated CSV are present.
No polling, metric background process, schema migration, dependency or aggregate
cache. Database remains 50 tables/62 migrations; financial writers are unchanged.

Earlier complete concurrency attempts timed out in inherited large-origin cases;
all attempts are disclosed. A fresh isolated namespace at 54361 replayed 62
migrations, verified actual runtime/catalog and passed the complete 162-case run
without changing source/timeouts/constraints. DEFERRED_FINDING-M14-PERF-001 keeps
accumulated-database financial timing investigation for release preparation;
its exact cause is not declared fixed. This is local build evidence, not a
production-capacity claim. Hosted pooler/M5-SEC-001/release evidence remain later.

Six actual synthetic PNGs are retained and visually inspected. Image bytes were
sent in chat after local links failed for remote ChatGPT; remote rendering is
unconfirmed, with no hosted image URL. Historical PNGs were restored. Own M14
browser provider/preview and clean PostgreSQL container are stopped; the clean
volume is retained. Preserve inherited namespace `jabotios-m12-b3e3-test`,
port 54351, and all pre-existing previews. Raw reports remain under
`TEMP/jabotios-m14-evidence-b3e3`. M15/M16/M17 are not authorized. No push,
deploy, real PSP or production mutation occurred.

## Previous M13 closure

M13 is PASS on `codex/m13-recurrence`, worktree
`C:/Users/garot/.codex/worktrees/b3e3/JabotiOS`. User authorized M13 and necessary
local validation; start SHA `2eef208b6d6c35c682778766e9390def3aa5f958`.
Current implementation/test SHA `cec4354`; application source is unchanged
since the visually corrected `dd4f2af`. Approved plan and normative hashes remain
unchanged. The active ledger is `IMPLEMENTATION_STATUS.md`; current evidence is
`docs/implementation/evidence/M13/`.

The schema has 50 tables and 62 migrations. Recurrence commands, queries,
claim-scoped daily generation, lineage to work/receivable and scoped Oficina UI
are present. Browser regression 27/27 and four-width visual inspection passed.
Final gates: unit57/DB67/RLS95/golden51/concurrency162/browser27 =459 distinct
PASS, zero failed/skipped. Finance Gate52/52 and Schema Gate50/50 PASS at the
same final implementation SHA. Format/lint/typecheck/build/diff PASS. M14 has
not started and requires its own authorization.

Standalone tests use inherited disposable namespace `jabotios-m12-b3e3-test`,
port54351; browser tests use their own `TEMP/jabotios-m13-e2e-b3e3`,
API63321/DB63322/application3241; the M13 browser provider is now stopped.
Preserve all pre-existing previews. Logs and historical-image backups are under
`TEMP/jabotios-m13-evidence-b3e3`. Historical PNGs have been restored; only new
M13 images remain changed. Closure commits documentation/evidence only.

## Previous M12 closure

M12 is PASS on `codex/m12-provider-neutral`, worktree
`C:/Users/garot/.codex/worktrees/b3e3/JabotiOS`, from the clean integrated
M11/Oficina base `c144dbbb53b1f28f97cd65fc82642855476202d0`. User authorized
continuation and careful completion on 2026-10-19. Approved plan remains
`docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final; normative hashes
are unchanged. The active ledger is `IMPLEMENTATION_STATUS.md` and detailed
evidence is `docs/implementation/evidence/M12/validation.md`.

M12.1–M12.3 implementation is present: six tables, nine forward migrations,
authenticated durable inbox, exact canonical payment/effect identities,
append-only observations, evidence-backed reconciliation and scoped Oficina UI.
The integrated database has 48 tables and 51 migrations. A test-only fake
provider proves adapter behavior; no production PSP endpoint or adapter is
enabled. Manual finance remains functional independently.

Final implementation/test SHA `9b1cef01a97cbd8461bba20bba4dbadc23be1ecc`.
M12.4 Finance Gate PASS at `bc9e0744fb0f6eb891efa07125f1f79b1bee6289`:
52 unique FG IDs, zero failure/skip, 51 golden tests and 150 concurrency tests.
Only the browser feedback locator changed afterward; application/SQL/financial
tests/runner/config remain identical. Unit 54, DB 63, RLS 88, DB_CHECK and all
static/build gates passed. Production browser regression passed all 25 inherited
cases; the corrected M12 case passed its focused repeat. Total 432 distinct cases
passed. Four M12 PNGs at 320/390/768/1440 were visually inspected without overflow.

Run shared suites sequentially in the disposable PostgreSQL
namespace `jabotios-m12-b3e3-test`, port 54351, DOCKER_CONTEXT=default. Browser
tests use TEMP/jabotios-m12-e2e-b3e3, API64321/DB64322/application3240. Preserve
all pre-existing previews, especially the user-reviewed M11 application3221.
The disposable M12 browser provider was stopped after verification. Reports/logs
are backed up under TEMP/jabotios-m12-evidence-b3e3 because Playwright clears its
output directory. The committed Finance Gate manifest retains every FG mapping
and concurrency result. Subsequent closure changes are documentation/evidence only.

No production mutation, real PSP effect, push, merge, tag or deploy is authorized.
M13 recurrence, M14 analytics and M16 retention adoption/release remain later
work. Inherited M5-SEC-001 and hosted transaction-pooler evidence remain open.

## Preserved Oficina contemporânea through M11 handoff

UI-M11 visual integration is PASS on codex/oficina-m11-integration,
checkout C:/Users/garot/.codex/worktrees/7b22/JabotiOS. User authorization
2026-10-18; bounded plan docs/implementation/UI_M11_INTEGRATION_PLAN.md,
plan/ledger commit395c826. Functional base a9344c4, visual direction493cc90.
The current M11 implementation was retained; the M6.2 frontend base did not
replace domain code, migrations, financial chronology or the current ledger.

Shell, local Manrope/brand, mobile navigation and creation panels now cover
Field, Textile and operational finance through M11. Named actions/queries,
per-request authorization, exact money and pagination remain intact. Forms
retain payload/key on failure, replay uncertain outcomes and clear only after
confirmed success. Textile corrections preserve selections and wait for fresh
versions before another correction. No src/server/schema/dependency changes.

Validation: unit54/DB55/RLS82/concurrency132/goldens38/browser25 PASS,
386 distinct applicable cases; focused browser repeats11/11,2/2 and final
reflow1/1 PASS. Formatter/lint/typecheck/production build and independent
read-only review PASS.25 real PNGs,320/390/768/1440, no horizontal overflow.
Evidence and coverage: docs/implementation/evidence/UI-M11/. Do not count
repeated runs as new cases. Validated code SHA:
eccd78fa43178d707f1aa6c479612bb35916c4f7. The following closure changes docs only.

Persistent synthetic preview http://localhost:3221, owner one@example.test,
password JabotiOS-test-2026. Provider TEMP/jabotios-ui-m11-e2e-7b22,
API62321/DB62322, never reset after user review began. Final E2E is separate:
TEMP/jabotios-ui-m11-regression-7b22, API63321/DB63322, application3220.
Standalone PostgreSQL namespace jabotios-ui-m11-test on54341; run its suites
sequentially. Preserve every pre-existing preview/provider/container.

M12, Finance Gate52/52, analytics44/44 and release remain outside this task.
Inherited M5-SEC-001 and hosted-pooler evidence remain later requirements.
No external PSP effect, production mutation, push, merge, tag or deploy.

## Preserved M10/M11 handoff

User authorized M10 and M11 if feasible on2026-10-18. Both milestones PASS.
Worktree C:/Users/garot/.codex/worktrees/82d4/JabotiOS, current branch
codex/m11-reversals. Original clean detached checkout5004b86; M9 base
7c680e0fcc2deae2f4023d552913efe41672ad14. M10 implementation SHA
aff5d694b45d42374103964ee3b4a053c64163b1. No user changes overwritten.

Approved docs/implementation/06_IMPLEMENTATION_PLAN.md v1.1-final, canonical LF
SHA2566ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d.
Eight normative hashes unchanged; both plan copies match. No dependency changes.

M10 adds immutable corrections/commercial adjustments, correction-caused
withdrawals, explicit reallocation and duplicate VOID, atomic release-plus-cancel,
current and T/K correction queries, and management BFF/mobile history.
M11 adds immutable effective reversals/restorations, final withdrawal cause XOR,
exact reversal/deallocation bounds, per-origin restoration and separate new
allocation. Original money/allocation facts survive. No fake money or PSP effect.
Effective-time prefix checks and bounded registration-freshness retry preserve
historical conservation; decisions FIN-009/010 are documented in M11 evidence.

Final integrated validation: unit54/DB55/RLS82/concurrency132/golden38/browser20
=381 distinct applicable cases PASS; final scoped M11 RLS2/2 also PASS.
Format/lint/typecheck/production build/diff-check and independent read-only finance
review PASS.42 migrations/42 app tables, empty replay and populated M10 upgrade
preserving all40 old tables. Mobile390x844 inspected; historical M8/M9/M10
screenshots restored after regression. Evidence and mobile image are under
docs/implementation/evidence/M10 and M11. One initial CRM redirect transport
failure is recorded as DEFERRED_FINDING-M11-001; final full browser20/20 passed.

M12 is next and requires a new user instruction. It owns provider-neutral
attempts/inbox/identity/reconciliation and the literal52/52 Finance Gate.
Any added financial writer must participate in the existing L-FIN registration
ordering protocol. Recurrence,44 analytics contracts and release gates remain
later. M5-SEC-001 and hosted pooler/release evidence remain inherited limits.
No production mutation, external PSP operation, push, merge or deployment.

Runtime Node24.14.1/pnpm11.19/PostgreSQL18.6 on54331, DOCKER_CONTEXT=default.
Run DB/RLS/concurrency/goldens sequentially. Disposable TEMP/jabotios-m11-e2e-82d4
on61321/61322, app3200, JABOTIOS_TEST_SUPABASE_WORKDIR and
JABOTIOS_E2E_PRODUCTION=1; provider stopped automatically. Preserve existing
previews3100/providers55321/56321 and unrelated containers.

Final M11 implementation SHA:2c314ab5c3dcb6c2f53a46b19063a3b26868af12.
