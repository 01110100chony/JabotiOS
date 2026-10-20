# M14 — analytics for a small pilot

Status: IN_PROGRESS. Implementation and focused verification are present;
integrated final gates must pass before milestone closure.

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

Compatibility: pinned Node24.14.1/pnpm11.19.0/Next16.3.5/PostgreSQL18.6.
The installed Next page/route-handler guides were read before implementing the
new server page and authenticated download. No framework/provider substitution.
Local standalone namespace `jabotios-m12-b3e3-test`, port54351. Disposable browser
provider `TEMP/jabotios-m14-e2e-b3e3`, API64321/DB64322/application3251.
Existing previews are preserved. Raw reports live outside Playwright's cleared
output directory at `TEMP/jabotios-m14-evidence-b3e3`.

Local evidence is not hosted pooler, production, retention/recovery or PSP
activation evidence. M15/M16/M17 remain outside this authorization.
