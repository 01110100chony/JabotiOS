# M2.1 validation evidence

## Preflight

- Status: `PASS`.
- Starting Git SHA: `a321ed985144407eff01cfe607e6fe5052b53c9b`.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, version
  `1.1-final`, canonical LF SHA-256
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Active contracts: Freeze sections 8 and 16; 02 E01-E03 and common
  authorization/idempotency rules; 03 T01-T03, authority/bootstrap helpers,
  INV/MEM/ORG/AUDIT/RECEIPT families; plan step M2.1.
- Objective: implement T03 plus `CreateInvitation`, `AcceptInvitation`,
  `RevokeInvitation`, `ChangeMemberRole`, `SuspendMember`, `RevokeMember`,
  `TransferOwnership`, `TeamRoster`, `PendingInvitations`, and
  `InspectInvitationAfterTokenVerification`.
- Expected exit evidence: real PostgreSQL schema/RLS/concurrency coverage for
  tenant isolation, invalid context, recipient/email/expiry/revocation, double
  acceptance, forbidden OWNER invitation/role mutation, last-owner races,
  command idempotency, audit/receipt atomicity, and no plaintext invitation
  token in persistent rows or evidence.
- Non-goals: authenticated web shell (M2.2), invitation delivery/outbox (M4.2),
  public quote capability (M5), CRM (M3), and any M3+ table or command.

## Validation results

### Independent-worker tooling record

- `agy --version` succeeded from the M2 workspace with `1.2.3` on
  2026-09-16.
- Replacement Orca task `task_f489e9aa90b5`, dispatch
  `ctx_78ad5465edc9`, failed at `agent_readiness` before task delivery. This is
  tooling-only evidence and is not an M2.1 product verdict.
- Per the authorized fallback rule, independent review moved to Copilot without
  another Antigravity debugging cycle.
- Copilot fallback task `task_b8ae2981d5f6`, dispatch
  `ctx_261f86cba1aa`, remained live/owned but produced no lifecycle message
  after three consecutive waits. Bounded terminal inspection showed the idle
  Copilot prompt at `Session: 0 AIC used`, with no task execution and no
  `worker_done`. This is an orchestration delivery stall, not an M2.1 product
  verdict; the worker was left untouched because Orca had no positive
  completion or termination evidence.

The user subsequently directed the coordinator to ignore orchestration for now
and complete the required validation locally. No independent-worker product
verdict is claimed.

### Coordinator validation

- Clean isolated PostgreSQL reset and the four forward migrations: `PASS`.
- PostgreSQL check: version `18.6`, role `jabotios_test`, 6 application tables,
  4 migrations and zero relations in `public`: `PASS`.
- Database suite: 3 files, 12/12 tests `PASS`.
- RLS suite with actual runtime roles: 2 files, 13/13 tests `PASS`.
- Concurrency/domain suite: 2 files, 8/8 tests `PASS`; repeated twice more with
  8/8 tests `PASS` on both runs.
- Unit suite: 3 files, 7/7 tests `PASS`.
- Playwright foundation regression: 2/2 tests `PASS`.
- Format, lint, strict typecheck, production build and `git diff --check`:
  `PASS`.

### Failures resolved during validation

- The M1.1 schema test counted every future `app` table and policy. It now
  scopes its assertions to the original five M1 tables and excludes only the
  M2.1 invitation-acceptance helper policies from the historical count.
- The foundation test now asserts the immutable ordered M1 migration prefix
  instead of forbidding authorized forward migrations.
- M2.1 concurrency fixtures now generate run-unique provider emails, allowing
  repeated execution without setup collisions.

## Exit review

- Invitation lifecycle, token hashing, recipient binding, expiration,
  revocation, double acceptance, forbidden OWNER role and last-owner races:
  `PASS`.
- Audit/receipt atomicity, command idempotency and actual PostgreSQL RLS:
  `PASS`.
- Plaintext invitation token in persistent rows, audit or evidence: none.
- Freeze conflicts: none.
- M3 scope leakage: none.
- Final verdict: `PASS`.
