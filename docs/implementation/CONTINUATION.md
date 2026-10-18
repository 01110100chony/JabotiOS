# Continuation — M8 complete; M9 authorized

M8.1/M8.2/M8.3 PASS. User authorized M8 and M9 if feasible on 2026-10-18, with
instructions to stop implementation if urgent input is required. None is missing.
M9 is next eligible and has not been implemented in this commit.

Worktree C:/Users/garot/.codex/worktrees/4d6f/JabotiOS; branch codex/m8-receivables.
Base M7 closure6d6cbd9; original clean detached checkout5004b86. The branch starts
from completed local M7; no merge, push, deployment or user change overwritten.
Plan docs/implementation/06_IMPLEMENTATION_PLAN.md v1.1-final, canonical LF hash
6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d. Eight normative
identities verified unchanged. Read AGENTS.md before continuing.

M8 adds immutable T23 obligations, scoped FIN RLS and prefix-safe financial helper/
view, explicit IssueReceivable, canonical accepted-quote origin across Field/Textile,
exact monetary queries, civil overdue, paginated mobile UI and source links. Retry
identity survives action failures, customer search and pagination. No automatic debt.
No due-date edits, PSP, billing engine, M10+ or analytics.

Evidence docs/implementation/evidence/M8/validation.md and mobile.png. Coverage:
unit54/DB45/RLS75/concurrency115/FG051 variants2/real Storage9/browser16=316 cases;
no remaining failures/skips. Full concurrency had one historical absent-table
assertion; changed it to zero automatic obligations for that fixture and reran the
entire affected Field suite7/7 PASS. Full browser16/16 PASS, then final M8 browser1/1
PASS after adding retry identity through search. Format/lint/types/build/diff PASS.
Clean37 migration replay/34 tables plus populated M7 Field/Textile upgrade PASS.
Independent read-only finance reviewer found no remaining blocker after fixes.

Reproduce Node24.14.1/pnpm11.19.0/Next16.3.5/TS6.0.3/Vitest5/Playwright1.63/
SupabaseCLI2.117/PG18.6. DOCKER_CONTEXT=default; standalone test54331. DB/RLS/
concurrency/goldens share fixtures and run sequentially. Browser uses temporary
jabotios-m8-e2e-4d6f config on59321/59322, JABOTIOS_TEST_SUPABASE_WORKDIR,
JABOTIOS_E2E_PORT=3200, JABOTIOS_E2E_PRODUCTION=1 after build. Storage uses
JABOTIOS_STORAGE_TEST_API_PORT=58321. Both disposable providers stopped after tests.
Preserve preview3100/providers55321/56321 and unrelated advocacia containers.
Windows sandbox needs approved subprocess/Docker/shared Git metadata access.
No accounts, real banking credentials or PSP are needed for M8/M9.

M9 owns T25/T26/T42, manual RecordManualPayment/AllocatePayment and composite,
L-FIN locks, payment/receivable views, MANAGEMENT receipt attachments and BFF/UI.
It requires14 financial goldens001–007,030,031,041,042,046,047,050, real concurrent
connections, Storage and browser unallocated→partial→paid. Extend existing helpers
only by forward migrations; do not add M10/M11/M12 facts or fake financial balances.
Finance Gate remains M12 with52/52; inherited M5-SEC-001 and hosted pooler/deployment
remain later release concerns. Record M9 scope/start SHA in status before editing.
