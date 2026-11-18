# M4.1 — transactional outbox validation

Plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Starting SHA: `5004b86dec2ed98e5f4e320189c95d6d5ae65e43`. Branch `codex/m4-transactional-outbox`.

## Scope and contracts

Freeze §12; 02 E45; 03 T45/common mutable columns, ASYNC, SYSTEM OUTBOX_DELIVER and closed async defaults. Prerequisites M1.3/M2 PASS. Scope: T45 plus narrow helper-role/context additions; transactional enqueue, metadata-only discovery, current-claim reads/finalization, OWNER replay and management status DTOs. No provider/finance/public/M5 behavior.

## Implementation decisions

- `IMPLEMENTATION_DECISION-ASYNC-001`: queue helper owned by NOLOGIN/NOBYPASSRLS `app_queue_claim`; FORCE RLS applies. Runtime receives only organization/id/token/generation. It has no Finance/CRM access or helper role membership.
- `IMPLEMENTATION_DECISION-ASYNC-002`: claim audit/receipts have organization FKs. Acquire root KEY SHARE with SKIP LOCKED before queue row locks to avoid producer root→queue versus claim queue→root deadlock. Busy tenants are skipped. Rank eligible messages by tenant/type before limiting to 20. External work never runs inside these locks.
- Lease is 90 seconds, without renewal (within the maximum of one renewal). Generation and attempts increase on every takeover; expired final attempt becomes TERMINAL without another effect. Replay preserves payload/key/id/generation/attempts and sets retry_limit=attempts+8.
- Finalization writes bounded audit/receipt first, then updates through current token/generation CAS. Revalidate current claim after waiting on the row lock and check the receipt again for a concurrent identical finalization. Unknown outcomes enter RECONCILIATION.
- Enqueue is a same-handle internal part of the authorized root command; its root audit/receipt covers the effect. There is no arbitrary external enqueue endpoint. M4.2 adds the first production consumer.

## Evidence

Local versions: Node 24.14.1, pnpm 11.19.0, PostgreSQL 18.6, Docker 29.7.2, Vitest 5.0.0, Next.js 16.3.5. Docker desktop-linux API initially returned 500; the available `default` engine was selected via process-local DOCKER_CONTEXT. Vite subprocesses require execution outside the Windows sandbox (initial EPERM rerun with escalation).

- Fresh isolated database and full forward-only chain: 8 migrations, 12 application tables, zero public relations.
- Catalog test: 1 PASS; runtime RLS: 4 PASS; unit suite: 28 PASS.
- Formatting/lint/strict typecheck and production build PASS.
- Real runtime concurrency checks cover disjoint claims, SKIP LOCKED, lease takeover/stale claim, eight retries with persisted backoff, replay/idempotency, expired final attempt, uncertainty, NULL batch denial, busy tenant and concurrent finalization.
- Expected failures are asserted, including missing/invalid context, A/B, WORKER/PUBLIC, membership suspension, pool reuse/rollback/savepoint, privileged-mode impersonation, root FK, prohibited deletes and unauthorized evidence.
- Read-only specialist review found and prompted fixes for NULL batch bound, root-lock allowance, claim/root FK ordering and concurrent finalization.

Final counts/SHA and integrated regression are recorded in the status ledger. No production database, SMTP account or deployment was used.
