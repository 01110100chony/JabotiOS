# Continuation — M4 → M5

## User authority

On2026-10-16 the user authorized autonomous implementation in independent branches/worktrees, then explicitly instructed: continue implementation to the end; finish M4, compact context, then proceed directly with M5. Do not stop for a fresh scope confirmation. Release/push/merge/deployment, production secrets/data and LIVE PSP remain separately controlled by AGENTS.md and the plan.

## Repository and authority

Workspace: `C:/Users/garot/.codex/worktrees/cd3d/JabotiOS`. Remote: `01110100chony/JabotiOS`. Remote main was verified as `5004b86dec2ed98e5f4e320189c95d6d5ae65e43`, containing M3 PASS. No PRs existed in the initial check. GitHub connector disappeared during tool discovery; GitHub CLI read-only checks worked with sandbox escalation. No remote write was made.

Read repository `AGENTS.md`. Canonical plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical-LF SHA256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`. All normative hashes and three identical plan copies were verified at preflight. Source hierarchy/errata are in AGENTS and IMPLEMENTATION_STATUS. Normative documents were not modified.

M4 branch: `codex/m4-transactional-outbox`. M4.1 commit: `d4128fa300c6b357c98513b7ab07840d95b14053`. M4.2 integrated code SHA: `8ff32742f85892fe53e633d2bd9ad749b544d30d`. M4 is PASS: unit37, DB25, RLS36, concurrency31, E2E11, build/static gates and empty/upgrade migration preservation all PASS. The next closure is documentation-only.

## M4 implementation

Two forward migrations (`202610160001_m4_1_transactional_outbox.sql`, `202610160002_m4_2_invitation_delivery.sql`) add T45 and narrow helpers, bringing the prefix to12 application tables. Durable claims return metadata only; actual app_system_runtime fetch/finalize requires current tenant/id/token/generation/lease. Queue helper role is NOLOGIN/NOBYPASSRLS and has no Finance access. Claim takes root KEY SHARE SKIP LOCKED before queue row locks to prevent producer lock inversion. Audit/receipt precede final status mutation; concurrent finalization rechecks the receipt after row-lock wait. Attempts cumulative, generation monotonic,8 retries, closed backoff/jitter,90s lease, OWNER-only audited replay.

CreateInvitation atomically queues an AES-256-GCM envelope; token and recipient encrypted, T03 hash-only. Runner validates claim and authoritative invitation before native implicit-TLS SMTP; revoked/expired suppress, suspended tenant retries. CRON_SECRET auth, no-store, separate SYSTEM_DATABASE_URL pool, route awaits allSettled. Send cutoff30s/DB processing40s/checkout+cleanup≤5s within45s target; each external call≤10s, each PostgreSQL transaction≤5s/remaining deadline. Fatal connections destroyed. Logs/status DTOs omit secrets. No real external email or production deployment was activated. Ciphertext is immutable; expiry bounds decryption/delivery, operational key destruction/backup retention is M16, not claimed as implemented erasure.

Evidence and operational setup: `docs/implementation/evidence/M4.1`, `M4.2`, `M4`. Read-only specialist review found no remaining blocking defect after fixes. No architecture conflict was found.

## Local validation mechanics

Pinned Node24.14.1/pnpm11.19.0/Next16.3.5/PostgreSQL18.6. Dependencies installed from unchanged lockfile. Commands use PowerShell. Use `$env:DOCKER_CONTEXT='default'` per command because desktop-linux API initially returned500. Runtime SQL roles use synthetic isolated-test credentials already in test harness. Docker/child-process test tools and Git writes to the shared .git require sandbox escalation; ordinary code edits are within workspace. No auto-review rejection occurred.

Full E2E requires isolated Supabase because unrelated project `advocacia` uses54321/54322. Do not stop it. Temporary config lives under `$env:TEMP/jabotios-m4-e2e-cd3d/supabase/config.toml`, project_id `jabotios-m4-e2e-cd3d`, api55321/db55322/shadow55320. Before `pnpm test:e2e`, set `$env:JABOTIOS_TEST_SUPABASE_WORKDIR=Join-Path $env:TEMP 'jabotios-m4-e2e-cd3d'`. Wrapper/global setup both honor it; wrapper stops only this instance. Global setup resets/replays the isolated PostgreSQL test DB, so never run it concurrently with DB/RLS/concurrency suites. Build and dev must also not run concurrently against .next. Initial isolated E2E completed11/11 PASS.

Final integrated verified counts are unit37, DB25, RLS36, concurrency31, E2E11, all0fail/0skip. The final ledger/evidence confirm all140 tests with zero fail/skip. Financial/analytics goldens are NOT_APPLICABLE at M4; the historical wrapper still labels this M0, which is not a financial PASS.

## Next authorized work: M5

M4 is closed. Create a separate `codex/m5-commercial-quotes` branch from the local M4 closure. Record its starting SHA and M5.1 IN_PROGRESS before editing. No separate worktree is required because this worktree is isolated and user-authorized.

M5 plan lines252–268:

1. M5.1: T09/T10/T11/T12/T48; T07.converted_series_id and conversion time; T43.capability_id/public actor shape. CreateQuoteSeries, CreateQuoteRevision, EditDraftQuote, AddQuoteItem, EditQuoteItem, RemoveDraftQuoteItem, IssueQuoteCapability, RevokeCapability; ConvertRequest target SERIES. Record NUM-001 locally. Runtime O/M only at this prefix; W/P/S deny. No public resolver/context/helper until M5.4. Acceptance table exists with no Accept/Convert command or INSERT until M5.3. No jobs/orders/recurrence columns/FKs yet.
2. M5.2: stored objects/quote links, real private Storage policies, bounded inspection/quota/sealing and deterministic PDF from immutable snapshot. Requires real isolated Supabase Storage tests.
3. M5.3: Send/Reject/Cancel/Accept MANUAL, immutable snapshot/PDF and outbox outside long transactions; UI/E2E only after commands.
4. M5.4: public capability resolve/consume/Accept using exact ERRATA-03-001 narrow series lock; public runtime receives no broad SALES grant.

M5.1 contract map from specialist (read-only, no M5 code written):

- 03 T09 lines229–248: customer required; unique(org,public_number), partial unique(org,service_request_id); lineage immutable. Series has≥1 revision at commit, proven by deferrable constraint trigger. Draft may have zero items. Do not add one-DRAFT uniqueness.
- T10 lines250–283: positive sequential revision_no, unique(org,series,revision_no), unique(org,series,id), same-series supersedes composite FK (reinforcement1340), partial one-SENT unique. DRAFT has no sent/snapshot/hash; non-DRAFT has sealed snapshot/hash/sent and valid_until>sent_at (1363). EXPIRED is derived.
- T11 lines285–311: positive finite quantity at configured scale, BRL/range≤9e15, HALF_UP subtotal minus discount, quote sum exact; edits/deletes only DRAFT parent. Existing MONEY-001 validateQuantity permits zero, so quote commands must reject it. Reuse calculateLineSubtotal/calculateLineNet/quantity parser rather than floats.
- T12 lines313–345: one acceptance per series/quote; same-series quote FK (1341), acceptance fields immutable. Converted destination fields wait for actual M6/M7 tables.
- T48 lines1264–1287: global unique32-byte token hash, actions VIEW_QUOTE/ACCEPT_QUOTE, finite expiry, revoked/consumed write-once. Token256bit from backend, never persisted/plain logs. Metadata DTO excludes hash. Revoke ACCEPT capability coordinates same series already in M5.1 (Errata line74), preparing later race semantics.
- T43 actor union and capability FK shape:03 lines1362/1372. Existing M1 audit/receipt helper functions need actual narrow extension for public actor only when consumed, not a broad authority fallback.
- Add exact M5.1 organization-lock command allowlist. Reuse withTransactionContext, hashCommandRequest, audit/receipt helpers; explicit org→series→quote locks and stale expected versions.
- Current intake trigger only allows OPEN/QUALIFIED/CLOSED; CloseRequest currently rejects only CLOSED. Add CONVERTED shape and reject CloseRequest/edit after conversion, preserve destination across retry. Update typed row/DTO query fields intentionally; openIntake already filters OPEN/QUALIFIED.
- Required evidence: empty/upgrade migrations, min1 revision deferred failure, A/B FKs and same-series links, numbering/revision/position uniqueness, one-SENT, sealed edits denied, exact money/scale failures, concurrent conversion returns one destination, stale/hash mismatch, atomic rollback, W/P/S denial, context/pool/savepoint/token negatives.

No M5 implementation has been started in this summary. The coordinator owns ledger/completion. AGENTS permits up to3 bounded agents; one read-only specialist was used for adversarial evidence and is now idle. Do not parallelize writers on migrations/shared types/lock helpers.

## Active update after compact handoff

M4 closed in `d362860e0b602c57b8b9b272133c86a8df94d7ce` (documentation only after validated code8ff3274). Branch `codex/m5-commercial-quotes` now exists at that SHA, and M5.1 is IN_PROGRESS in the ledger. This compact handoff remains the source for prior execution facts; do not redo M4.

### Live M5.1 draft state

New uncommitted `202610160003_m5_1_quote_foundation.sql` is written and applied to isolated PostgreSQL (10 migrations /17 app tables), but must be reset/replayed after draft review edits. Adds T09–T12/T48,T07 conversion,T43 public actor/provenance; public context remains disabled. `quote-commands.ts` and `quote-queries.ts` written, intake integration in progress. No M5.1 test/gate PASS yet. Two read-only scouts completed: schema reviewer found T43 PUBLIC_LINK provenance missing and fixed; storage report is saved in `evidence/M5.1/storage-scout.md`. Root remains sole writer.
