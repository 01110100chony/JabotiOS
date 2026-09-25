# M3.2 validation evidence

## Preflight

- Status: `PASS`.
- Starting Git SHA: `48e10bb526a635848bb4ee6db0ef6ea2f861ba4f`.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, version `1.1-final`, canonical LF SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Active contracts: Freeze section 8; 02 E07–E08; 03 T07–T08 and RLS SALES family; MONEY-001 (02 lines 1041-1046); plan step M3.2.
- Objective:
  - Implement T07 (`service_requests`) permitted prefix and T08 (`catalog_items`) with tenant-safe composite FKs, RLS SALES, immutable fields, optimistic concurrency, and named domain commands/queries:
    - `CreateServiceRequest`, `QualifyRequest`, `CloseRequest`
    - `CreateCatalogItem`, `UpdateCatalogItem`, `ArchiveCatalogItem`
    - `OpenIntake`, `ServiceRequestById`
    - `ActiveCatalog`, `CatalogItemById`, `CatalogTemplate`
  - Implement library `MONEY-001` for future financial consumption:
    - Explicit BRL currency enforcement
    - Minor units ceiling: 9e15 (9_000_000_000_000_000n)
    - Lexical decimal validation (no exponents, no thousand separators, no implicit Number conversion, NaN/Infinity rejection)
    - Quantity scale 0..6 with standard unit defaults (UN: 0, M: 3, KG: 3, H: 2) and rejection of excess precision (no silent rounding)
    - Single HALF_UP rounding for line subtotal: `floor(q * price + 0.5)` minor units
    - Line discount validation and deduction after rounding (discount > subtotal throws)
    - Deterministic rate distribution (Hamilton-Hare largest remainder algorithm with position then UUID tie-breaking, exact sum conservation)
- Non-goals: `CONVERTED` status / `ConvertRequest` (M5+), Quotes / Quote Series (M5), Field/Textile execution destinations (M6+), placeholder FKs to non-existent tables.

## Validation results

### Database and Migration Verification

- Forward-only migration added: `supabase/migrations/202609170002_m3_2_intake_and_catalog.sql`.
- Migration chain execution: 6 migrations applied cleanly (`DB_MIGRATE_TEST=PASS migrations=6 files=6`).
- Database check: PostgreSQL 18.6, role `jabotios_test`, 11 application tables (`service_requests` prefix and `catalog_items` added), zero relations in `public`: `PASS`.
- Clean reset and empty-database migration: `PASS`.
- T07 prefix validation: `customer_id` has tenant-safe composite FK to `app.customers(organization_id, id)`. No future FKs or placeholder tables for M5+ created.
- CONVERTED state prohibition verified: status check constraint and update guard reject `CONVERTED` in M3.2.
- Catalog item alternate key: unique `(organization_id, code)` verified across same and distinct organizations.

### Test Suite Execution

- Unit suite (`pnpm test:unit`): 5 files, 26/26 tests `PASS` (including `tests/unit/money.test.ts` covering MONEY-001 oracles, lexical decimal parsing, scale bounds, HALF_UP rounding, discount deduction, and deterministic rateio).
- Database schema suite (`pnpm test:db`): 5 files, 23/23 tests `PASS` (including `tests/db/m3-2-schema.test.ts` covering T07/T08 ownership, FORCE RLS, tenant-safe composite FK, cross-tenant rejection, state constraints, BRL/ceiling rules, immutability, optimistic concurrency, and reject_delete).
- RLS suite (`pnpm test:rls`): 4 files, 32/32 tests `PASS` (including `tests/rls/m3-2-sales.test.ts` covering OWNER/MANAGER access, WORKER denial in M3, A/B tenant isolation, suspended membership denial, missing context fail-closed, and PUBLIC role denial).
- Concurrency/commands suite (`pnpm test:concurrency`): 4 files, 16/16 tests `PASS` (including `tests/concurrency/m3-2-intake-catalog.test.ts` covering intake lifecycle `OPEN -> QUALIFIED -> CLOSED`, catalog lifecycle `ACTIVE -> ARCHIVED`, idempotent replays, argument mismatch detection, stale version rejections, and queries).
- Formatting check (`pnpm format:check`): `PASS`.
- Linter check (`pnpm lint`): `PASS` (0 errors, 0 warnings).
- Strict typecheck (`pnpm typecheck`): `PASS`.
- Production build check (`pnpm build`): `PASS`.
- Whitespace check (`git diff --check`): clean.

## Exit review

- T07 and T08 properly integrated with composite tenant FKs: `PASS`.
- CONVERTED status strictly unavailable in M3.2: `PASS`.
- MONEY-001 library complete, deterministic, and proven by test oracles: `PASS`.
- Optimistic version checks and immutability triggers: `PASS`.
- RLS SALES policies and app_row_locker policies for OWNER/MANAGER: `PASS`.
- Audit and command receipts atomic in same transaction: `PASS`.
- Scope leakage: none (no quote, no job, no order, no convert, no placeholder tables).
- Final verdict: `PASS`.
