# M1.2 validation evidence

Date: 2026-09-15

Starting SHA: `8b3972a289d0c4a9b1f193104cd4738e42d270e5`

Prerequisite: M1.1 `PASS` at the starting SHA.

## Implemented surface

- Transaction-local parsers for mode, organization, user, capability, system
  operation, claim identity/token/generation and command name. Missing, empty or
  malformed values return `NULL`; there is no fallback tenant.
- `context_is_valid()` binds each active authority mode to its actual
  `session_user`. USER requires one user principal. SYSTEM is currently narrowed
  to `PLATFORM_ACCESS` plus `SetAdministrativeAccess`. PUBLIC_CAPABILITY remains
  invalid until M5 introduces T48 and the public actor.
- NOLOGIN/NOBYPASSRLS roles `app_authz_reader`, `app_bootstrap` and
  `app_row_locker`, with no runtime membership and only narrow grants.
- Recursion-safe `active_role()` and organization-operational helper owned by
  `app_authz_reader`, whose auxiliary policies can read only the contextual
  organization and current user's membership.
- Final M1 ORG/MEM/AUDIT/RECEIPT/RETENTION runtime predicates replace the M1.1
  deny-only policies; RLS remains ENABLE+FORCE.
- `lock_organization()` is SECURITY DEFINER, owned by `app_row_locker`, has no
  arbitrary tenant argument, uses a static `SELECT ... FOR UPDATE`, and permits
  only the M1.3 organization commands for the correct actor.
- `withTransactionContext()` checks out one `pg` client, begins the transaction,
  binds every GUC through parameters, validates SQL context, runs all work on
  that same client, commits or rolls back, and always releases/destroys it.

## Implementation decisions

- `IMPLEMENTATION_DECISION-M1-004`: pin `pg@8.23.0` and `@types/pg@8.23.1`
  for the concrete same-client transaction boundary. The official node-postgres
  transaction contract requires BEGIN/work/COMMIT on one checked-out client and
  explicitly warns against `pool.query` for transactions:
  <https://node-postgres.com/features/transactions>.
- `IMPLEMENTATION_DECISION-M1-005`: local runtime passwords are set only by the
  isolated test migration runner after migrations, using the synthetic M0 test
  credential. No password is stored in a production migration.
- `IMPLEMENTATION_DECISION-M1-006`: the Docker reset performs a bounded 20 ×
  500 ms readiness retry after Compose reports healthy. This handles an observed
  Docker Desktop shutdown/start race without weakening PostgreSQL checks.

## Real PostgreSQL evidence

All tests used PostgreSQL `18.6`, RLS ENABLE+FORCE, the actual LOGIN roles, and
TCP connections through node-postgres where the application wrapper is under
test.

| Command                | Result                                                                |
| ---------------------- | --------------------------------------------------------------------- |
| `pnpm db:reset:test`   | PASS; M1-only volume removed and rebuilt                              |
| `pnpm db:migrate:test` | PASS; M1.1 then M1.2 applied in order, 2/2                            |
| `pnpm db:check`        | PASS; PostgreSQL 18.6, 5 app tables, 2 migrations, 0 public relations |
| `pnpm test:db`         | PASS; 2 files, 8 tests                                                |
| `pnpm test:rls`        | PASS; 1 file, 8 tests                                                 |

The RLS suite proves tenant A/B isolation, no-context denial, malformed UUID and
wrong SQL-role/mode denial, pool reuse cleanup, savepoint restoration, outer
rollback cleanup, forbidden `SET ROLE`, suspended membership denial,
allowlisted organization locking, bounded SYSTEM access and PUBLIC denial until
M5. Each successful wrapper query depends on the context and business query
running on the same PostgreSQL client.

## Repository gates

| Command             | Result                 |
| ------------------- | ---------------------- |
| `pnpm format:check` | PASS                   |
| `pnpm lint`         | PASS                   |
| `pnpm typecheck`    | PASS                   |
| `pnpm test:unit`    | PASS; 2 files, 5 tests |
| `pnpm build`        | PASS                   |
| `git diff --check`  | PASS                   |

## Preserved failed evidence

- The first M1.2 clean reset encountered a Docker Desktop startup/shutdown race
  after Compose returned healthy. The bounded readiness retry above was added;
  the complete clean-volume sequence then passed.
- The first integrated DB regression found that PostgreSQL checks function
  EXECUTE permission while planning both USER/SYSTEM RLS branches. SYSTEM was
  granted execution only on the safe helpers; those helpers return no USER role
  under SYSTEM context. No table privilege or role membership was broadened.

## Exit assessment

`M1.2 = PASS`. All required isolation, invalid-context, pool reuse,
rollback/savepoint and forbidden-role-switch gates pass on one integrated state.
There is no plan deviation, blocker or freeze conflict.
