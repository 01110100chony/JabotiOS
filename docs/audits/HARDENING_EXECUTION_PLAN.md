# Security & Integrity Hardening — execution plan v1.0

User authorization: 2026-10-28, execute the supplied adversarial audit and safe
corrective implementation now. The scheduled copy is PAUSED to avoid duplicate
execution. This bounded corrective plan does not activate M15/M16/M17.

Base: `ae9e0a740ed616cbde8772007ddbc6fd0dced4ce`, the clean local
`codex/m14-pilot-analytics` checkout through EXP-07. Main is only M3 and is not
the audit base. Exclusive worktree: `jabotios-security-hardening/JabotiOS`,
branch `codex/jabotios-security-hardening`. No existing checkout is modified.

Authority: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
canonical LF SHA256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`;
Freeze and all seven post-Freeze document identities verified unchanged, including
all three identical plan copies. Schema baseline: 50 tables, 63 migrations;
financial/analytics baseline: 52 FG / 44 MC.

| Step   | Objective and contracts                                                                                                                             | Allowed surface                                                                                             | Exit evidence                                                                            |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| SEC-00 | Verify identities, source, isolation, scripts and resource ownership; C-EVIDENCE/C-SCOPE                                                            | Ledger and audit documents                                                                                  | Clean source, recorded SHA and exclusive test namespaces                                 |
| SEC-A  | Audit auth/session/headers, roles/RLS/Storage/public capabilities, files, dependency advisories; Freeze 8/12, 03 AUTH/OBJECT/LINK/CAP, Errata03-001 | Read all relevant adapters, SQL and tests; corrective auth/files/dependency patches only after reproduction | Confirmed scenarios, preconditions, minimal regression and compatibility evidence        |
| SEC-B  | Audit domain transitions, idempotency/atomicity, L-FIN, G/R/A/U/O, canonical identity and claim fencing; 02/03/04                                   | Existing operational/financial commands, forward SQL only if demonstrated necessary, focused tests          | Real runtime roles, concurrent connections, rollback and all applicable FG               |
| SEC-C  | Measure accumulated-data timing and inspect pool/async/queries; 05 grain/date contracts, M14-PERF-001                                               | Existing queries/helpers and reproducible synthetic benchmark                                               | Measured plans/timing with limits; no production-capacity claim                          |
| SEC-D  | Correct confirmed safe P0/P1 and directly related small P2                                                                                          | Smallest affected modules/tests; coordinator is sole writer                                                 | Regression fails original where feasible, passes correction and adjacent checks          |
| SEC-E  | Integrated validation and independent review; C-TEST/C-GATE                                                                                         | Test evidence, audit/backlog/ledger/continuation                                                            | Actual gate outcomes, residual risk, quality rubric, diff check and local atomic commits |

Dependencies: SEC-00 before any application edit; read-only SEC-A/B/C reviewers
may run in parallel under AGENTS §17; SEC-D follows confirmed findings; SEC-E
uses the integrated final source. Reviewers never edit shared files or mutate
test databases. Coordinator owns dependencies, migration chain and ledger.

Disposable resources reserved after inspecting existing Docker containers,
volumes and listening ports: Compose `jabotios-security-20261028`, PostgreSQL
loopback 54481; browser provider `jabotios-security-e2e-20261028` on 64721/64722,
application 3271; separate Storage runner API 64821/DB64822. Confirm absence and
ownership immediately before creation/reset. Never reset any inherited namespace.
Database suites share resources sequentially; no remote DB, real PSP or production
credentials. Preserve all existing previews, containers, volumes and historical
tracked screenshots. Keep raw local logs outside tracked deliverables and retain
sanitized command/count summaries in the audit.

Required gates are the package scripts: format:check, lint, typecheck, test:unit,
test:db, test:rls, test:concurrency, test:golden, test:storage, build, test:e2e,
plus empty migration/catalog and git diff --check. Report failures and blocked
gates exactly; mocks never prove PostgreSQL/RLS/Storage. Preserve all 52 FG and
44 MC oracles. No relaxed constraints/assertions/timeouts to obtain green runs.

Non-goals: product features/milestones, normative changes, speculative refactors,
new infrastructure, destructive pre-existing-resource operations, push, merge,
tag, deploy, credential rotation, remote migrations and real financial effects.

SEC-D compatibility decision: apply the minimum documented Next security fix
16.4.1 (with its ESLint plugin), Vitest5.0.3 and only named vulnerable transitive
packages within their existing declared ranges. Node24.14.1 also predates the
official2026-10-21 security release; update the repository's exact Node24 LTS pin
to24.22.1 and validate with a task-local official Windows archive, SHA256
`d2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5`.
Do not replace the system-wide Node installation. No architecture or provider
replacement is involved. Record original-runtime runs separately from final gates.

IMPLEMENTATION_DECISION-SEC-DEP-001: Vite is an automatically installed Vitest
peer. Targeted depth updates refreshed brace-expansion/source-map-js but retained
Vite8.3.0; pin only this development peer to the minimum patched8.3.3 through
the existing pnpm workspace overrides mechanism. This adds no direct dependency
or public server. The audit must distinguish these tooling advisory conditions
from the original reachable Next Server Actions issue.

Deliverables: SECURITY_INTEGRITY_AUDIT.md and REMEDIATION_BACKLOG.md in this
directory, including severity/evidence/root cause/fix/compatibility/status for
each finding, honest test matrix, pilot verdict and 0–10 rubric with limitations.

SEC-C/D confirmed additions: the original financial profile counted2/20/202 debt
reads for1/10/101 same-debt origins;101 origins took52.785s. Correct only the
repeated balance reads inside withdrawAllocations, preserving input audit order,
bigint arithmetic and actual final database comparisons. Test interleaved debts,
prior partial withdrawals and real context-loss rollback. This is transaction-local
working state, not an analytic/aggregate cache. No lock, grant or schema changes.

SEC-B confirmed adapter boundary: an actual-runtime regression showed that a fake
adapter returning a different already-applied reversal for the same payment/kind
could mark a new inbox event PROCESSED. Bind stable reversal/restoration IDs and
restoration origin before applying, using the existing PROVIDER_RESOURCE_MISMATCH
error. Authoritative mutable observation values remain permitted. No live adapter
or new PSP feature is introduced.

SEC-A/D extension after the user's request to address all impactful security
issues: prove actual SDK cookie emission for server/route/refresh, then set
HttpOnly and production Secure consistently while preserving current Lax/path,
names, lifetime and chunking. No browser Auth client exists; Storage receives
authorized upload JWTs separately. Also distinguish SDK retryable Auth outages
from invalid credentials without retries, success fallback or provider detail.

PLAN_DEVIATION-SEC-E-001: production cookies exposed a test-transport mismatch.
A standalone pinned Chromium/Playwright proof on an ephemeral127.0.0.1 server
confirmed Secure+HttpOnly cookie retained; Chromium fetch sends it; Node
APIRequestContext omits it over HTTP. Authenticated analytics/download probes
therefore tested anonymous401 instead of their existing authenticated400/403/404
or byte oracles. Use a small same-origin browser GET helper for those probes.
Keep anonymous/cron probes, every expected status/body, cookie flags and timeout
unchanged. Preserve the failing full run and repeat the complete browser suite.
This changes test transport only, not application authorization or TLS policy.

SEC-A user steering2026-10-29: preview127.0.0.1:3260 showed intermittent invalid
credentials/page errors until browser cookies were deleted. Synthetic SDK review
demonstrates shared local provider cookie names across ports and malformed JWT
envelopes throwing in getClaims before/login. These mechanisms do not establish
the exact cause of the user's historical failure. Add failing regressions, scope
nonstandard/local provider names by full origin while preserving normal remote
names, ignore ambiguous local legacy cookies, and structurally discard only
inequivocally malformed owned sessions before proxy refresh. Do not use decoded
claims as identity, swallow operational errors, remove other project sessions,
edit the existing3260 checkout or lower test gates. Revalidate auth/SDK recovery,
production build and browser flows; database/financial source remains unchanged.

SEC-CI-EXP authority: GitHub run40668900672 onae9e0a7 confirms
DISPOSABLE_PROVIDER_REQUIRED in the new EXP timeout test; check annotation confirms
maximum20-minute job cancellation during progress28. Run40291702727 on2cf71c0
passed in14m36s. Prepare an exclusive temporary provider config for the browser
job and split quality/database, Storage and browser into independent20-minute
jobs. Preserve the required foundation check as an always-running strict3/3
aggregator. Keep all guards, assertions, test limits and controlled_failure.
No push, remote rerun or claim of a new hosted CI PASS is authorized by this fix.

IMPLEMENTATION_DECISION-SEC-COOKIE-001: local/IP/nonstandard-port provider cookie
names use128 bits of SHA256 over canonical provider origin; standard hosted names
remain compatible. This is session-storage namespacing, not tenant authority or a
security boundary between ports. Ambiguous local legacy names are ignored; no
session is imported and other-project cookies are preserved. Shape checks remove
only clearly malformed owned families; a claims-verifier exception preserves
cookies and emits a stable diagnostic. BFF getUser/membership/RLS remain required.

IMPLEMENTATION_DECISION-SEC-CI-001: split independent validation resources while
preserving each20-minute job limit and the existing foundation check name.
foundation always executes and requires explicit success from all three gates.
Preparation creates only a unique config under runner temp; runner/global setup
retain their exact project/container/loopback checks before any reset.
