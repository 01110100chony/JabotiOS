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
