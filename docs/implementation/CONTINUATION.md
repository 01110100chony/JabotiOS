# Continuation — M10 and M11 complete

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

Final M11 implementation SHA is recorded immediately after the atomic commit.
