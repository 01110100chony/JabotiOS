# M6.1 — Field foundation validation

Plan `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical SHA-256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Start: detached HEAD `ef84b3aa3070275bcfa1e3c299fea471f383b961` after clean local
fast-forward from `5004b86`. The human authorized M6 implementation and review.
All normative canonical hashes and all three identical plan copies reverified.

Scope: E/T13–18, E/T38–39; FIELD/ASSIGN/OBJECT/LINK, strengthened same-job visit
FKs, FIRST partial unique, tenant-safe conversion prefix and destination unique.
CreateJob/PrepareJob/AssignJob/RevokeJobAssignment/AssignVisit/RevokeVisitAssignment/
InstantiateChecklist/ScheduleVisit and fifteen named Field read entrypoints.
Explicit reservations, replacements, finalization, attachment lookup and downloads
reuse the bounded Storage adapter. No UI or lifecycle/conversion beyond M6.1 yet.

Six forward migrations `202610170001`–`006`; 21-migration/27-table prefix.
Materials and checklist definitions/history have immutability/version guards;
no ordinary domain DELETE, append-only attachment facts. Workers receive named
column projections and exact job-versus-visit selectors. Broad CRM remains denied.

Decisions:

- `IMPLEMENTATION_DECISION-FIELD-001`: display numbers reuse NUM-001's strategy
  with `OS` prefix. UUID is authority, no fiscal or sequential promise.
- `IMPLEMENTATION_DECISION-FIELD-002`: existing runtime UPDATE privileges permit
  scoped row locking with lock-only policies whose WITH CHECK is false. Existing
  guards still reject real job changes by worker child commands. Object work locks
  organization → job → object; exact visit SELECT is safe under that same root lock.
- `IMPLEMENTATION_DECISION-FIELD-003`: a narrow helper returns only the current
  tenant's audit/file policy UUID. Workers cannot list or administer policies.
- Generated `next-env.d.ts` reflects the production build's route types; generated
  by Next.js, not hand-edited. Next 16.3.5 local forms/use-server/route-handler docs
  were inspected for the following authenticated UI steps.

Independent read-only review found and corrected worker retention lookup, visit
upload locking, prelink SYSTEM PDF locking, REFERENCE JWT upload authorization,
conversion destination uniqueness and assignment-reader scope. Real Storage's
M5 quote PDF regression and both Field tests passed (7/7 actual provider cases).

Final validation: PASS. Unit 46/46, DB 40/40, RLS 64/64, concurrency 68/68,
actual Supabase Storage 7/7: 225 applicable cases, zero final failures/skips.
Clean Compose reset/replay PASS; `db:check` PostgreSQL 18.6, 21 migrations,
27 application tables, zero public relations. Populated upgrade/all-column history
preservation and final index/schema assertions 4/4 PASS after migration006.
Final exact same-tenant wrong-job FK and worker RLS rerun 6/6 PASS. Formatting,
lint, strict typecheck, production build and whitespace gates PASS.

Node24.14.1, pnpm11.19.0, PostgreSQL18.6, Next16.3.5, Vitest5.0.0,
SupabaseCLI2.117.0. DB assertions/commands used actual app_user_runtime,
app_public_runtime and app_system_runtime where applicable, helper roles remain
NOLOGIN/NOBYPASSRLS; administrator used only schema/fixture setup and inspection.
Storage ran in disposable56321/56322 provider project, leaving unrelated services
untouched. E2E is deferred to the actual Field UI owners M6.2/M6.3; no UI changed
in this step. Final implementation SHA recorded in the next step's ledger.

Initial targeted runtime cases: concurrency 6, RLS 6; empty replay and populated
M5→M6 history preservation test passed, including manual acceptance and READY PDF.
The upgrade test creates two uniquely named disposable databases within the
isolated PostgreSQL test instance; it preserves all old columns of every row in
all 19 prior tables and asserts no disabled triggers.

Initial full regression used accumulated queues from earlier test runs. Bounded
claim fixtures exhausted their search window, leaving pending PDF rows and a
cascading M4 setup failure. These are failed diagnostics, not passing evidence.
The final regression starts with the repository's exact isolated Compose reset.
Historical table/policy-prefix assertions were updated for the new active prefix;
separate M6 tests assert 27 tables and deny future Textile/finance/recurrence.

No normative amendment, new dependency, production/remote mutation, finance or
analytics PASS is claimed. Inherited M5-SEC-001 remains a release blocker outside
this Field implementation. Hosted pooler/production evidence belongs to M16.
