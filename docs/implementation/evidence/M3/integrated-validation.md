# M3 Integrated Regression and Validation Evidence

## Milestone Summary

- **Milestone**: M3 — CRM, Intake, and Catalog
- **Final Status**: `PASS`
- **Starting SHA**: `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442` (Merge M2 to main)
- **M3 Commits**:
  - `48e10bb` — `M3.1: implement CRM foundation`
  - `495ef30` — `M3.2: implement intake and catalog`
  - `fff35eb` — `M3.3: implement CRM, intake and catalog UI`
- **Branch / Worktree**: `01110100chony/m3-agy-orch` (`C:\Users\garot\orca\workspaces\JabotiOS\m3-agy-orch`)
- **Normative References & Baselines**:
  - `ARCHITECTURE_FREEZE_v1.md` (SHA-256: `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3`)
  - `02_DOMAIN_DATA_MODEL_DETAILED.md` (SHA-256: `f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e`)
  - `03_DATABASE_SCHEMA_AND_RLS.md` (SHA-256: `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b`)
  - `CONTRACT_ERRATA_03_04_v1.md` (SHA-256: `4d01c11639985d66f031bd1a72721314c601c0c220aedae1e5eac549595dacd7`)
  - `04_FINANCIAL_INVARIANTS_AND_GOLDENS.md` (SHA-256: `b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4`)
  - `05_ANALYTICS_METRICS_CONTRACT.md` (SHA-256: `74b5cc212a768a8936bed9b9e95ee70e2a99c3e0408b3071c62ab192fc6300a4`)
  - `POST_FREEZE_CONTRACT_VALIDATION.md` (SHA-256: `1ea6c39c49c07381301a96f7bdd9e49ecb3b6e0e7a0b75bb283a834b7787baf2`)
  - `06_IMPLEMENTATION_PLAN.md` (v1.1-final, SHA-256: `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`)

---

## Milestone Step Ledger

| Step          | Status | Scope / Commits                                                             | Evidence                                                   |
| ------------- | ------ | --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| M3.1          | `PASS` | Entities E04–E06, Tables T04–T06, RLS CRM, Commands & Queries (`48e10bb`)   | `docs/implementation/evidence/M3.1/validation.md`          |
| M3.2          | `PASS` | Entities E07–E08, Tables T07–T08 (prefix), RLS SALES, MONEY-001 (`495ef30`) | `docs/implementation/evidence/M3.2/validation.md`          |
| M3.3          | `PASS` | BFF Server Actions, Mobile-first UI, Playwright E2E (`fff35eb`)             | `docs/implementation/evidence/M3.3/validation.md`          |
| M3 INTEGRATED | `PASS` | Full Clean DB Reset, Complete Migration Chain, 100% Suites Passing          | `docs/implementation/evidence/M3/integrated-validation.md` |

---

## Scope Realization & Invariant Proving

### 1. Database & Schema Realization (T04–T08)

- `app.customers` (T04): Tenant-safe PK `(organization_id, id)`, kind (`PERSON`, `BUSINESS`), status (`ACTIVE`, `ARCHIVED`), `document_number`, `anonymized_at` constraint, immutability trigger, `FORCE RLS`.
- `app.contacts` (T05): Composite FK `(organization_id, customer_id) REFERENCES app.customers`, check constraint requiring `email IS NOT NULL OR phone IS NOT NULL`, `operational_visible` flag, `FORCE RLS`.
- `app.service_locations` (T06): Composite FK `(organization_id, customer_id) REFERENCES app.customers`, address fields, `FORCE RLS`.
- `app.service_requests` (T07): Authorized prefix for M3: status (`OPEN`, `QUALIFIED`, `CLOSED`), customer optional composite FK, channel source, timestamp invariants (`qualified_at` required iff status `QUALIFIED`), `CONVERTED` status strictly unavailable in M3.
- `app.catalog_items` (T08): Code unique per tenant, kind (`SERVICE`, `MATERIAL`), unit, scale 0..6, currency `BRL`, default price minor units <= 9e15 ceiling, template version and config JSON, `FORCE RLS`.
- Future milestone tables (T09+): Strictly NOT scaffolded. No mock FKs, placeholder tables, or premature schema additions.

### 2. Domain Commands and Business Logic

- All mutations execute through typed named commands with transaction-local context (`withTransactionContext`).
- Optimistic concurrency control via `expectedVersion` verified across all entities.
- Idempotency verified: duplicate client operations with same payload return original receipt; mismatch triggers `COMMAND_ARGUMENT_MISMATCH`.
- Atomic audit logging: every command appends an audit event to `app.audit_events` and a command receipt to `app.command_receipts` in the exact same transaction.
- Main gate proven: `customer -> service request -> qualified request` verified end-to-end in database and UI.

### 3. Financial & Quantity Library (MONEY-001)

- Strict BRL currency invariant.
- Minor unit arithmetic up to `9e15` ceiling.
- Lexical decimal validation rejecting malformed, scientific notation, NaN, Infinity, or out-of-bounds scale.
- Scale bounds: 0 to 6 decimal places.
- Standard unit defaults (`UN`, `KG`, `M`, `L`, etc.).
- Single HALF_UP subtotal rounding: `round(priceMinor * quantity / 10^scale)`.
- Deterministic largest remainder distribution (Hamilton-Hare) with position and UUID tiebreak.

### 4. Tenancy, Security, and RLS

- RLS `ENABLE` and `FORCE` active on all 11 application tables.
- Isolation verified: Tenant A cannot read, write, or cross-reference Tenant B data.
- Session authorization: Server Actions authenticate via Supabase Auth and verify active membership in the target organization.
- Role boundaries:
  - `OWNER` & `MANAGER`: Full access to CRM, Intake, and Catalog.
  - `WORKER`: Broad CRM, Intake, and Catalog access denied.
- Zero-leakage: missing context, empty context, or invalid context fails closed with zero rows returned.

---

## Integrated Regression Test Results

Executed after clean database reset against PostgreSQL 18.6:

| Command                 | Suite                      | Result          | Details                                          |
| ----------------------- | -------------------------- | --------------- | ------------------------------------------------ |
| `pnpm db:reset:test`    | Docker Postgres Reset      | `PASS` (code 0) | Clean container and volume recreation            |
| `pnpm db:migrate:test`  | Forward-only Migrations    | `PASS` (code 0) | 7 migrations applied cleanly in order            |
| `pnpm db:check`         | DB Schema Invariants       | `PASS` (code 0) | 11 app tables, 0 public relations                |
| `pnpm format:check`     | Prettier Formatting        | `PASS` (code 0) | All files formatted according to rule            |
| `pnpm lint`             | ESLint                     | `PASS` (code 0) | 0 errors, 0 warnings                             |
| `pnpm typecheck`        | Strict TypeScript          | `PASS` (code 0) | `tsc --noEmit` clean                             |
| `pnpm test:unit`        | Unit Test Suite            | `PASS` (code 0) | 5 test files, 26 tests passed                    |
| `pnpm test:db`          | Real PostgreSQL Invariants | `PASS` (code 0) | 5 test files, 23 tests passed                    |
| `pnpm test:rls`         | RLS Isolation Tests        | `PASS` (code 0) | 4 test files, 32 tests passed                    |
| `pnpm test:concurrency` | Concurrency & Idempotency  | `PASS` (code 0) | 4 test files, 16 tests passed                    |
| `pnpm test:e2e`         | Playwright E2E Suite       | `PASS` (code 0) | 3 test files, 10 tests passed (34.0s)            |
| `pnpm build`            | Production Next.js Build   | `PASS` (code 0) | Compiled in 16.3s, static & dynamic routes valid |
| `git diff --check`      | Whitespace & Markers Check | `PASS` (code 0) | Clean                                            |

---

## Negative Scope Guarantees (No Scope Leakage)

- Quote / Quote Series / Quote Revisions (E09–E11): **0% implemented**.
- ConvertRequest / CONVERTED status: **0% implemented**.
- Field execution (jobs, visits, checklists): **0% implemented**.
- Textile execution (production orders, operations, quantity events): **0% implemented**.
- Receivables, payments, reversals, allocations: **0% implemented**.
- Automated customer deduplication: **0% implemented**.
- Customer anonymization execution: **0% implemented**.
- Object storage attachments / policies: **0% implemented**.
- WhatsApp / AI background workers: **0% implemented**.
- Premature abstractions or placeholder tables: **None added**.

---

## M3 Review Corrections (local evidence)

- Starting SHA: `b73b4c8db292e3720134cf3a000528c29bdbdd85`; baseline `main`:
  `90fe3e49e30a18326d483e1de51d9acc3a23df94`.
- Added forward-only migration `202609210001_m3_review_contract_corrections.sql`:
  name ceiling 200, request description ceiling 10,000, and durable standard-unit
  scales (`UN=0`, `M/KG=3`, `H=2`).
- Regressions: E2E query explicitly returns JSON and preserves every assertion;
  authenticated test users log out before tenant/role switching; catalog zero price
  and template config preservation are covered by concurrency tests; DB and unit
  tests cover textual/scale and exact-money formatting boundaries.
- Local validation results: `pnpm db:reset:test`, `pnpm db:migrate:test`,
  `pnpm db:check`, build, 27 unit tests, 24 DB tests, 32 RLS tests, 17 concurrency
  tests and 10 Playwright E2E tests all passed. Format/check, lint, typecheck and
  `git diff --check` passed before final closure.
- Remote CI was not inspected or claimed approved.
- Implementation closure SHA: `91c1c05a4565f67cb4c21e18889f8003dc6f17f0`.
