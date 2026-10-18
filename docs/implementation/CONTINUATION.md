# Continuation — M8 and M9 complete

M8.1/M8.2/M8.3 and M9.1/M9.2/M9.3 PASS. User authorized M8 and M9 if feasible
on2026-10-18, asking to stop if urgent input was required. No such input was needed;
neither milestone requires a bank account or PSP. Stop here; M10+ requires a new
authorization. Nothing was pushed, merged or deployed.

Worktree C:/Users/garot/.codex/worktrees/4d6f/JabotiOS; current branch
codex/m9-manual-finance. M8 commit a57ebfe61469379db6b733bc3945314d2f1380b8;
M9 starts from it. M8 branch codex/m8-receivables remains available. Base M7 closure
6d6cbd9; original clean detached checkout5004b86. No user changes were overwritten.
Final M9 implementation SHA a897c38d0dc1754e4e2211d7fd2cf39b120c1b6b.
The following documentation closure records this SHA without runtime changes.

Plan docs/implementation/06_IMPLEMENTATION_PLAN.md v1.1-final, canonical LF hash
6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d. Eight normative
identities verified unchanged. Read AGENTS.md and the next authorized item before
editing. Existing code never overrides the frozen contracts.

M8 adds immutable T23 obligations, canonical accepted-quote origin across
Field/Textile aliases, explicit issuance, L-FIN root locks, exact balances and civil
overdue queries, paginated mobile UI and source links. No automatic debt. Evidence
docs/implementation/evidence/M8/validation.md includes316 applicable cases.

M9 adds T25/T26/T42, manual RecordManualPayment/AllocatePayment and explicit typed
composites, exact preaggregated views, serialized N:N allocations, third-party
reason/evidence, atomic audit/receipts and MANAGEMENT-only financial attachments.
Mobile forms retain inputs and operation IDs after failure; allocations renew the
key only after known success. Uploads normalize image orientation/dimensions to
PNG without ICC, retain bytes/keys for retry and support pending recovery after
reload. READY bytes are sealed; replacement creates a new object. PDF is unchanged.
Decisions FIN-003/004/005/006 are in the M9 evidence, without normative changes.

M9 evidence docs/implementation/evidence/M9/validation.md and mobile.png. Final
coverage unit54/DB48/RLS78/concurrency120/goldens16/real Storage11/browser17=344.
The complete browser run passed16 prior scenarios; focused final M9 passed1/1 after
fixing native form reset, camera ICC encoding and error-text synchronization.
No remaining failure/skip. Clean39-migration replay/37 tables, populated M8 upgrade,
actual SQL runtime roles/connections, format/lint/types/build/diff PASS. Independent
read-only finance review found no remaining blocker; mobile390x844 inspected.

Reproduce Node24.14.1/pnpm11.19.0/Next16.3.5/TS6.0.3/Vitest5/Playwright1.63/
SupabaseCLI2.117/PG18.6. DOCKER_CONTEXT=default; standalone test54331. DB/RLS/
concurrency/goldens share fixtures and run sequentially. Browser uses temporary
jabotios-m9-e2e-4d6f config on59321/59322, JABOTIOS_TEST_SUPABASE_WORKDIR,
JABOTIOS_E2E_PORT=3200, JABOTIOS_E2E_PRODUCTION=1 after build. Storage uses
JABOTIOS_STORAGE_TEST_API_PORT=58321. Stop only these disposable providers after
testing. Preserve preview3100/providers55321/56321 and unrelated advocacia containers.
Windows sandbox requires subprocess/Docker/shared Git metadata access.
Both dedicated Supabase test providers were stopped after successful verification.

M10 is next eligible but not started. It owns correction and obligation-adjustment
facts; never implement them by mutating payments/allocations/receivables. PSP,
attempts, reversals/restorations, inbox/reconciliation, recurrence and analytics
remain their later plan steps. Finance Gate remains M12 with52/52 financial
goldens. Inherited M5-SEC-001 and hosted pooler/deployment/retention evidence remain
later release gates. Do not interpret milestone PASS as production release PASS.
