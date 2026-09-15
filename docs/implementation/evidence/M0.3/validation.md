# M0.3 validation evidence

## Scope and prerequisite

- Prerequisite: M0.2 `PASS` at starting Git SHA `a6b59a6621d2270390033b3229285b6162eb9484`.
- Active scope: reproducible PostgreSQL, empty migration harness, Vitest and
  Playwright, required scripts, CI, isolated fixtures and an opt-in Supabase
  Auth/Storage path.
- Explicitly absent: domain entities/tables/migrations, domain RLS, functional
  product auth, PSP, business flows, deployment and M1 work.
- Database role used by the M0 PostgreSQL checks: `jabotios_test` in database
  `jabotios_test`; this M0-only bootstrap role is not a claim about later
  runtime/migrator role gates.

## Pinned environment

- Node.js `24.14.1`; pnpm `11.19.0`.
- PostgreSQL image `postgres:18.6-alpine3.23`.
- Vitest `5.0.0`; Playwright `1.63.0`; Supabase CLI `2.117.0`.
- Docker client/server `29.7.2`; Docker Compose `v5.5.1`.
- Next.js `16.3.5`; React/React DOM `19.3.0`; TypeScript `6.0.3`.

## Artifacts

- `compose.test.yaml` defines one isolated PostgreSQL service, project name
  `jabotios-m0-test`, a named test-only volume, loopback-only port binding and a
  real `pg_isready` healthcheck.
- `scripts/db/*` resets only that Compose project/volume, proves the migration
  directory has zero SQL files in M0 and checks the actual database identity,
  PostgreSQL version and empty public schema.
- `tests/db/postgres-foundation.test.ts` creates one randomly named fixture
  schema, exercises a real table and removes the schema before exit.
- `tests/unit/*` proves required script inventory, the server-only boundary,
  absence of M0 SQL migrations and absence of browser-exposed environment keys.
- `tests/e2e/foundation.spec.ts` exercises the Next.js page and PWA manifest in
  Chromium.
- `.github/workflows/ci.yml` executes frozen install, static gates, controlled
  unit gate, real PostgreSQL reset/migration/check/tests, scope-aware wrappers,
  production build and Playwright; cleanup runs under `if: always()`.
- `supabase/config.toml` plus `supabase/README.md` provide the explicitly opt-in
  local Auth/Storage path. Deferred local services are disabled/excluded and the
  default M0 CI does not start Supabase.

## Commands and observed results

| Command                                                                                  | Observed result                                                                              |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `docker version --format ...`                                                            | `PASS`; client `29.7.2`, server `29.7.2`                                                     |
| `docker compose --file compose.test.yaml --project-name jabotios-m0-test config --quiet` | `PASS` (exit 0)                                                                              |
| `pnpm db:reset:test` — cycle 1                                                           | `PASS`; isolated project rebuilt from a deleted volume                                       |
| `pnpm db:migrate:test` — cycle 1                                                         | `PASS`; `migrations=0`, `public_relations=0`                                                 |
| `pnpm db:check` — cycle 1                                                                | `PASS`; database/role `jabotios_test`, PostgreSQL `18.6`, zero public relations              |
| `pnpm test:db` — cycle 1                                                                 | `PASS`; 1 file, 2 tests                                                                      |
| `pnpm db:reset:test` — cycle 2                                                           | `PASS`; second rebuild from a deleted volume                                                 |
| `pnpm db:migrate:test` — cycle 2                                                         | `PASS`; `migrations=0`, `public_relations=0`                                                 |
| `pnpm db:check` — cycle 2                                                                | `PASS`; database/role/version/empty schema reproduced                                        |
| `M0_CONTROLLED_FAILURE=1` + `pnpm test:unit`                                             | expected `FAIL`; 1 controlled failure, exit 1                                                |
| `pnpm test:unit` with the control disabled                                               | `PASS`; 2 files, 5 tests                                                                     |
| `pnpm test:rls`                                                                          | `NOT_APPLICABLE`; M0 creates no domain RLS policies                                          |
| `pnpm test:concurrency`                                                                  | `NOT_APPLICABLE`; M0 creates no concurrent domain command                                    |
| `pnpm test:golden`                                                                       | `NOT_APPLICABLE`; M0 implements no finance/analytics contract                                |
| `npx --no-install playwright install chromium`                                           | `PASS`; Chromium/headless shell revision 1243 installed                                      |
| `pnpm test:e2e`                                                                          | `PASS`; 2 Chromium tests against a real Next.js dev server                                   |
| `pnpm install --frozen-lockfile --offline`                                               | `PASS`; lockfile complete from the local store                                               |
| `pnpm peers check`                                                                       | `PASS`; no peer dependency issues                                                            |
| `pnpm format:check`                                                                      | `PASS`                                                                                       |
| `pnpm lint`                                                                              | `PASS`                                                                                       |
| `pnpm typecheck`                                                                         | `PASS`                                                                                       |
| `pnpm build`                                                                             | `PASS`; `/`, `/_not-found`, `/manifest.webmanifest` generated                                |
| `git diff --cached --check`                                                              | initial FAIL exposed four trailing-space lines in M0.1/M0.2 evidence; corrected rerun `PASS` |

The workflow's `controlled_failure` input sets the same
`M0_CONTROLLED_FAILURE` variable used in the observed negative command. The
negative execution returned exit 1 and the subsequent unarmed execution passed,
so the gate cannot silently convert a failing test into success. The full
workflow command sequence was executed locally because the execution authority
forbids push/PR creation; no remote workflow run is claimed.

## Preserved resolved failures and partial evidence

These earlier results are retained rather than overwritten by the final PASS:

- Vitest and Next build initially hit `spawn EPERM` inside the filesystem
  sandbox. The same pinned commands passed outside that sandbox; no test was
  weakened.
- The first Supabase CLI help invocation could not write its user telemetry
  file inside the sandbox. `npx --no-install supabase start --help` then passed
  outside it and confirmed all excluded service identifiers.
- Early `pnpm db:reset:test` attempts failed while Docker Desktop was stopped or
  unable to start. After the environment was repaired, this session independently
  revalidated Docker client/server `29.7.2` before continuing.
- The first PostgreSQL 18.6 container start failed because the legacy mount
  `/var/lib/postgresql/data` is rejected by PostgreSQL 18 images. Container logs
  required `/var/lib/postgresql`; that isolated mount was corrected and two
  clean reset cycles then passed.
- The first Playwright download failed TLS validation and a later attempt timed
  out at 90%. The successful retry used the Windows system CA and a longer
  connection timeout; certificate checks were not disabled.
- `npx --no-install supabase status` parsed the opt-in configuration and returned
  exit 1 because its containers were intentionally not started. Supabase is not
  a default M0 CI service, so this is retained as expected opt-in-path evidence,
  not a simulated PASS.

## Exit assessment

- Empty reset/migration sequence is reproducible across two destructive test-only
  volume rebuilds.
- Fixtures are isolated and removed.
- CI commands execute real gates; missing suites report `NOT_APPLICABLE` rather
  than PASS.
- Controlled negative fails and the subsequent positive suite passes.
- No domain SQL migration, business entity/table, product auth or M1 code exists.
- No open `PLAN_BLOCKER` or `FREEZE_CONFLICT` remains.
- Integrated implementation SHA:
  `696242e618b0e5a50edb25e673d24f2d796f8705`.
