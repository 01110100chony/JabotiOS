# M4 — integrated validation

Plan v1.1-final: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, canonical SHA256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Starting SHA: `5004b86dec2ed98e5f4e320189c95d6d5ae65e43`. Branch: `codex/m4-transactional-outbox`.
M4.1 code commit: `d4128fa300c6b357c98513b7ab07840d95b14053`. Final integrated code SHA: `8ff32742f85892fe53e633d2bd9ad749b544d30d`; closure is documentation-only.

## Results at the integrated M4 surface

| Gate                                      | Result                                                   |
| ----------------------------------------- | -------------------------------------------------------- |
| Fresh isolated PostgreSQL migration chain | PASS,9 forward migrations                                |
| Database catalog                          | PASS,12 app tables,0 public relations,PostgreSQL18.6     |
| Unit                                      | PASS,37 tests /9 files                                   |
| Database                                  | PASS,25 tests /6 files                                   |
| Runtime RLS                               | PASS,36 tests /5 files                                   |
| Real concurrent runtime connections       | PASS,31 tests /6 files                                   |
| Browser with isolated Supabase Auth       | PASS,11 tests /4 files                                   |
| Formatter /lint /strict typecheck         | PASS                                                     |
| Production build                          | PASS,including internal outbox route                     |
| Financial/analytics goldens               | NOT_APPLICABLE; no financial/metric implementation in M4 |
| Whitespace                                | `git diff --check`,PASS                                  |

All actual mandatory suites above finished with0fail/0skip and no unhandled asynchronous error. Total140 tests. Existing M0–M3 behavior was retained, including customer→contact/location→catalog→request→qualified flow, tenant switching, role checks and logout cleanup.

## Database migration evidence

Fresh replay exercised all9 migrations. The additional upgrade drill replays the seven committed M3 migrations, inserts a customer and a QUALIFIED request with its mandatory qualified_at, then applies only the two M4 migrations through the regular harness. `upgrade-fixture.mjs` is the reproducible synthetic setup. Result: `M4_UPGRADE_PRESERVATION=PASS customer=1 qualified_request=1`; final schema check confirmed9 migrations,12 application tables and0 public relations. An earlier malformed fixture omitted qualified_at and was correctly rejected; the fixture was corrected without changing any production constraint or applied migration.

## Negative cases and corrections

Tests assert missing/invalid context, A/B and foreign roots, suspended membership, WORKER/PUBLIC denial, pool reuse and rollback/savepoint, current SYSTEM tenant/claim binding, no domain writes, immutable payload and identity, stale lease/generation, disjoint SKIP LOCKED claims, busy tenants, bounded retries/terminal state, owner-only replay/hash mismatch, uncertainty and concurrent identical finalization.

Invitation tests assert encrypted persistence, atomic four-table rollback, no SMTP inside a database transaction, stable identity across retry, revoked/expired suppression, suspension/reactivation retry, poisoned payload independent of valid delivery, safe error/log/DTOs, real socket protocol/rejection/abort, unauthorized401, awaited batches and sanitized503. A real transaction timeout test exposed a PostgreSQL fatal disconnect event; client error handling and destruction were corrected and the full31-test concurrency suite passed cleanly afterward.

The initial E2E start found an unrelated Supabase instance on54321/54322. The isolated workdir option in the wrapper AND global setup resolved this without stopping unrelated containers. Final E2E used project `jabotios-m4-e2e-cd3d`,api55321/db55322/shadow55320 and completed11/11. Only that project's containers were stopped by its wrapper.

## Material limits

No real external email account, hosted cron, production pooler, PSP, deploy, push or merge was exercised. SMTP is protocol-tested locally with certificate validation retained in the production adapter. Ciphertext remains immutable; expiry is not physical erasure. Key retention/backup destruction and commercial controls remain M16. M2 invitation screens are a recorded deferred finding, not implied by email delivery. See M4.2 operations for exact configuration and limits.

Read-only specialist review completed with no remaining blocking findings. Normative documents and stack/lockfile were unchanged. Only the authorized M4 surface, its necessary integration and evidence changed.
