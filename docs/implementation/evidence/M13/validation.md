# M13 — recurrence and final schema closure

Status: PASS. M13.1–M13.3 complete. User authorized M13 and all necessary local executions.
Start: `2eef208b6d6c35c682778766e9390def3aa5f958`, clean
`codex/m12-provider-neutral`, worktree `b3e3/JabotiOS`.
Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
canonical LF SHA256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
All normative identities and three identical plan copies reverified. M12/M4 and
the required CRM, quote, Field, Textile and manual-finance slices are PASS.

## Scope and decisions

- M13.1 realizes 02 E34/E35 and 03 T34/T35/SALES plus the five deferred
  recurrence references in T07/T09/T13/T19/T23. Eleven forward migrations
  `202610190010`–`020` retain the applied migration history. The final catalog
  has 50 application tables and 62 migrations; provider tables are excluded.
- M13.2 implements all seven named commands and four queries. OWNER/MANAGER
  can create/edit/disable rules, generate/snooze/convert/dismiss occurrences.
  The Oficina page exposes planning, prospective revision, generation, snooze,
  dismissal and conversion to demand; existing demand screens continue to
  quote/Field/Textile. Direct Field/Textile conversion is also available through
  the typed application command. Each action reauthenticates and rejects extra
  or duplicated fields. WORKER has no recurrence opportunities or totals.
- IMPLEMENTATION_DECISION-REC-001: calculation uses civil ISO dates and an
  absolute anchor index; MONTH clamps each target month against the original
  anchor day, WEEK advances seven civil dates. A command permits at most 1,000
  nominal dates and fails explicitly above that bound. No RRULE or subscription.
- IMPLEMENTATION_DECISION-REC-002: creation and prospective edits atomically
  enqueue a versioned outbox message. Generation maintains a rolling 90-day
  horizon and schedules the next durable wakeup at the next civil midnight in
  the rule timezone. The existing bounded runner/lease/retry infrastructure is
  reused. SQL binds SYSTEM to the exact current claim, tenant, rule, revision,
  horizon and successor date/key/retry budget. Generation, audit/receipt, next
  wakeup and DONE commit on one handle; completed replay probes its exact receipt.
- IMPLEMENTATION_DECISION-REC-003: a prospective edit increments revision and
  resets the generation cursor to `effective_from - 1`; persisted occurrences
  retain identity, date, description and timezone. Duplicate nominal identities
  are skipped while the cursor still advances. Disabling stops new generations
  and preserves pending occurrences.
- IMPLEMENTATION_DECISION-REC-004: SQL derives typed lineage at insertion from
  the proven request/quote/work source. Direct conversion requires reciprocal
  destination and customer coherence at commit. Lineage and the occurrence's
  customer cannot be reassigned. Recurring accepted quotes require work before
  attributed receivables; ordinary/manual obligations remain functional. The
  invoker lineage view independently aggregates descendant IDs once per
  occurrence. No monetary fact is created by generation or conversion.
- M13.3 closes missing common status/FK indexes and the invoker
  `quote_opportunities` relation with one row per series. Conversion-cycle FKs
  are initially deferred. The final checker reads the frozen 03 document and
  verifies all 50 tables, exact columns/types/nullability, declared relationships
  and uniques, PK/tenant keys, FK actions/indexes, status indexes, forced RLS,
  required invoker views, safe helpers/roles and enabled constraints/triggers.
  Runtime negative suites prove the constraints and policy behavior; a count
  alone does not certify the schema. M14 metric semantics are not implemented.

## Review and validation

Independent read-only SYSTEM review found location-permission, mutable-customer,
successor-scope and completed-retry gaps; forward migrations and focused tests
corrected them. Final bounded reread found no remaining confirmed blocker.
Independent catalog inspection identified the original count-only checker and
missing opportunities view. Its exhaustive catalog comparison was incomplete;
the coordinator performed the actual catalog/FK/unique/column checks and real
database verification. Neither review is represented as a test execution.

Current integrated implementation/test SHA:
`cec43544f902313add7b8abbbed3b9200815565d`. Application source is identical to
the visually corrected production build at `dd4f2af`; later commits change tests
only. All seven recurrence commands and four queries are present. Calendar tests
cover month-end/leap-year and civil WEEK; PostgreSQL cases prove parallel
generation, prospective snapshots, stale versions, exclusive conversion,
snooze/disable/dismissal, direct Textile and complete accepted-quote lineage,
forged scope denial, exact completed replay and rollback of a failed finalization.

| Gate                                 | Current result                                                         | Evidence                          |
| ------------------------------------ | ---------------------------------------------------------------------- | --------------------------------- |
| Unit                                 | 57 PASS, zero failed/skipped                                           | `base-gates.json`                 |
| Database                             | 67 PASS, zero failed/skipped                                           | `base-gates.json`                 |
| RLS                                  | 95 PASS, zero failed/skipped                                           | `base-gates.json`                 |
| Schema                               | 50/50, 62 migrations, PASS                                             | `schema-catalog.json`             |
| Production browser                   | 27/27 PASS, zero failed/skipped                                        | `browser-gate.json`               |
| Visual                               | 320/390/768/1440 inspected, no overflow                                | `screenshots/`                    |
| Format/lint/typecheck/build/diff     | PASS                                                                   | repository scripts and local logs |
| Finance 52 FG + complete concurrency | 52 unique IDs; 51 golden and 162 concurrency PASS; zero failed/skipped | `finance-gate.json`               |

Total: 459 distinct applicable cases passed. Repeated focused runs are not
additional cases. The full base and financial gates ran at the final SHA above;
the 27-scenario production browser used identical application source. The Finance
Gate retains every FG mapping and every concurrency result. Full raw reports and
logs are backed up under `TEMP/jabotios-m13-evidence-b3e3`, outside Playwright's
cleared output directory. There is no remaining active-M13 finding or skipped
acceptance criterion. Subsequent closure is documentation/evidence only.

Test environment: Node 24.14.1, pnpm 11.19.0, Next 16.3.5, PostgreSQL 18.6.
Standalone namespace `jabotios-m12-b3e3-test`, port 54351, actual
`app_user_runtime`, `app_system_runtime` and `app_public_runtime` connections,
transaction-local context and pg.Pool reuse. Browser provider is disposable
`TEMP/jabotios-m13-e2e-b3e3`, API63321/DB63322/application3241; all pre-existing
previews are preserved. The M13 browser provider was stopped after validation.
Historical PNGs have been restored from the backup outside Playwright's cleared
output directory; only new M13 captures remain changed.

Initial failures were investigated rather than waived: shared helper execute
permission, SYSTEM access while planning deferred-trigger expressions, and
ON-CONFLICT visibility for a token-scoped successor. Applied migrations were
not rewritten. Migration012 initially rolled back before its grant-ownership
fix and was edited only while unapplied. Test fixture corrections provided their
own customer and the existing `quote-v1` PDF template. A rollback probe counts
only protected generation/finalization receipts, excluding the earlier claim's
legitimate receipt.

The final regression also updated explicit historical-prefix allowlists and the
integrated table/reference counts after recurrence became active. Earlier prefix
counts remain exact; the final catalog remains exact at 50. No invariant, grant
or constraint was relaxed to satisfy a test. Browser waits now require confirmed
command completion before navigation. Visual inspection corrected the compressed
320px heading and checked chronological ordering by effective date after snooze.

No normative text, dependency or old migration changed. No Freeze conflict or
scope deviation. Hosted transaction-pooler, production/retention/security release
evidence remain later milestones, including inherited M5-SEC-001. No production
operation, real PSP effect, push, merge, tag or deploy is claimed.
