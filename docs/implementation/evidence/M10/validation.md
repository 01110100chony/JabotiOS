# M10 — corrections and receivable adjustments

Status: PASS — M10.1/M10.2/M10.3 complete.

Authorization: user requested M10 and M11 if feasible on2026-10-18. Starting branch codex/m10-corrections/SHA7c680e0fcc2deae2f4023d552913efe41672ad14; original clean detached checkout5004b86. Approved docs/implementation/06_IMPLEMENTATION_PLAN.md v1.1-final, canonical LF SHA2566ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d. All eight normative hashes reverified unchanged.

M10.1 realizes02E28/E30/E31,03T28/T30/T31 and T26.correction_id, reinforced same-tenant/payment/currency FKs, FIN RLS and L-FIN. Two forward migrations004/005 add correction-only allocation withdrawals and immutable adjustment/correction facts.005 corrects registration defaults to transaction_timestamp without editing the already applied004 migration. No reversal/restoration tables or cause branch are present at this prefix.40 app tables/41 migrations; no additional domain tables.

M10.2 realizes FIN-06 and FG023/024/025/040/043. Typed named commands support debit, credit, full-current-balance cancellation, writeoff and limited original-adjustment reversal. An explicit release may be composed atomically with the adjustment (FG026). Debit reversal cannot hide a negative raw obligation behind the presentation clamp. Amounts remain decimal strings/bigint.

M10.3 realizes FIN-08 and FG026/027/028/052. REALLOCATE has equal correction, withdrawal and replacement amounts. RELEASE creates no money reversal. VOID is integral original gross, releases every remaining allocation, requires R0/proof, and rejects invalid canonical targets and alias chains in either direction. Original payment/allocations survive. Replacement allocation on the canonical payment uses the shared operation/audit rather than an invalid cross-payment correction FK. No refund outbox is produced.

Queries: CorrectionHistory, CanonicalPaymentResolution, CommercialAdjustmentHistory, WriteOffBalance and AllocationRemainingAmount; bounded pagination. Current balance views preaggregate each fact grain separately and retain raw residual for command checks. Financial correction cutoffs use T/K under actual REPEATABLE READ READ ONLY; no analytics metric catalog is introduced.

Mobile BFF authenticates each action, derives tenant from actual membership, rejects WORKER, and dispatches closed typed variants. Forms retain values/operation IDs on failure, clear payload only after known success, offer paid-origin VOID repair with independent replacement amount, and support explicit release-plus-cancel. Private receipts remain independently authorized.

Decisions:

- IMPLEMENTATION_DECISION-FIN-007: origin facts lock in sorted classes ALLOCATION then ADJUSTMENT after PAYMENT/RECEIVABLE; complete legitimate sets are batched100 per helper call. RELEASE/REALLOCATE lock selected origins; VOID locks positive remaining origins. No lifetime allocation limit.
- IMPLEMENTATION_DECISION-FIN-008: optional literal REPEATABLE_READ_READ_ONLY mode in the existing transaction wrapper supplies financial cutoff isolation before context queries and reuses its connection failure cleanup. Other transaction callers keep existing behavior.

Evidence so far:

- Targeted goldens8/8; FG040 is in the true two-connection concurrency suite.
- Targeted concurrency4/4 with a barrier proving both runtime transactions wait on the financial root; same-operation replay, overrelease rollback, adjustment reversal race and101 live-origin VOID.
- Targeted RLS2/2; schema/populated upgrade3/3 (additional read-only isolation assertion added afterward).
- Full unit54/54; full DB51/51 and RLS80/80; lint/typecheck/format/production build/diff-check PASS at current source.
- Test roles app_user_runtime/app_public_runtime/app_system_runtime; separate app_row_locker, no owner or BYPASSRLS runtime. PostgreSQL18.6 on loopback54331. Node24.14.1/pnpm11.19.0/Next16.3.5/TS6.0.3/Vitest5/Playwright1.63/SupabaseCLI2.117.
- Initial unit media subprocess timeouts passed54/54 on isolated rerun. The101-origin fixture now seeds legitimate initial facts in one fixture insert rather than executing101 unrelated setup commands. Historical prefix assertions were extended to exclude authorized M10 tables/policies, without weakening constraints or RLS.
- Independent read-only finance/RLS/UI review found and corrected batch scope, registration defaults, paid-source destination/replacement amount, atomic release UI, successful form reset, pagination and historical connection cleanup. Final independent recheck PASS.

Reproduce with DOCKER_CONTEXT=default. DB/RLS/concurrency/goldens run sequentially. Mobile provider is the isolated TEMP/jabotios-m10-e2e-82d4 project60321/60322, application3200, JABOTIOS_TEST_SUPABASE_WORKDIR and JABOTIOS_E2E_PRODUCTION1. Preserve previews3100/providers55321/56321 and unrelated containers. No dependency added or normative document changed.

Residual limits: full52-golden Finance Gate belongs to M12, analytics44 to M14. Inherited M5-SEC-001 and hosted-pooler/release evidence remain later gates. No production/remote push/merge/deploy or external PSP operation is claimed. M11 is now eligible under the same user authorization.

Final closure: full unit54/54, DB51/51 plus final scoped schema3/3 (including the newly added isolation test,52 distinct DB cases) and populated financial upgrade1/1, RLS80/80, concurrency124/124, goldens24/24 and complete production-browser19/19 PASS. No final failure or skip. Both M10 mobile flows pass: partial reallocation/error retry/atomic paid cancellation; full duplicate VOID with independently sized canonical replacement.390x844 screenshot visually inspected. Format/lint/typecheck/build/diff PASS. Historic M8/M9 screenshots regenerated by regression are restored to preserve their original evidence.

All9 applicable M10 goldens are addressed: FG023/024/025/026/027/028/043/052 in the golden suite; FG040 in the barrier-controlled real concurrency suite. The52-golden gate is not claimed. All tests use the same integrated code; no source changes follow the final build except test-fixture/assertion improvements and documentation. Disposable mobile provider stopped automatically. Final implementation SHA is recorded immediately after the atomic commit in the status ledger/continuation.

M10 final implementation SHA: aff5d694b45d42374103964ee3b4a053c64163b1.
