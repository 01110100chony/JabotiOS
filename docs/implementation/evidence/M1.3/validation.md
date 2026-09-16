# M1.3 validation evidence

Date: 2026-09-16

Starting SHA: `57ef6cc6f1e945b5d8d370dd17d13a9710f3b4c3`

M1 base SHA: `80a2b3eeab4973b004814e22386c7e8eba0234f1`

Plan source: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
canonical SHA-256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.

Final Git SHA: the atomic M1.3 closure commit; its exact SHA is returned by
`git rev-parse HEAD` in the execution handoff because a commit cannot embed its
own hash.

## Scope and prerequisite

- M1.1 and M1.2 were preserved as `PASS`; M1.3 started only from the committed
  M1.2 SHA above.
- Implemented `CreateOrganization`, `UpdateOrganization`,
  `CloseOrganization`, `SetAdministrativeAccess`, `MyOrganizations`, internal
  `AppendAudit` / `RecordCommandResult`, and the remaining M1 query vocabulary
  assigned by plan section 10.5.
- Bootstrap inserts exactly eight distinct DRAFT policies (`FINANCIAL`,
  `AUDIT`, `OPERATIONAL_FILE`, `ISSUED_DOCUMENT`, `RAW_PROVIDER`, `TEMPORARY`,
  `EXPORT`, `BACKUP`) before inserting the audit row that references the AUDIT
  policy.
- No invitation, automated billing, purge, capability, M2 table, command, UI or
  transport was introduced. `PurgeEligibility` is read-only and always refuses
  execution in M1.

## Implemented surface

- `202609150003_m1_3_organization_commands.sql` adds narrow NOLOGIN-helper
  policies, `create_organization`, `list_my_organizations`,
  `lookup_command_result`, `append_audit` and `record_command_result`; it adds no
  persistent table.
- Organization writers use one transaction handle, lock before mutable writes,
  optimistic versions, a canonical SHA-256 request hash, audit and receipt in
  the same transaction.
- Bootstrap accepts the verified user and validated organization settings but
  no role or administrative limit from the caller. It creates one active OWNER
  for that same user.
- `SYSTEM` remains valid only for `PLATFORM_ACCESS` with
  `SetAdministrativeAccess`; it can touch only the contextual organization and
  cannot mutate membership or operational data.
- `MyOrganizations` returns only organization ID, name and role for active
  memberships of the verified session user. It returns no secret or arbitrary
  tenant data.

## Implementation decisions

- `IMPLEMENTATION_DECISION-M1-007`: before an organization exists there is no
  tenant root row to lock. A transaction-scoped advisory lock over verified
  user + client operation serializes identical bootstrap attempts; the receipt
  is re-read after the lock. This is local PostgreSQL locking, not a new service
  or authority mechanism.
- `IMPLEMENTATION_DECISION-M1-008`: initial `plan_label`, `access_state`, member
  limit and object quota are server-owned constants (`MANUAL`, `ENABLED`, 5 and
  1 GiB), never client arguments.
- `IMPLEMENTATION_DECISION-M1-009`: `CloseOrganization` records its audit and
  receipt before the terminal UPDATE on the same connection and transaction.
  This preserves evidence under fail-closed CLOSED policies; rollback still
  removes every effect.

## Real PostgreSQL and concurrency evidence

PostgreSQL `18.6` from `postgres:18.6-alpine3.23` ran in Compose project
`jabotios-m1-test` on loopback port 54331. Migration setup used the isolated
test administrator only to create/grant roles; application DDL is owned by
`app_migrator`. Command and isolation suites connect as the actual
`app_user_runtime`, `app_system_runtime` and `app_public_runtime` LOGIN roles,
all NOSUPERUSER/NOBYPASSRLS.

| Command                 | Result                                                                  |
| ----------------------- | ----------------------------------------------------------------------- |
| M1.3 upgrade over M1.2  | PASS; third forward-only migration applied to the committed M1.2 prefix |
| `pnpm db:reset:test`    | PASS; isolated volume deleted and rebuilt                               |
| `pnpm db:migrate:test`  | PASS; clean chain applied 3 migrations from 3 files                     |
| `pnpm db:check`         | PASS; PostgreSQL 18.6, 5 app tables, 3 migrations, 0 public relations   |
| `pnpm test:db`          | PASS; 2 files, 8 tests                                                  |
| `pnpm test:rls`         | PASS; 1 file, 8 tests                                                   |
| `pnpm test:concurrency` | PASS; 1 file, 4 tests, two real pooled connections                      |
| `pnpm test:golden`      | NOT_APPLICABLE; M1 implements no financial or analytics contract        |

The concurrency suite proves two simultaneous bootstrap attempts yield the
same IDs and exactly `1 organization | 1 active OWNER | 8 DRAFT policies | 1
audit | 1 receipt`. A same-operation request with a divergent hash raises
`IDEMPOTENCY_HASH_MISMATCH`. It also proves update replay, bounded SYSTEM
administrative suspension, named close, and a forced outer rollback with zero
surviving rows across all five M1 tables.

## Integrated M1 regression

All commands below ran sequentially after a clean reset on the same worktree
state used for closure.

| Command                                    | Result                 |
| ------------------------------------------ | ---------------------- |
| `pnpm install --frozen-lockfile --offline` | PASS                   |
| `pnpm format:check`                        | PASS                   |
| `pnpm lint`                                | PASS                   |
| `pnpm typecheck`                           | PASS                   |
| `pnpm test:unit`                           | PASS; 3 files, 7 tests |
| `pnpm build`                               | PASS                   |
| `pnpm test:e2e`                            | PASS; 2 tests          |
| `git diff --check`                         | PASS                   |

## Resolved failures

- The interrupted draft initially used invalid PL/pgSQL constant syntax; it
  was corrected before the clean migration gate.
- Bootstrap initially lacked the narrow organization columns needed to return
  an idempotent result. Column-level SELECT was granted only to
  `app_bootstrap` and only for the required fields.
- Internal INSERT helpers initially used `RETURNING`, which unnecessarily
  required SELECT privileges. They now return their already-supplied IDs after
  successful INSERT without broadening grants.
- Terminal close originally attempted audit/receipt after CLOSED policy state;
  the operations were reordered inside the same transaction as decision
  M1-009.
- The resumed sandboxed Vitest launch hit Windows `spawn EPERM`; the identical
  suite passed outside the process sandbox. This was an execution-environment
  restriction, not a product failure.

## Exit assessment

`M1.3 = PASS` and integrated `M1 = PASS`. M1.1, M1.2 and M1.3 pass their gates
on one integrated state. There is no plan deviation, blocker or freeze
conflict. M2 was not started.
