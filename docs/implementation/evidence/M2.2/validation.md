# M2.2 validation evidence

## Preflight

- Status: `IN_PROGRESS`.
- Starting Git SHA: `a7d57a50e4801982042104d1e1e16dfa33fe8585`.
- Prerequisite: M2.1 `PASS` at the starting SHA.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, version
  `1.1-final`, canonical LF SHA-256
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Active contracts: Freeze sections 6, 8 and 16; 02 E01-E03; 03 T01-T03,
  USER authority/bootstrap and ACCESS-01/ACCESS-02; plan step M2.2.
- Objective: implement login/callback/logout, `MyOrganizations`, explicit
  organization choice/switching, and minimal authenticated shell/settings.
- Changed behavior must prove: every action/handler revalidates the Supabase
  session and active membership; client slug/ID grants no authority; private
  responses are not publicly cached; callback redirects remain internal;
  logout and organization changes clear locally namespaced data.
- Expected exit evidence: transport/unit plus Playwright zero/one/multiple
  organization cases, suspended membership, slug spoof, CSRF/open redirect
  handling and logout cleanup.
- Allowed surface: auth/BFF adapters, pool construction, M2 application routes,
  shell/settings UI, environment/package configuration, tests and this ledger.
- Non-goals: M3 CRM/catalog entities or UI; invitation delivery; public quote
  capability; custom RBAC; enterprise SSO; browser domain-database access.

## Validation results

- Status: `PASS`.
- Implementation: server-only `@supabase/ssr` cookie clients; verified Auth
  session on every action/page; explicit membership-derived organization
  selection; HTTP-only organization preference; minimal authenticated shell and
  owner-only settings; same-origin action guard; internal-only redirects;
  private/no-store protected responses; bounded login attempts; client-scope
  cleanup on logout and organization change.
- Runtime boundary: the browser receives neither Supabase configuration nor a
  database credential. Product data is read only by the BFF through
  `app_user_runtime` transactions whose organization and user context is set
  locally and revalidated by RLS.
- Database/runtime commands: `pnpm db:reset:test` `PASS`; `pnpm
  db:migrate:test` `PASS` (4 migrations); `pnpm db:check` `PASS` (PostgreSQL
  18.6, `app_tables=6`, `public_relations=0`); `pnpm test:db` `PASS` (12/12);
  `pnpm test:rls` `PASS` (13/13); `pnpm test:concurrency` `PASS` (8/8).
- Transport/product commands: `pnpm format:check` `PASS`; `pnpm lint`
  `PASS`; `pnpm typecheck` `PASS`; `pnpm test:unit` `PASS` (10/10); `pnpm
  build` `PASS`; `pnpm test:e2e` `PASS` (9/9, real local Supabase Auth plus
  isolated real PostgreSQL runtime role).
- Playwright coverage: public entry/manifest; zero, one and multiple active
  organizations; organization switching; owner settings and manager denial;
  suspended membership; cross-tenant slug spoof; logout local data cleanup;
  external callback redirect rejection.
- Resolved harness issues: the local Supabase migration executor cannot apply
  the repository's intentionally privileged role DDL, so `[db.migrations]` is
  disabled only for the Auth test stack while the same migration chain is
  always applied to the isolated PostgreSQL test database. On Windows/Node 24,
  spawning `pnpm.cmd` returned `EINVAL`; the wrapper invokes the pinned local
  Supabase and Playwright Node entry points instead. The first development
  compilation occasionally exceeded Playwright's default five-second
  navigation assertion; assertions retain their exact destination and now
  allow 15 seconds for that initial compilation.
- Non-blocking observation: immediately after the Auth test stack stops, its
  auxiliary `psql` shutdown can emit a socket-close message even though the
  test database reset reports `PASS`; the next clean migration and every
  database suite completed successfully.
- Freeze conflicts: none. Scope leakage: none; no M3 entity, migration,
  endpoint or UI was introduced.
