# IMPLEMENTATION STATUS — jabotiOS

## Execution authority

- Authorized scope: milestones `M0`, `M1`, `M2`, and `M3`, the first visual pilot
  `VIS-01`–`VIS-03A`, and the explicitly approved visual expansion
  `VIS-03B`–`VIS-05`.
- M1 authorization received: 2026-09-15 in the current Codex session.
- M2 authorization received: 2026-09-16 in the current Codex session.
- M3 authorization received: 2026-09-17 in the current Antigravity session (AGYTASK.txt).
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, version `1.1-final`.
- Approved plan SHA-256 (canonical LF bytes): `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- M1 starting Git SHA: `80a2b3eeab4973b004814e22386c7e8eba0234f1`.
- M2 starting Git SHA: `a321ed985144407eff01cfe607e6fe5052b53c9b`.
- M3 starting Git SHA: `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442`.
- Branch at start: `01110100chony/m3-agy-orch`.
- Active worktree: `C:\Users\garot\orca\workspaces\JabotiOS\m3-agy-orch`.
- Authority mode / database role: local implementation session; M1 migrations
  use the isolated test administrator only to create the contract roles, then
  execute owned DDL as `app_migrator`. Runtime gates connect as the actual
  `app_user_runtime`, `app_public_runtime`, and `app_system_runtime` roles.

## Normative document identity

Hashes below are SHA-256 after CRLF-to-LF normalization, matching the adopted canonical bytes. The checkout's raw CRLF hashes are retained in the M0.1 evidence.

| Source                                                         | Canonical SHA-256                                                  | Status for M0                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------- |
| `AGENTS.md`                                                    | `e2ae9034bb92ab3e308f25f81b7f361897c4735cccf93084702f263bdc7a6993` | governing execution method                          |
| `docs/architecture/ARCHITECTURE_FREEZE_v1.md`                  | `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3` | relevant physical boundaries confirmed              |
| `docs/schema_contracts/02_DOMAIN_DATA_MODEL_DETAILED.md`       | `f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e` | identity verified; domain scope not activated by M0 |
| `docs/schema_contracts/03_DATABASE_SCHEMA_AND_RLS.md`          | `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b` | identity verified; domain scope not activated by M0 |
| `docs/schema_contracts/04_FINANCIAL_INVARIANTS_AND_GOLDENS.md` | `b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4` | identity verified; domain scope not activated by M0 |
| `docs/schema_contracts/05_ANALYTICS_METRICS_CONTRACT.md`       | `74b5cc212a768a8936bed9b9e95ee70e2a99c3e0408b3071c62ab192fc6300a4` | identity verified; domain scope not activated by M0 |
| `docs/schema_contracts/CONTRACT_ERRATA_03_04_v1.md`            | `4d01c11639985d66f031bd1a72721314c601c0c220aedae1e5eac549595dacd7` | adopted; no M0 implementation surface               |
| `docs/schema_contracts/POST_FREEZE_CONTRACT_VALIDATION.md`     | `1ea6c39c49c07381301a96f7bdd9e49ecb3b6e0e7a0b75bb283a834b7787baf2` | confirms zero blockers after the errata             |

## Initial repository inventory

At the starting SHA the repository contains `AGENTS.md`, `README.md`, the canonical documentation hierarchy, three byte-identical tracked copies of the final implementation plan, the adopted errata, and the final plan audit. It contains no `package.json`, lockfile, Next.js application, source tree, SQL migration, test harness, PostgreSQL test environment, Supabase local configuration, or CI workflow. The worktree was clean and `git diff --check` passed before the first edit.

## Initial ledger snapshot

| Step range | Initial status | Reason                                     |
| ---------- | -------------- | ------------------------------------------ |
| M0.1       | `NOT_STARTED`  | eligible only after explicit authorization |
| M0.2–M14   | `NOT_STARTED`  | prerequisites not implemented              |
| M15        | `NOT_STARTED`  | release mode not selected                  |
| M16–M17    | `NOT_STARTED`  | prerequisites not implemented              |

## Current execution

- Milestone: `M3`
- Active step: M3 targeted idempotency/intake correction (closed).
- Milestone status: `PASS`
- M0 prerequisite: `PASS` at closure SHA `80a2b3eeab4973b004814e22386c7e8eba0234f1`.
- M1 prerequisite: `PASS` at closure SHA `a321ed985144407eff01cfe607e6fe5052b53c9b`.
- M2 prerequisite: `PASS` at closure SHA `1044313b2d1ca6f131a4b9015c71aeb9f280a5e8` (merged in `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442`).
- Integrated implementation SHA: `22e26db82920eee5e179fe53d55fb0bed6fa7401`.

| Step       | Status | Objective / contracts                                                                                          | Evidence                                                      |
| ---------- | ------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| M0.1       | `PASS` | Confirm adopted plan and errata; create ledger; record hashes, Git/worktree and inventory; `git diff --check`  | `docs/implementation/evidence/M0.1/preflight.md`              |
| M0.2       | `PASS` | Minimal pinned pnpm/Next.js/strict TypeScript toolchain and server-only boundary                               | `docs/implementation/evidence/M0.2/validation.md`             |
| M0.3       | `PASS` | Reproducible PostgreSQL, real test wrappers/harness, CI, isolated fixtures and opt-in Supabase path            | `docs/implementation/evidence/M0.3/validation.md`             |
| M1.1       | `PASS` | Schemas/roles/default privileges; T01/T02/T43/T49/T50; first-stage fail-closed RLS and integrity               | `docs/implementation/evidence/M1.1/validation.md`             |
| M1.2       | `PASS` | Context/authz/bootstrap/row-lock helpers and same-handle transaction wrapper                                   | `docs/implementation/evidence/M1.2/validation.md`             |
| M1.3       | `PASS` | Organization commands, queries, retention bootstrap, audit/receipt and idempotency                             | `docs/implementation/evidence/M1.3/validation.md`             |
| M2.1       | `PASS` | T03; invitation/team commands and queries; INV RLS; last-owner and acceptance concurrency                      | `docs/implementation/evidence/M2.1/validation.md`             |
| M2.2       | `PASS` | Authenticated transport, explicit tenant selection, shell/settings and session cleanup                         | `docs/implementation/evidence/M2.2/validation.md`             |
| M3.1       | `PASS` | T04–T06; CRM commands/queries, tenant-safe FKs, optimistic concurrency, RLS CRM                                | `docs/implementation/evidence/M3.1/validation.md`             |
| M3.2       | `PASS` | T07/T08 prefix; Intake and Catalog commands/queries; MONEY-001                                                 | `docs/implementation/evidence/M3.2/validation.md`             |
| M3.3       | `PASS` | BFF/UI for CRM, Intake, Catalog; E2E customer -> service request -> qualified                                  | `docs/implementation/evidence/M3.3/validation.md`             |
| M3         | `PASS` | Integrated M3 regression: clean DB, forward-only migrations, full test matrix, production build                | `docs/implementation/evidence/M3/integrated-validation.md`    |
| VIS-01–03A | `PASS` | First visual pilot: baseline, tokens, AppShell, Customers list and screenshots; expansion awaits visual review | `docs/implementation/evidence/VIS-03A/pilot-validation.md`    |
| VIS-03B    | `PASS` | Customer Detail under the approved shell; preserved CRM commands and forms                                     | `docs/implementation/evidence/VIS-05/expansion-validation.md` |
| VIS-04     | `PASS` | Intake and Catalog under the approved visual language                                                          | `docs/implementation/evidence/VIS-05/expansion-validation.md` |
| VIS-05     | `PASS` | Expanded visual and functional validation, evidence and closure                                                | `docs/implementation/evidence/VIS-05/expansion-validation.md` |

## Change and evidence ledger

### VIS-03B / VIS-04 / VIS-05 — PASS

- Visual approval: the user explicitly approved continuing the visual implementation after reviewing the pilot, with the instruction to remove the magenta corner continuity mark. The magenta palette remains the approved direction; the corner motif is rejected.
- Starting branch/SHA: `codex/vis-pilot` at `7bbfe7a1581370bafff62a4b57512eb88b201186`, clean worktree.
- Visual source: `C:/Users/garot/.codex/worktrees/8096/JabotiOS/FRONTEND_VISUAL_DIRECTION_PLAN.md`, SHA-256 `9ff24bd2515bf105df194c2674063e879c9a5174947456b13aa88c3fe2884760`, sections D, F–I, L `VIS-03B`–`VIS-05`, and M.
- Normative source: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical LF SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`, M3.1–M3.3; E04–E08/T04–T08.
- VIS-03B scope: Customer Detail composition, contacts, service locations and archive actions; shared shell/navigation and route-local CSS; existing Actions, field names, operation IDs, version fields, redirects, queries and authorization remain unchanged. Prerequisite VIS-03A `PASS` and explicit visual approval are satisfied.
- VIS-04 scope: Intake and Catalog presentation, existing filters/search/pagination/forms/actions and exact minor-unit display. No new domain behavior, migrations, packages, queries or transport changes. Prerequisite VIS-03B completion.
- VIS-05 exit: desktop/mobile screenshots with synthetic fixtures, keyboard/reflow and accessible semantics review, M2/M3 functional regression, DB/RLS/concurrency gates, format/lint/typecheck/build, `git diff --check`, documented limits, and atomic commit.
- Explicit non-goals: login, organization selection, Settings redesign, search/selector behavior changes, conversion, BRL input parsing, checklist editor, timezone correction, or visual work on future milestones.
- Changed files: shared shell/tokens and new workspace CSS; Customer Detail, Intake and Catalog pages with route CSS; M3 flow selector adaptation and expanded visual E2E; this ledger and `docs/implementation/evidence/VIS-05/`.
- Visual outcome: corner continuity mark removed on explicit user instruction; Customer Detail, Intake and Catalog use the approved shell, disclosure forms and responsive compositions. All three routes remain server components. No Actions, queries, schema, migrations or packages changed.
- Final gates: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, 27/27 unit, 24/24 DB, 32/32 RLS, 18/18 concurrency, 13 active E2E passed (one opt-in baseline skipped), `pnpm db:check` with PostgreSQL 18.6 and 7/7 migrations; `git diff --check` at closure. The first DB run after restart timed out once; unchanged repeat passed. See evidence for fixtures, screenshots, JS measurement and limitations.
- Closure ref: atomic `VIS-03B+VIS-04+VIS-05` implementation commit on `codex/vis-pilot`; use `git rev-parse HEAD` for its full SHA after commit.

### VIS-01 / VIS-02 / VIS-03A — PASS; expansion approval recorded above

- Authorization: user requested the first visual pilot on 2026-09-25.
- Visual plan: `FRONTEND_VISUAL_DIRECTION_PLAN.md` supplied from the planning worktree (`C:/Users/garot/.codex/worktrees/8096/JabotiOS/FRONTEND_VISUAL_DIRECTION_PLAN.md`), SHA-256 `9ff24bd2515bf105df194c2674063e879c9a5174947456b13aa88c3fe2884760`; scope is section L, acceptance is section M.
- Normative implementation plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical LF SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`; relevant M3.3 and E04–E08/T04–T08.
- Starting branch/SHA: `codex/vis-pilot` at `5004b86dec2ed98e5f4e320189c95d6d5ae65e43`, merge of audited M3 `402f7ee37d9b527315d9a2859499a6f5ca2cdc88`; `git diff --stat 402f7ee..5004b86` was empty and the new worktree was clean.
- Target: AppShell on Overview and Customers list, semantic CSS tokens, CSS Modules, local fonts, existing Customers search/pagination/create form and relevant empty/error states, responsive desktop/tablet/mobile.
- Database objects/public commands: none. Existing Actions, queries, parameters, redirects, page size, authorization and ClientScopeCleaner remain in force.
- Explicit non-goals: Customer Detail, Intake, Catalog, Login, organization selection, Settings redesign; new domain behavior, dark mode and future modules.
- Strategy: CSS tokens + CSS Modules for this pilot only; reassess Tailwind/shadcn before visual M5. The continuity mark is a reversible visual hypothesis for screenshot review.
- Changed files: this ledger; `src/app/globals.css`, `layout.tsx`, Overview and Customers pages; five consumed component/CSS Module files; two route CSS Modules; four local font/license files; three Playwright support/spec files; `docs/implementation/evidence/VIS-03A/`.
- Evidence: `docs/implementation/evidence/VIS-03A/pilot-validation.md`, eight M3 baseline screenshots and fifteen pilot screenshots, with synthetic fixtures, viewports, local JS measurements and accessibility limits documented.
- Checks: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` PASS; unit 27/27, DB 24/24, RLS 32/32, concurrency 18/18, E2E 11 passed / one opt-in baseline capture skipped. `git diff --check` PASS. E2E starts from clean isolated test DB and applies 7/7 migrations.
- Database objects/migrations: none. Existing application runtime roles and tenancy gates remain unchanged.
- At this pilot closure, the corner-mark decision and Customer Detail/Intake/Catalog expansion awaited explicit visual approval. The user subsequently approved expansion and directed removal of the mark, recorded in the VIS-03B/VIS-04/VIS-05 section above.
- Closure ref: the atomic `VIS-03A` implementation commit on `codex/vis-pilot`; use `git rev-parse HEAD` after commit for its full SHA.

### M0.1 — PASS

- Migrations / database objects: none.
- Files changed so far: `IMPLEMENTATION_STATUS.md`, `docs/implementation/evidence/M0.1/preflight.md`.
- Relevant local versions observed: Node `v24.14.1`, npm `11.11.0`, Corepack `0.34.6`, pnpm `11.19.0`, Docker `29.7.2`, Docker Compose `v5.5.1`, Git `2.49.0.windows.1`; host `psql` and Supabase CLI are not installed.
- Commands and results: see the M0.1 evidence file. No command result from a future step is claimed here.
- Test status: pre-edit and post-ledger `git diff --check` both `PASS` (exit 0, no output).
- Role / mode: no database role; read-only repository and document inspection plus ledger-only write.

### M0.2 — PASS

- Prerequisite: M0.1 `PASS`.
- Migrations / database objects: none.
- Files: root pnpm/toolchain configuration, `src/app/*`, `src/server/application-runtime.ts`, `.env.example`, lockfile and M0.2 evidence.
- Versions: Node `24.14.1`; pnpm `11.19.0`; Next.js `16.3.5`; React/React DOM `19.3.0`; TypeScript `6.0.3`; ESLint `10.10.0`; Prettier `3.9.6`.
- Final checks: frozen offline install `PASS`; peers `PASS`; format `PASS`; lint `PASS`; typecheck `PASS`; build `PASS`; `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M0.2/validation.md`.

### M0.3 — PASS

- Prerequisite: M0.2 `PASS`.
- Target surface: pinned PostgreSQL test container, empty forward-only migration harness, isolated fixtures, Vitest/Playwright harnesses, all plan-defined wrappers, CI and opt-in local Supabase Auth/Storage path.
- Explicit non-goals: any T01+ table or E01+ entity, domain RLS, functional auth, provider integration, business flow or deployment.
- Versions: PostgreSQL `18.6` on `postgres:18.6-alpine3.23`; Vitest `5.0.0`;
  Playwright `1.63.0`; Supabase CLI `2.117.0`; Docker client/server `29.7.2`.
- Database result: two independent volume reset + empty migration + check cycles
  `PASS`; database role `jabotios_test`; zero public relations.
- Tests: unit 5/5 `PASS`; DB 2/2 `PASS`; E2E 2/2 `PASS`; controlled
  negative returned exit 1 and subsequent unit run `PASS`.
- Wrappers: RLS, concurrency and golden suites explicitly
  `NOT_APPLICABLE` for M0; none claim PASS for a nonexistent suite.
- CI: `.github/workflows/ci.yml` runs the real command sequence and exposes the
  controlled negative only through an explicit `workflow_dispatch` input.
- Supabase: project-local CLI/config provides an opt-in Auth/Storage path; it is
  excluded from the default CI and implements no product auth.
- Final repository gates: frozen offline install, peer check, format, lint,
  typecheck, unit, DB, build, E2E and staged `git diff --check` all `PASS` on
  the integrated M0 surface.
- Evidence: `docs/implementation/evidence/M0.3/validation.md`.

### M1.1 — PASS

- Prerequisite: M0.3 `PASS`; M0 closure verified at SHA
  `80a2b3eeab4973b004814e22386c7e8eba0234f1`.
- Migration: `202609150001_m1_1_tenancy_kernel.sql`.
- Database: 5 contract tables, 3 runtime roles, separate migrator, three schemas,
  default privileges, tenant-safe FKs, triggers and 5 first-stage RLS families.
- Tests: real PostgreSQL reset/migrate/check `PASS`; DB 8/8 `PASS`; unit 5/5
  `PASS`; format/lint/typecheck/build and `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M1.1/validation.md`.

### M1.2 — PASS

- Prerequisite: M1.1 `PASS` at SHA
  `8b3972a289d0c4a9b1f193104cd4738e42d270e5`.
- Migration: `202609150002_m1_2_context_and_rls.sql`.
- Database/application: context parsers/validator, active membership and
  operational-access helpers, three restricted helper roles, final M1 runtime
  policies, `lock_organization()` and the same-client transaction wrapper.
- Tests: real PostgreSQL DB 8/8 and RLS 8/8 `PASS`; missing/invalid context,
  A/B, pool reuse, rollback/savepoint, suspension, PUBLIC denial and forbidden
  `SET ROLE` covered; format/lint/typecheck/unit/build/whitespace `PASS`.
- Evidence: `docs/implementation/evidence/M1.2/validation.md`.

### M1.3 — PASS

- Prerequisite: M1.2 `PASS` at SHA
  `57ef6cc6f1e945b5d8d370dd17d13a9710f3b4c3`.
- Migration: `202609150003_m1_3_organization_commands.sql`.
- Application/database: named organization commands, all M1 query vocabulary,
  canonical request hashing, narrow bootstrap/list helpers, internal audit and
  receipt helpers, and eight DRAFT retention policies inserted before the
  bootstrap audit.
- Exit tests: two real concurrent runtime connections converge on exactly one
  organization and one active OWNER; divergent request hash fails; SYSTEM is
  restricted to `PLATFORM_ACCESS` / `SetAdministrativeAccess`; forced outer
  rollback leaves zero organization, membership, policy, audit or receipt rows.
- Integrated M1 gates: clean PostgreSQL reset and 3/3 migration chain `PASS`;
  DB 8/8, RLS 8/8, concurrency 4/4, unit 7/7 and E2E 2/2 `PASS`;
  frozen offline install, format, lint, typecheck, build and
  `git diff --check` `PASS`; financial/analytics goldens remain explicitly
  `NOT_APPLICABLE` to M1.
- Evidence: `docs/implementation/evidence/M1.3/validation.md`.

### M2.1 — PASS

- Prerequisite: M1.3 `PASS` at SHA
  `a321ed985144407eff01cfe607e6fe5052b53c9b`.
- Migration: `202609160001_m2_1_invitations_and_team.sql`.
- Application/database: T03 invitation persistence and INV RLS; named
  invitation/team commands; team and pending-invitation queries; single-use
  SHA-256 token verification; atomic membership, audit and receipt effects.
- Exit tests: invitation recipient/email/expiry/revocation, forbidden OWNER
  invitation/role mutation, concurrent double acceptance, last-owner races,
  ownership transfer, command idempotency and plaintext-token absence `PASS`.
- Integrated gates: clean PostgreSQL reset and 4/4 migration chain `PASS`;
  DB 12/12, RLS 13/13, concurrency 8/8 (plus two repeated 8/8 runs), unit 7/7
  and Playwright 2/2 `PASS`; format, lint, typecheck, build, DB check and
  `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M2.1/validation.md`.

### M2.2 — PASS

- Prerequisite: M2.1 `PASS` at SHA
  `a7d57a50e4801982042104d1e1e16dfa33fe8585`.
- Application: server-only Supabase cookie-session adapter; verified session
  and same-origin guards; explicit active-membership organization choice and
  switch; minimal shell; owner-only settings; safe callback redirect; logout
  and client-scope cleanup.
- Tests: real PostgreSQL reset/migrate/check `PASS` (4 migrations); DB 12/12,
  RLS 13/13, concurrency 8/8, unit 10/10 and Playwright 9/9 `PASS`; format,
  lint, typecheck and production build `PASS`.
- Evidence: `docs/implementation/evidence/M2.2/validation.md`.

### M2 integrated regression — PASS

- M2.1 and M2.2 are both `PASS`; no M3 surface was activated.
- Clean migration chain: 4/4 `PASS`; DB 12/12, RLS 13/13, concurrency 8/8
  repeated 8/8, unit 10/10 and authenticated Playwright 9/9 `PASS`.
- Format, lint, typecheck, production build and whitespace check `PASS`.
- Evidence: `docs/implementation/evidence/M2/integrated-validation.md`.

### M3.1 — PASS

- Prerequisite: M2 integrated regression `PASS` at SHA
  `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442`.
- Migration: `202609170001_m3_1_crm_foundation.sql`.
- Application/database: T04 (`customers`), T05 (`contacts`), T06 (`service_locations`);
  named commands (`CreateCustomer`, `UpdateCustomer`, `ArchiveCustomer`, `AddContact`,
  `UpdateContact`, `ArchiveContact`, `AddServiceLocation`, `UpdateServiceLocation`,
  `ArchiveServiceLocation`); queries (`CustomerSearch`, `CustomerHistory`,
  `CustomerContacts`, `CustomerLocations`, `AssignedCustomerContext`,
  `AssignedOperationalContacts`, `AssignedLocation`); tenant-safe composite FKs;
  RLS CRM; optimistic concurrency; immutability triggers; atomic audit/receipts.
- Tests: clean PostgreSQL reset and 5/5 migration chain `PASS`; DB check (9 app tables)
  `PASS`; DB 17/17, RLS 19/19, concurrency 12/12, unit 10/10 `PASS`; format, lint,
  typecheck and `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M3.1/validation.md`.

### M3.2 — PASS

- Prerequisite: M3.1 `PASS` at commit `48e10bb526a635848bb4ee6db0ef6ea2f861ba4f`.
- Migration: `202609170002_m3_2_intake_and_catalog.sql`.
- Application/database: T07 (`service_requests`) permitted prefix and T08 (`catalog_items`);
  named commands (`CreateServiceRequest`, `QualifyRequest`, `CloseRequest`, `CreateCatalogItem`,
  `UpdateCatalogItem`, `ArchiveCatalogItem`); queries (`OpenIntake`, `ServiceRequestById`,
  `ActiveCatalog`, `CatalogItemById`, `CatalogTemplate`); library `MONEY-001` with BRL currency
  invariant, 9e15 ceiling, exact lexical decimal validation, scale bounds 0..6, standard unit
  defaults, single HALF_UP line subtotal rounding, discount deduction validation, and
  Hamilton-Hare deterministic rate distribution with position and UUID tie-breaking; RLS SALES;
  optimistic concurrency; immutability triggers; atomic audit and receipts.
- Tests: clean PostgreSQL reset and 6/6 migration chain `PASS`; DB check (11 app tables)
  `PASS`; DB 23/23, RLS 32/32, concurrency 16/16, unit 26/26 `PASS`; format, lint,
  typecheck, build, and `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M3.2/validation.md`.

### M3.3 — PASS

- Prerequisite: M3.2 `PASS` at commit `495ef30e527f3747d7c17d23d86f79024f22ae1e`.
- Migration: None (UI and BFF server actions over existing T04–T08 schema).
- Application/BFF: Server actions for CRM (`createCustomerAction`, `updateCustomerAction`, `archiveCustomerAction`, `addContactAction`, `archiveContactAction`, `addServiceLocationAction`, `archiveServiceLocationAction`), Intake (`createServiceRequestAction`, `qualifyRequestAction`, `closeRequestAction`), and Catalog (`createCatalogItemAction`, `updateCatalogItemAction`, `archiveCatalogItemAction`); pages for `/o/[slug]/customers`, `/o/[slug]/customers/[customerId]`, `/o/[slug]/intake`, and `/o/[slug]/catalog`; strict tenant context and OWNER/MANAGER authorization on every action and page; WORKER broad CRM/intake access denied; responsive mobile-first UI with no future milestone features.
- Tests: unit 26/26, DB 23/23, RLS 32/32, concurrency 16/16, Playwright E2E 10/10 `PASS` (including `m3-3-flow.spec.ts` proving full customer -> contact/location -> catalog -> request -> qualified lifecycle, direct database state assertion, tenant B isolation, altered slug rejection, and WORKER access denial); format, lint, typecheck, production build, and `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M3.3/validation.md`.

### M3 Integrated Regression — PASS

- Prerequisite: M3.1, M3.2, and M3.3 `PASS`.
- Starting SHA: `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442` (Merge M2).
- M3 Commits: `48e10bb` (M3.1), `495ef30` (M3.2), `fff35eb` (M3.3).
- Clean database reset and 7 forward-only migrations applied without warning; schema verification passed with 11 app tables, 0 public relations.
- Suites executed:
  - `pnpm format:check` (Prettier): `PASS`
  - `pnpm lint` (ESLint): `PASS` (0 warnings, 0 errors)
  - `pnpm typecheck` (TypeScript strict): `PASS`
  - `pnpm test:unit`: 5 files, 26 tests `PASS`
  - `pnpm test:db`: 5 files, 23 tests `PASS`
  - `pnpm test:rls`: 4 files, 32 tests `PASS`
  - `pnpm test:concurrency`: 4 files, 16 tests `PASS`
  - `pnpm test:e2e`: 3 files, 10 tests `PASS` (Playwright chromium)
  - `pnpm build`: Next.js 16 production build `PASS`
  - `git diff --check`: `PASS`
- Main gate proven: `customer -> service request -> qualified request` verified end-to-end in database, RLS, and UI.
- Strict scope boundary verified: no quotes, quote revisions, convert request, jobs, visits, orders, payments, anonymization, or automated dedupe.
- Evidence: `docs/implementation/evidence/M3/integrated-validation.md`.

## Decisions, deviations and findings

- Implementation decisions:
  - `IMPLEMENTATION_DECISION-M0-001` permits the lifecycle build only for transitive `unrs-resolver`, required by the pinned Next.js ESLint resolver; pnpm blocks all unlisted dependency builds.
  - `IMPLEMENTATION_DECISION-M0-002` pins pnpm's global virtual store off so local and CI dependency-state checks use the same isolated `node_modules` layout.
  - `IMPLEMENTATION_DECISION-M0-003` pins TypeScript `6.0.3`, the current stable API-compatible line required by `typescript-eslint@8.70.0`; TypeScript 7.0.2 has no programmatic API and failed the lint gate.
  - `IMPLEMENTATION_DECISION-M0-004` uses ESLint `10.10.0` with the current direct `@next/eslint-plugin-next` and `typescript-eslint` plugins. The aggregate `eslint-config-next` transitively selected plugins whose declared peer ranges exclude ESLint 10, while the direct minimal set passes strict peers and preserves Next.js plus TypeScript linting.
  - `IMPLEMENTATION_DECISION-M0-005` permits the lifecycle build for the pinned Supabase CLI package so its project-local binary can support the explicitly opt-in Auth/Storage test path; the default M0 CI does not start Supabase.
  - `IMPLEMENTATION_DECISION-M0-006` uses the exact official PostgreSQL image `postgres:18.6-alpine3.23` under a test-only Compose project. PostgreSQL 18 requires the named volume at `/var/lib/postgresql`; the harness follows that versioned layout and deletes only its own volume during reset.
  - `IMPLEMENTATION_DECISION-M1-001` uses explicit deny-only policies in M1.1,
    replaced by M1.2 only after the context/authz helpers exist.
  - `IMPLEMENTATION_DECISION-M1-002` isolates the M1 PostgreSQL harness as
    Compose project `jabotios-m1-test` on loopback port `54331`.
  - `IMPLEMENTATION_DECISION-M1-003` uses Prettier `endOfLine: "auto"` for
    equivalent CRLF Windows and LF CI formatting gates.
  - `IMPLEMENTATION_DECISION-M1-004` pins `pg@8.23.0` and `@types/pg@8.23.1`
    for a concrete same-client transaction boundary.
  - `IMPLEMENTATION_DECISION-M1-005` sets synthetic runtime passwords only in
    the isolated test migration runner, never in production migrations.
  - `IMPLEMENTATION_DECISION-M1-006` uses a bounded Docker readiness retry for
    the observed Windows shutdown/start race.
  - `IMPLEMENTATION_DECISION-M1-007` serializes bootstrap retries with a
    transaction-scoped advisory lock keyed only by the verified user and client
    operation ID, because no organization row exists to lock before bootstrap.
    The command rechecks the receipt after acquiring the lock.
  - `IMPLEMENTATION_DECISION-M1-008` keeps bootstrap administrative defaults
    server-controlled (`MANUAL`, `ENABLED`, member limit 5 and 1 GiB object
    quota); none is accepted from the client.
  - `IMPLEMENTATION_DECISION-M1-009` writes the close audit and receipt before
    the terminal status update inside the same transaction, so closing access
    cannot suppress its own evidence and any later failure still rolls all rows
    back atomically.
  - `IMPLEMENTATION_DECISION-M2-001` demotes the previous active owner to
    `MANAGER` when `TransferOwnership` atomically promotes the target member,
    preserving exactly one active owner without inventing a fourth role.
  - `IMPLEMENTATION_DECISION-M2-002` keeps Supabase Auth session handling in
    server-only `@supabase/ssr` adapters and exposes neither a browser
    Supabase client nor a product database credential, preserving the BFF/RLS
    boundary.
  - `IMPLEMENTATION_DECISION-M2-003` uses the active-organization cookie only
    as an HTTP-only remembered preference. Every request re-derives access from
    the verified Auth identity and active membership; organization ID and slug
    are never authority.
  - `IMPLEMENTATION_DECISION-M2-004` bounds login attempts in-process to ten
    per address/email over five minutes. This is the smallest V1 control that
    respects the Freeze prohibition on Redis or a separate rate-limit service;
    it does not claim distributed enforcement.
  - `IMPLEMENTATION_DECISION-M2-005` disables only the local Supabase Auth
    stack's automatic migration executor because its provisioning role cannot
    reproduce the repository's separate migration-role DDL. The isolated real
    PostgreSQL migration harness remains the migration source of truth.
- Plan deviations: none.
- Deferred findings: none.
- Plan blockers: none.
- Freeze conflicts: none.
- Residual limitations: this worktree is on detached `HEAD`; this is recorded state, not a blocker, and the user prohibited branch changes.

### M3 review corrections — PASS

- Starting SHA: `b73b4c8db292e3720134cf3a000528c29bdbdd85`; baseline `main`:
  `90fe3e49e30a18326d483e1de51d9acc3a23df94`.
- Scope: E2E SQL JSON result, catalog zero/null money handling and exact formatting,
  client operation keys across M3 Server Actions, list pagination, and only the
  confirmed M3 text/unit/template-config validation divergences.
- Database: forward-only migration `202609210001_m3_review_contract_corrections.sql`.
- Evidence completed on the integrated worktree: build `PASS`; unit 27/27; DB 24/24;
  RLS 32/32; concurrency 17/17; E2E 10/10. Format, format check, lint, typecheck,
  DB reset/migrate/check and `git diff --check` were also run; final post-format
  gate and closure SHA are recorded with the review commit.
- Remote CI: not claimed; no remote execution was inspected for this review commit.
- Implementation closure SHA: `91c1c05a4565f67cb4c21e18889f8003dc6f17f0`.

### M3 targeted idempotency/intake correction — PASS

- Authorization: user-requested minimal corrective work on M3 only.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, version
  `1.1-final`, canonical LF SHA-256
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Starting branch/SHA: `01110100chony/m3-agy-orch` at
  `c026a14af0b4f97ff57de53922b55ea0a6162d67` with a clean worktree.
- Targeted contracts: universal command idempotency; E04/T04 customers;
  E07/T07 service requests; E08/T08 catalog; M3.1-M3.3 acceptance evidence.
- Objective: prove same-operation concurrent replay with two real PostgreSQL
  connections; correct only affected M3 command ordering if reproduced; exclude
  archived customers from intake creation/qualification selectors by reusing the
  active-customer query; rerun applicable M3 gates.
- Defect result: reproduced before the fix. Two controlled runtime connections both
  observed the receipt as absent before the organization lock; the second transaction
  later failed at `command_receipts_operation_uk` instead of returning replay.
- Root cause: the 15 M3 CRM/intake/catalog commands checked the receipt only before
  acquiring the organization lock. They serialized mutations but did not recheck the
  receipt after the winning transaction committed.
- Correction: all 15 affected commands now recheck the same receipt/hash immediately
  after `lock_organization()` and before aggregate reads or mutations. The existing
  initial lookup remains a replay fast path. No lock/helper/schema change was added.
- Intake correction: the shared customer query used by both creation and qualification
  selectors now passes the existing `status: "ACTIVE"` filter. Server-side active-state
  validation remains unchanged.
- Database objects/migrations: none.
- Explicit non-goals: global idempotency refactor, new lock mechanism, autocomplete,
  new pagination, new UI components, or any post-M3 capability.
- Reproduction evidence before correction: targeted M3.1 concurrency run failed 1/5
  with duplicate key `command_receipts_operation_uk` from `recordResult`.
- Local validation on implementation SHA
  `22e26db82920eee5e179fe53d55fb0bed6fa7401`: clean DB reset `PASS`; migrations
  7/7 `PASS`; DB check `PASS` (PostgreSQL 18.6, 11 app tables, 0 public relations);
  format, lint, typecheck and build `PASS`; unit 27/27, DB 24/24, RLS 32/32,
  concurrency 18/18 and Playwright 10/10 `PASS`; `git diff --check` `PASS` before
  the implementation commit.
- Remote CI: not run or inspected; no remote approval is claimed.
- Residual limitations: the concurrent regression exercises `CreateCustomer` as the
  representative M3 command while static review verifies the identical post-lock
  recheck in all 15 affected commands. No provider/production validation was in scope.
- Evidence: `docs/implementation/evidence/M3/integrated-validation.md`.
- Implementation closure SHA: `22e26db82920eee5e179fe53d55fb0bed6fa7401`.
