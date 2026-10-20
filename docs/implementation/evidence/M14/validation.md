# M14 — analytics for a small pilot

Status: PASS. M14.1–M14.3, Analytics 44/44, Finance 52/52 and the final complete
local regression pass. Earlier timeout attempts and their limits remain recorded.

Start: `13da01defe5fe3b897899b76b61af597197e8f90`, clean
`codex/m13-recurrence`. Active branch: `codex/m14-pilot-analytics`.
Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
canonical LF SHA256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Prerequisite M13 schema/finance gates PASS; all eight normative identities and
three plan copies were verified before the first edit. No normative edit.

## Scope and implementation decisions

- M14.1 realizes MC-001–008 and MC-025–030 from immutable base financial facts,
  with independent aggregates, exact minor-unit strings, historical knowledge K,
  inclusive balance T and separate civil period boundaries in IANA timezone Z.
  Fee coverage never infers missing fees as zero. Eligible supersedes chains are
  resolved within K. Restated duplicate flow differs explicitly from T balance;
  the nonmonetary bridge only refers to the affected payment cohort/cut.
- M14.2 realizes MC-009–024 and MC-031–044. First/last sent and first response
  use distinct series grains; workload deduplicates job/visit assignment pairs.
  Customer debtor/payer identities stay separate. Recurrence attribution is an
  exact snapshot with nonrecurrence/U buckets, not a period cashflow. Textile
  keeps item/unit/operation grains, final output uses the last applicable stage,
  and signed compensation flows use their own dates. Scope-reduced metadata also
  respects historical knowledge. Deliveries have exactly one row per item/unit.
- IMPLEMENTATION_DECISION-ANA-001: six O/M default cards (net received,
  outstanding, overdue, open jobs or Textile WIP order count, scheduled visits,
  due recurrences), three assigned operational cards for W, additional groups
  loaded only on request. No automatic refresh, chart library, dashboard builder,
  additional metrics or metric background jobs. W has only assigned Field and
  operation WIP/rework; broad Textile final/plan/finance is denied.
- IMPLEMENTATION_DECISION-ANA-002: direct parameterized SQL in the existing
  monolith is sufficient. No new table, migration, materialized view, dependency,
  cache, warehouse or infrastructure. Each report authenticates and requires an
  operational organization, then reads one READ ONLY REPEATABLE READ handle.
  Statement timeout is 8 seconds; civil periods are bounded to 366 days. Existing
  RLS/invoker views and the narrow assigned-operation balance helper remain the
  authorization boundary. Current views are never reused for historical money.
- IMPLEMENTATION_DECISION-ANA-003: immutable flow/cohort queries support K;
  mutable operational/agenda/item-state metrics reject explicit historical K.
  Their current snapshot is recorded separately. CSV preserves every exact
  parameter, label, component and dimension plus emitted content; it does not
  promise recovery of a previous MVCC snapshot. Downloads reauthorize their own
  request, are private/no-store, deny P/S and escape spreadsheet formulas.

## Review and evidence boundary

Independent read-only review found and resolved integer microsecond transport,
fee subtotal compensation, suspended-organization denial, bridge cohort scope,
unrequested expensive queries, Textile operation/final labels, historical scope
metadata and incomplete synthetic delivery histories. Final bounded reread found
no remaining blocker on those corrections. Review is not represented as executed
test evidence.

Independent historical metric fixtures use transaction-local administrator
replica mode to import fixed snapshots; CHECK/unique constraints stay enabled.
Every report assertion then runs through actual app_user_runtime transactions.
These fixtures prove analytic semantics, not authorization of domain writers;
existing domain/RLS/concurrency suites prove those commands separately.

Compatibility: pinned Node24.14.1/pnpm11.19.0/Next16.3.5/PostgreSQL 18.6.
The installed Next page/route-handler guides were read before implementing the
new server page and authenticated download. No framework/provider substitution.
Local standalone namespace `jabotios-m12-b3e3-test`, port 54351. Disposable browser
provider `TEMP/jabotios-m14-e2e-b3e3`, API64321/DB64322; production browser
regression application3252 and temporary screenshot preview3251. Both M14
application processes and only the disposable M14 browser provider were stopped
after capture. Existing previews are preserved. Raw reports live outside Playwright's cleared
output directory at `TEMP/jabotios-m14-evidence-b3e3`.

Local evidence is not hosted pooler, production, retention/recovery or PSP
activation evidence. M15/M16/M17 remain outside this authorization.

## Validation at the committed implementation

Final implementation/test SHA: `8ac6ad451ad60fce0ba9461cf7525401c779050e`.
Production application source SHA: `45733bb5dd8e17881d47650193d2999ef8a0acd4`.
The sole intervening change synchronizes the browser test with App Router focus
restoration before native keyboard disclosure. Application, SQL, dependencies
and database tests are identical at these two SHAs. Closure changes only evidence
and status documentation.

| Gate                                               | Result                                    | Evidence                                                                    |
| -------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | PASS                                      | Repeated at final implementation/test SHA                                   |
| `pnpm build`                                       | PASS                                      | Production application source at `45733bb`                                  |
| `pnpm test:unit`                                   | 60 PASS                                   | `base-gates.json`                                                           |
| `pnpm test:db`                                     | 67 PASS                                   | `base-gates.json`                                                           |
| `pnpm test:golden`                                 | 106 PASS                                  | `base-gates.json`, `analytics-gate.json`                                    |
| `pnpm test:rls`                                    | 99 PASS                                   | `base-gates.json`                                                           |
| `pnpm test:concurrency`                            | 162 PASS, complete clean-instance command | `base-gates.json`, `concurrency-diagnostics.json`                           |
| `pnpm test:e2e --reporter=line,json`               | 29 PASS                                   | `browser-gate.json`; production mode                                        |
| `pnpm db:check` and independent catalog rechecks   | PASS                                      | `schema-gate.json`, `schema-reproduction.json`; 50/50 tables, 62 migrations |
| Metric coverage                                    | MC-001 through MC-044                     | `analytics-gate.json`; literal passing assertions                           |
| Financial regression                               | FG-001 through FG-052                     | `finance-gate.json`; actual runtime transaction layer                       |
| `git diff --check`                                 | PASS                                      | Closure diff, with historical screenshots restored                          |

The initial complete concurrency run passed 161/162 cases; the unchanged inherited
VOID case with more than 100 allocation origins exceeded its existing 180-second
timeout. Its focused repetition passed in 88.35 seconds; the second complete run
passed it in 44.17 seconds, but a different inherited full-reversal case exceeded
180 seconds. The entire eight-case M11 file repeated that timeout in the same
accumulated database. The reversal case had passed in 79.52 seconds in the first
complete run. All attempts are retained in concurrency-diagnostics.json; neither
failed complete command is presented as a clean pass.

A previously unused local Compose namespace, jabotios-m14-concurrency-b3e3 at
port 54361, then replayed all 62 existing migrations from empty. Catalog 50/50 and
the real non-superuser/NOBYPASSRLS app_user_runtime were independently verified.
The entire eight-case M11 file passed there, with the large-origin case taking
31.90 seconds. The subsequent COMPLETE concurrency command passed 162/162, zero
failed/pending, in that same fresh PostgreSQL 18.6 environment. No code, constraint,
role, timeout, test selection or configuration was weakened. The owned container
is now stopped and its volume retained; inherited namespace 54351 was not reset.

Finance 52/52 combines the complete passing golden and final complete concurrency
reports at identical financial source/test/config/schema revisions. Base/golden
suites used namespace 54351; the final concurrency suite used 54361. Environments
are explicit in finance-gate.json. The milestone-specific M12/M13 gate runner
was not changed or claimed to support M14.

The golden suite includes 55 new analytics cases. Four RLS, three unit and two
browser cases add 64 distinct M14 tests. Unit 60 + DB 67 + golden 106 + RLS 99 +
concurrency 162 + browser 29 = 523 distinct passing cases. Focused/file repetitions
and repeated complete attempts add zero to that count. Final selected suites
have zero failed/skipped cases; raw earlier failures remain disclosed.

DEFERRED_FINDING-M14-PERF-001: inherited financial commands with more than 100
allocation origins have environment-sensitive timings in the accumulated
synthetic database (about 1582 organizations at inspection). The exact cause is
not isolated or declared fixed. Capture plans and representative timing during
release preparation before any production capacity claim. This does not block
the M14 build artifact: its financial source is unchanged and the final complete
regression passes on the verified clean instance.

An initial keyboard assertion raced App Router focus restoration. The test now
waits for focus on the current native disclosure before pressing Enter; both the
focused browser repeat and full 29-case production regression pass. No custom
keyboard handler, extra tabindex or application workaround was introduced.

Default analytics do not poll. Only requested metric groups execute; Field
workload and recurrence monetary attribution are omitted from the default
selection. Each SQL statement has an 8-second timeout and civil queries permit
at most 366 days. These are bounded implementation choices, not a production
capacity or latency claim. Local integration proves correct behavior; it does
not establish production-scale performance.

## Screenshots and delivery boundary

Six actual production-browser PNGs are retained in `screenshots/`: the six-card
pilot at 320/390/768/1440, financial details at 390 and assigned-only WORKER at 390. All were visually inspected; captured pages have no horizontal overflow.
Data is synthetic and the per-capture state/cutoff can differ. Native disclosure
and date labels were also exercised through browser assertions.

Historical milestone PNGs overwritten by the inherited E2E suite were backed up
outside the repository and restored exactly. Only M14 captures belong to this
diff. Local image links did not work for the remote ChatGPT client, so exact image
payloads were sent in the conversation. Remote rendering is still unconfirmed;
no publicly hosted URL or successful remote download is claimed.

No active Freeze conflict, plan deviation, new production dependency, domain
writer change or schema migration was necessary. No production action, external
PSP activation, push, merge, tag or deploy was performed.
