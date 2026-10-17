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

### Active M5.2 handoff

M5.1 committed `de1eac10901ea402ecb11bfce22b102ff6b411c3`, PASS. Verified step cases: unit37, DB30 (baseline25+new5), RLS43 (36+7), concurrency40 (31+9); static/build and empty10-migration replay plus populated M4-prefix9→10 upgrade PASS. No M5 E2E claimed yet. M5.2 is IN_PROGRESS with ledger scope recorded; no M5.2 implementation yet.

PDF skill was read completely from `C:/Users/garot/.codex/plugins/cache/openai-primary-runtime/pdf/26.1013.11914/skills/pdf/SKILL.md`, but not yet applied to an artifact. For visual PDF QA, announce skill use and run its `container_tools/mark_artifact_operation_started.mjs --operation-kind create --expected-output-count 1 --output-format pdf` successfully immediately before the first generated sample artifact. Marker exists next to the skill. Use product TypeScript for the real generator (user frozen stack); bundled Poppler at `C:/Users/garot/.cache/codex-runtimes/codex-primary-runtime/dependencies/native/poppler/Library/bin` can render sample pages. Bundled Python/runtime packages exist via load_workspace_dependencies. The package bundle already contains pdf-lib but production must still pin portable dependencies in the repository.

Dependency metadata HTTPS through local Node/pnpm is currently failing (HTTP/HTTPS/ALL proxy points127.0.0.1; direct cleared-proxy fetch also failed). No new dependency was installed and lockfile unchanged. Official web primary sources confirm pdf-lib1.17.1 (low release cadence, inspect maintenance); maintained @cantoo fork was scouted but not chosen. Need diagnose trusted CA/network or use available pnpm cache safely; never disable TLS validation or commit absolute runtime package paths. Storage scout details/official sources are in evidence/M5.1/storage-scout.md.

### M5.2 closed / immediate next work

M5.2 is PASS:12 migrations/19 tables; unit44,DB33,RLS48,concurrency45,real Storage4,E2E11 (185 cases), static/build/empty+populated upgrade gates PASS. New source under src/server/files; migrations202610160004/005; evidenceM5.2. See ledger/evidence for limits and inherited Next/source-map advisories requiring release remediation. User latest instruction: finish M5 completely. Next M5.3 Send/Reject/Cancel/manual Accept, then M5.4 public capability/acceptance under narrow errata. No M6 scope before finishing/reporting requested M5.

M5.3 read-only packet: user Send locks org→series→quote, checks DRAFT/version/items/exact sum/BRL/no acceptance, seals snapshot/hash, supersedes prior SENT, reserves PDF+link/quota and enqueues in same commit. PDF generated/uploaded after transaction; delayed SYSTEM must derive exact object/quote from current durable claim, never persist user JWT. For atomic local metadata+outbox DONE, extract finalizeOutboxOnClient, write metadata/audit/receipt under explicit PDF context and org→object locks, switch complete context on SAME client to OUTBOX_DELIVER, finalize queue LAST; stale claim rolls all DB effects back. Immutable quote source needs no rewrite. M5.2 generator can preflight outside locks; Send revalidates exact version under root. Provider policies already forbid arbitrary JWT QUOTE_PDF uploads. Manual acceptance requires preserved issued READY PDF/snapshot and one series acceptance; Accept/revoke/public share series coordination. ERRATA helper must also acquire org KEY SHARE before series lock to avoid inversion against USER root FOR UPDATE.

Read-only specialist agents have finished; one later review turn hit account usage limit. Root can continue sequentially; do not depend on further delegation. No implementation authority is gained from scouts. Root owns all writes.

### Current M5.3 closure validation

M5.3 implementation is root-owned in the working tree on codex/m5-commercial-quotes at HEAD5742cb8. Lifecycle migration006 and PDF delivery007, quote commands/query/UI, exact current-claim PDF processor and bounded native Storage adapter are implemented. Static review found no blocking issue. Clean14 migrations/19 tables and populated12→14 upgrade preserve customer/request/draft/object/link. Unit46, DB33, RLS51, concurrency53, real Storage5 PASS; static/build/font tracing PASS. E2E12 is running before closure; do not infer PASS until it finishes. Record final evidence/ledger and atomic commit, then start M5.4.

Storage diagnostic: denied352KiB upload followed by same-key read caused local gateway timeouts; adapter retains bounded failure/retry, no permissive fallback. Injection negative now uses32 arbitrary bytes (same intended-use RLS denial), followed by full PDF write/hash and manual acceptance; all5 fresh-provider tests PASS. No debug logging in source. Disposable debug Storage project was stopped; normal Storage wrapper also stops its own instance.

M5.4 checklist from read-only audit: public pool separate; contextPUBLIC capability_id; hash bootstrap narrow IDs only; extend T49 mode/provenance and evidence helpers toPUBLIC_LINK/capability principal (T43 actor shape already exists); exact no-arg errata series helper app_row_locker owner, safe path and scoped grants, org KEY SHARE before series. No public series SELECT/UPDATE grant or manual series.version increment. Replay consumed token only identical existing receipt; recheck after concurrent helper wait/failure, fresh operation fails. Public ACCEPT SELECT only own receipt, never another token's acceptor data; no public retention grants, use narrow audit policy helper. Consume inside acceptance commit. Route/q token no Auth requirement, no-store/no-referrer; public PDF only own READY explicit QUOTE_PDF. Management issue uses server CSPRNG captured in encrypted inline Server Action closure (pinned Next data-security docs verified), reauth each request, never RPC accepting caller raw token. Core/bootstrap/hash/grants/policy/race/rollback/runtime tests and anonymous E2E required.

M5.3 final closure: E2E12 passed after adding the missing real private bucket to its historical standalone-domain/provider fixture. All200 applicable tests and static/build/upgrade gates PASS. Final SHA is recorded in M5.4 start. Proceed directly to public M5.4 per latest user request.
