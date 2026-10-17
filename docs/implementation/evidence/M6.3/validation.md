# M6.3 — Field completion and operational documents

Plan `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical hash
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Start: detached SHA `1b31189bcf76515ca7f54aac22ad2b6302409b98`; M6.1/M6.2 PASS.
Contracts02 E13–18/E36/E38–39,03 T13–18/T36/T38–39, FIELD/OBJECT/LINK,
STORAGE-01/PDF current-claim allowlist and Freeze versioned documents/async.
No normative changes, dependency upgrade, new table, finance or Textile scope.

Implemented complete/undo checklist, exact material record/one-time void and new
usage correction, explicit acknowledged delivery/completion, cancellation and a
fresh linked technical return. Completion independently requires a completed visit
or audited exception, all visits terminal, required checklist and enough READY
operational EVIDENCE. No-show is not delivery; PDF/reference is not evidence.
Completed jobs never reopen and returns create no financial obligation.

Worker SQL/DTOs never select cost; cost writes are management-only. Visit-only
assignments cannot mark job-level/sibling checklist or point materials/files at
another scope. Historical material content is immutable and there is no DELETE.
CancelJob rejects a running visit until an actual outcome is explicitly recorded,
then cancels every scheduled visit atomically. Migration012 also denies fabricated
visit completion from a CancelJob SQL context.

Five forward migrations010–014; final prefix29 migrations/27 app tables.
010 adds exact JOB_PDF claim/object scope and generated-document restrictions;
011 adds parent-job lock and full-tenant quota recheck;012 closes cancellation
guard;013/014 expose only authorized management PDF delivery status.014 supplies
the exact reader grant/policy required by the status helper; independent review
caught that missing integration before closing the step.

Decisions:

- `IMPLEMENTATION_DECISION-FIELD-005`: conservative cancellation described above;
  on-demand management PDF is sufficient under the contract and does not add a
  file-quota prerequisite to operational completion.
- `IMPLEMENTATION_DECISION-FIELD-006`: a short authorized read captures versioned
  operational source; render happens outside SQL. Under organization/job locks,
  the full selected source/child versions/attachment state are rehashed before
  exact-size PDF reservation, explicit job link and JOB_PDF enqueue commit with
  audit/receipt. Stable caller-input receipt hashing permits retry after children
  change. Durable delivery regenerates the captured presentation, uploads without
  upsert outside locks and atomically commits READY/audit/receipt/outbox DONE under
  current claim/token/generation, organization→job→object locks and quota recheck.
  Ordinary upload finalization cannot create a generated JOB_PDF. No SYSTEM
  reservation or broad job writer grant was added. Expired/terminal reservations
  expose discard-and-regenerate repair, preserving historical links and max50.
- `IMPLEMENTATION_DECISION-FIELD-007`: direct file bytes use only the actual user's
  transient JWT and independent Storage policies. BFF owns reservations,
  finalization, downloads and every business query/command. Browser canvas strips
  image metadata and normalizes to2048 px within12 MiB/40MP; server isolated
  validation rechecks exact stored bytes. PDF remains15 MiB and attachment-only.
- `PLAN_DEVIATION-M6-FILE-001`: real production-browser upload uncovered Turbopack
  rewriting the existing M5 inspector's require.resolve to numeric bundle IDs.
  Node runtime resolution now uses a dynamic named resolver; a real external
  sharp import preserves dependency closure. Explicit file tracing includes the
  native package. Final NFT checks resolve actual sharp/PDF entrypoints, native
  binary, font, detect-libc, @img/colour and semver. No package replacement or new
  dependency. Local installed Next16.3.5 environment/external-package/tracing docs
  were inspected as compatibility evidence.
- `PLAN_DEVIATION-M6-TEST-003`: global queue fixtures now finish foreign PDFs through
  the proper processor and drain bounded batches before returning a target claim.
  This prevents abandoned leases/backlogs from making inherited M4 tests depend
  on execution order. Runtime queue semantics and negative assertions unchanged.
- `PLAN_DEVIATION-M6-TEST-004`: another user preview now occupies56321/56322.
  The Storage harness accepts a validated local API-port override, derives its
  own project/workdir/database port and verifies the CLI URLs before fixture
  setup. This run uses `JABOTIOS_STORAGE_TEST_API_PORT=57321` and disposable
  `jabotios-storage-test-57321`; existing defaults are unchanged. The initial
  port-conflict startup failed before fixtures; no existing preview was stopped
  or reset. Only the chosen test project is cleaned up by the harness.

Validation status: PASS after the user resumed M6.3 completion. Final unit52,
DB40, RLS65, concurrency84, actual Supabase Storage8 and production-browser14:
263 applicable cases PASS, zero final failures/skips. Typecheck/lint/format/build,
whitespace and native dependency tracing PASS. The resumed run repeated the full
standalone gates and real Storage gate. DB40 includes empty replay and populated
upgrade/all-column preservation. `db:check`: PostgreSQL18.6,29 migrations,
27 app tables, zero public relations. Final browser artifact `.last-run.json`
is passed with no failed tests,
written2026-10-17T07:05:48Z after final compiled trace2026-10-17T07:02:22Z.
This includes worker photo upload/normalized byte download/checklist/material,
owner completion/PDF and a fresh DRAFT return, plus all prior browser regressions.
No mocks replace Auth, SQL roles or Storage policies. External byte-store doubles
are used only in transaction/concurrency tests; eight independent real-provider
cases additionally prove generated byte storage, sealing and assignment revocation.

Diagnostic failures were corrected: long-note composition split into controlled
lines; finalization quota rechecked after lock; pending upload ownership;
generated-PDF user-upload denial; terminal status grant/policy; native module
resolution/tracing. A concurrent build/typecheck attempted to read regenerated
Next types; final commands serialize generation/build/typecheck. No passing UI
result waived a database invariant. Inherited M5-SEC-001 remains a release gate.

Runtime: Node24.14.1, pnpm11.19.0, PostgreSQL18.6, Next16.3.5, Vitest5,
Playwright1.63.0, SupabaseCLI2.117.0. Standalone PostgreSQL54331 and independent
provider57321/57322 for final Storage validation; browser/Auth/provider55321/55322
for retained browser evidence. Shared previews on3100/56321 were preserved.
Actual app_user_runtime,
app_public_runtime and app_system_runtime; helper roles remain NOLOGIN/NOBYPASSRLS.
The administrator sets up synthetic fixtures/schema only. No remote push, hosted
database mutation or deployment. Final implementation SHA:
`49a951c4ea87f142de4a74cbd820af727391426d`. Subsequent closure is documentation only.

The later preview environment repair and real Auth/HTTP checks are documented in
`local-preview-auth.md`. `.env.local` is ignored and never part of this evidence.
