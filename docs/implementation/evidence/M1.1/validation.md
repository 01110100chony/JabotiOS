# M1.1 validation evidence

Date: 2026-09-15

Base SHA: `80a2b3eeab4973b004814e22386c7e8eba0234f1`

Plan source: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
canonical SHA-256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.

## Scope and prerequisite

- M0.1, M0.2 and M0.3 were independently confirmed `PASS` at the base SHA.
- Implemented only M1.1: schemas, runtime/migrator roles, default privileges,
  T01/T02/T43/T49/T50, the ORG/MEM/AUDIT/RECEIPT/RETENTION first-stage RLS
  policies, tenant-safe constraints, mutable-row guards and append-only guards.
- T43/T49 do not yet accept `PUBLIC_CAPABILITY`; T43 has no `capability_id`.
  Those changes remain assigned to M5 with T48.
- No invitation, capability, billing automation, purge, M1.2 helper or M1.3
  command was introduced.

## Database objects

- Schemas: `app`, `app_private`, `app_read`.
- Roles: `app_migrator` (`NOLOGIN`) and LOGIN runtimes
  `app_user_runtime`, `app_public_runtime`, `app_system_runtime`; all are
  NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOINHERIT/NOREPLICATION/NOBYPASSRLS,
  with no runtime memberships.
- Tables: `app.organizations`, `app.memberships`, `app.audit_events`,
  `app.command_receipts`, `app.retention_policies`; all owned by
  `app_migrator`, RLS enabled and forced.
- Provider fixture: the vanilla PostgreSQL test reset creates only a minimal
  external `auth.users` compatibility table. It is not an application migration
  or one of the 50 contract tables.
- Migration metadata lives in `supabase_migrations`, outside the application
  catalog, mirroring provider migration bookkeeping.

## Implementation decisions

- `IMPLEMENTATION_DECISION-M1-001`: M1.1 creates the five required RLS
  families as explicit deny-only policies. M1.2 replaces their predicates only
  after the contract context and authorization helpers exist. This preserves
  fail-closed behavior at every migration prefix without pulling M1.2 into M1.1.
- `IMPLEMENTATION_DECISION-M1-002`: the M1 test harness uses the isolated
  Compose project `jabotios-m1-test` and loopback port `54331`, avoiding state
  and port collisions with the already-existing M0 worktree harness.
- `IMPLEMENTATION_DECISION-M1-003`: Prettier uses `endOfLine: "auto"` so the
  same formatting gate accepts Git's CRLF Windows checkout and LF CI checkout
  without rewriting unrelated tracked files or normative documents.

## Real PostgreSQL evidence

PostgreSQL `18.6` from `postgres:18.6-alpine3.23` was reset from a deleted,
M1-specific volume. The migration ran with the test administrator only for role
and database privilege setup; application objects were created after
`SET LOCAL ROLE app_migrator`. Runtime policy probes used actual
`SET SESSION AUTHORIZATION app_user_runtime` and
`app_system_runtime` identities.

| Command                       | Result                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm db:reset:test`          | PASS; isolated volume rebuilt and external `auth.users` fixture created               |
| `pnpm db:migrate:test`        | PASS; one migration applied                                                           |
| `pnpm db:check`               | PASS; PostgreSQL 18.6, 0 public relations, 5 app tables, 1 migration                  |
| `pnpm test:db`                | PASS; 2 files, 8 tests                                                                |
| second `pnpm db:migrate:test` | PASS; upgrade/replay detected the one already-applied migration without reapplying it |

The database tests prove exact table ownership, restricted role attributes and
memberships, ENABLE+FORCE RLS on all five tables, 13 explicit family policies,
default denial for actual runtime roles, tenant-safe composite audit-policy FK,
auth-user FK, 32-byte request hashes, optimistic version rejection, immutable
identity and append-only audit/receipt behavior.

## Repository gates

| Command             | Result                                                                               |
| ------------------- | ------------------------------------------------------------------------------------ |
| `pnpm format:check` | PASS                                                                                 |
| `pnpm lint`         | PASS                                                                                 |
| `pnpm typecheck`    | PASS                                                                                 |
| `pnpm test:unit`    | PASS; 2 files, 5 tests                                                               |
| `pnpm build`        | PASS; Next.js production build generated `/`, `/_not-found`, `/manifest.webmanifest` |
| `git diff --check`  | PASS                                                                                 |

## Preserved failed evidence

- The first sandboxed run failed with `spawn EPERM`; the identical commands
  were rerun outside that Windows process sandbox without weakening tests.
- The inherited M0 Compose project and port collided with another worktree.
  The M1-specific project/port decision above removed shared mutable state.
- The first migration attempt proved `app_migrator` needed database `CREATE`
  and `auth.users` reference privileges. These are now granted before
  `SET LOCAL ROLE app_migrator`; the migrator remains NOCREATEDB and does not
  become a runtime parent.

## Exit assessment

`M1.1 = PASS`. Empty-prefix application, prior-prefix upgrade/replay,
constraints, append-only guards and FORCE RLS pass on real PostgreSQL. There is
no blocker, plan deviation or freeze conflict.
