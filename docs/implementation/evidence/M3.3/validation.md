# M3.3 Validation Evidence — CRM, Intake, and Catalog BFF/UI + E2E

## Summary

- **Step**: M3.3 (BFF/UI + E2E Integration)
- **Status**: `PASS`
- **Starting SHA**: `495ef30`
- **Branch**: `01110100chony/m3-agy-orch`
- **Normative References**:
  - `ARCHITECTURE_FREEZE_v1.md` (SHA: `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3`)
  - `02_DOMAIN_DATA_MODEL_DETAILED.md` (SHA: `f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e`)
  - `03_DATABASE_SCHEMA_AND_RLS.md` (SHA: `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b`)
  - `06_IMPLEMENTATION_PLAN.md` (v1.1-final, SHA: `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`)

---

## Artifacts Implemented

### 1. Server Actions (BFF Boundary)

- `src/app/actions/crm.ts`:
  - `createCustomerAction`: validates session, verifies OWNER/MANAGER membership, derives tenant, executes `createCustomer`.
  - `updateCustomerAction`: validates expectedVersion, executes `updateCustomer`.
  - `archiveCustomerAction`: validates expectedVersion, executes `archiveCustomer`.
  - `addContactAction`, `archiveContactAction`: validates contact shape, tenant binding, executes contact commands.
  - `addServiceLocationAction`, `archiveServiceLocationAction`: validates address, tenant binding, executes location commands.
- `src/app/actions/intake.ts`:
  - `createServiceRequestAction`: validates description, source, customer association, executes `createServiceRequest`.
  - `qualifyRequestAction`: validates expectedVersion, executes `qualifyRequest` (OPEN -> QUALIFIED).
  - `closeRequestAction`: validates expectedVersion, executes `closeRequest` (OPEN/QUALIFIED -> CLOSED).
- `src/app/actions/catalog.ts`:
  - `createCatalogItemAction`: validates code, kind, unit, scale (0..6), default price, executes `createCatalogItem`.
  - `updateCatalogItemAction`: validates expectedVersion, executes `updateCatalogItem`.
  - `archiveCatalogItemAction`: validates expectedVersion, executes `archiveCatalogItem`.

### 2. UI Pages (Mobile-First Shell)

- `src/app/o/[slug]/customers/page.tsx`: customer listing with prefix search, creation form, access gating (OWNER/MANAGER only, WORKER denied).
- `src/app/o/[slug]/customers/[customerId]/page.tsx`: customer detail view with edit/archive, contacts list with add/archive, service locations list with add/archive.
- `src/app/o/[slug]/intake/page.tsx`: service requests listing with status filtering (all open, OPEN, QUALIFIED), request creation form with customer dropdown, inline qualify and close actions.
- `src/app/o/[slug]/catalog/page.tsx`: catalog items listing with kind filter (SERVICE, MATERIAL), search prefix, item creation form, inline edit and archive.
- `src/app/o/[slug]/page.tsx`: navigation links to Clientes, Demandas, and Catálogo.
- `src/app/globals.css`: clean badges and form styles for CRM and Sales views.

### 3. E2E Verification

- `tests/e2e/m3-3-flow.spec.ts`:
  - Authenticates as Tenant A owner (`one@example.test` in `equipe-unica`).
  - Navigates to `/o/equipe-unica/customers` and creates customer (`Confecções Estrela ...`).
  - Opens customer details, adds contact (`Carlos Gerente`) and service location (`Galpão Principal`).
  - Navigates to `/o/equipe-unica/catalog` and creates catalog item (`Costura Overloque Industrial`).
  - Navigates to `/o/equipe-unica/intake` and creates service request associated with customer.
  - Qualifies the request from `OPEN` to `QUALIFIED`.
  - Verifies persisted DB state directly: `status = 'QUALIFIED'`, `customer_id` set, `qualified_at` is NOT NULL.
  - Verifies Tenant B isolation (`multi@example.test` in `equipe-alfa`): customer and request not visible in listings, direct URL access to Tenant A customer returns 404/not_found.
  - Verifies altered slug access: direct request to `/o/equipe-unica/customers` by Tenant B user redirects to `membership_required`.
  - Verifies WORKER restriction: `worker@example.test` is denied access to `/customers`, `/intake`, and `/catalog` with restricted access screen.

---

## Verification Results

| Gate / Suite        | Command                 | Result          | Notes                                                  |
| ------------------- | ----------------------- | --------------- | ------------------------------------------------------ |
| Formatting          | `pnpm format:check`     | `PASS` (code 0) | Prettier checked all files                             |
| Lint                | `pnpm lint`             | `PASS` (code 0) | ESLint 0 warnings, 0 errors                            |
| Typecheck           | `pnpm typecheck`        | `PASS` (code 0) | TypeScript strict compilation                          |
| Unit Tests          | `pnpm test:unit`        | `PASS` (code 0) | 5 files, 26 tests passed                               |
| DB Schema Tests     | `pnpm test:db`          | `PASS` (code 0) | 5 files, 23 tests passed                               |
| RLS Isolation Tests | `pnpm test:rls`         | `PASS` (code 0) | 4 files, 32 tests passed                               |
| Concurrency Tests   | `pnpm test:concurrency` | `PASS` (code 0) | 4 files, 16 tests passed                               |
| E2E Tests           | `pnpm test:e2e`         | `PASS` (code 0) | 3 files, 10 tests passed (including m3-3-flow.spec.ts) |
| Production Build    | `pnpm build`            | `PASS` (code 0) | Next.js 16 route compilation successful                |
| Git Diff Check      | `git diff --check`      | `PASS` (code 0) | Clean whitespace and no conflict markers               |

---

## Scope Compliance

- Strictly includes: E04–E08 (customers, contacts, service_locations, service_requests, catalog_items).
- Strictly excludes:
  - Quotes, quote series, quote revisions (E09–E11)
  - `ConvertRequest` command and `CONVERTED` status (strictly unavailable)
  - Jobs, visits, production orders, quantity events
  - Receivables, payments, financial transactions
  - Customer automatic deduplication
  - Customer anonymization execution
  - Storage/document attachments
  - Email/outbox processing
