# M3.1 validation evidence

## Preflight

- Status: `PASS`.
- Starting Git SHA: `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442`.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, version `1.1-final`, canonical LF SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Active contracts: Freeze section 8; 02 E04–E06; 03 T04–T06 and RLS CRM family; plan step M3.1.
- Objective: implement T04 (`customers`), T05 (`contacts`), T06 (`service_locations`) with tenant-safe composite FKs, RLS CRM, immutable fields, optimistic concurrency, and named domain commands/queries:
  - `CreateCustomer`, `UpdateCustomer`, `ArchiveCustomer`
  - `AddContact`, `UpdateContact`, `ArchiveContact`
  - `AddServiceLocation`, `UpdateServiceLocation`, `ArchiveServiceLocation`
  - `CustomerSearch`, `CustomerHistory`, `CustomerContacts`, `CustomerLocations`, `AssignedCustomerContext`, `AssignedOperationalContacts`, `AssignedLocation`
- Non-goals: ServiceRequest / Catalog (M3.2), Quotes (M5), convert / execution / receivables (M6+), automatic customer dedupe or anonymization execution.

## Validation results

### Database and Migration Verification

- Forward-only migration added: `supabase/migrations/202609170001_m3_1_crm_foundation.sql`.
- Migration chain execution: 5 migrations applied cleanly (`DB_MIGRATE_TEST=PASS migrations=5 files=5`).
- Database check: PostgreSQL 18.6, role `jabotios_test`, 9 application tables (`customers`, `contacts`, `service_locations` added), zero relations in `public`: `PASS`.
- Clean reset and empty-database migration: `PASS`.

### Test Suite Execution

- Unit suite (`pnpm test:unit`): 4 files, 10/10 tests `PASS`.
- Database schema suite (`pnpm test:db`): 4 files, 17/17 tests `PASS` (including `tests/db/m3-1-schema.test.ts` covering tenant-safe FKs, cross-tenant parent rejection, check constraints, immutability, optimistic concurrency, and delete rejection).
- RLS suite (`pnpm test:rls`): 3 files, 19/19 tests `PASS` (including `tests/rls/m3-1-crm.test.ts` covering OWNER/MANAGER access, WORKER denial in M3, A/B tenant isolation, fail-closed on missing context/suspension, and PUBLIC role denial).
- Concurrency/commands suite (`pnpm test:concurrency`): 3 files, 12/12 tests `PASS` (including `tests/concurrency/m3-1-crm.test.ts` covering customer/contact/location lifecycle, idempotent replays, argument mismatch detection, stale version rejections, active customer requirement, and prefix search).
- Formatting check (`pnpm format:check`): `PASS`.
- Linter check (`pnpm lint`): `PASS` (0 errors, 0 warnings).
- Strict typecheck (`pnpm typecheck`): `PASS`.
- Whitespace check (`git diff --check`): clean.

## Exit review

- T04, T05, T06 properly integrated with composite tenant FKs: `PASS`.
- Optimistic version checks and immutability triggers: `PASS`.
- RLS CRM policies and app_row_locker policies for OWNER/MANAGER: `PASS`.
- Contact email/phone requirement enforced: `PASS`.
- Audit and command receipts atomic in same transaction: `PASS`.
- Scope leakage: none (no quote, no job, no order, no convert, no auto-dedupe).
- Final verdict: `PASS`.
