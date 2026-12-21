# CLOUD_STABILIZATION_PLAN v1.0 — 2026-11-18

## Authority, base, and boundaries

User authorization: the 2026-11-18 request and attached migration brief. Base:
`origin/main` at `42b287c3080a05da6be0b55348ac32386b99bbeb`, branch
`codex/cloud-stabilization`. The approved implementation plan is
`docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, LF SHA-256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
The Architecture Freeze, domain/schema/RLS/finance/analytics contracts, narrow
errata, and local AI pilot amendment retain their precedence. The post-Freeze
validation summary was amended for the local AI pilot; its AGENTS.md hash is a
historical baseline identity.

Scope: fix the theme warning and demonstrated connection failures; create and
validate a **synthetic homologation** project in the user's `jabotios` Supabase
organization; prepare and use versioned migrations; deploy the existing Next.js
application to Vercel if access and project cost permit; verify actual hosted
flows. No real data migration, deletion of any existing database/volume, production
cutover, paid-resource purchase, PSP activation, or hosted AI pilot without the
specific gate below. Do not merge `codex/vis-pilot`.

Each step records commands, revision, environment, pass/fail, artifacts and
remaining limitations in `IMPLEMENTATION_STATUS.md`. Secrets and personal data do
not enter Git or evidence. Run destructive reset tests only on a newly isolated,
identified test environment. One coordinator owns the ledger and writes; read-only
scouts may inspect disjoint areas. Preserve unrelated work.

## Steps and dependency order

### CLOUD-00 — Preflight and baseline

- Normative targets: AGENTS.md §§2, 5, 6, 15–17; implementation plan §§6–9, M17.
- Prerequisites: user authorization; current main and clean worktree confirmed.
- Allowed files: this plan and `IMPLEMENTATION_STATUS.md`; read-only elsewhere.
- Objects/behavior: none. Verify document identities, installed versions, relevant
  scripts, provider/ports, accesses and current errors. Identify exact Cloud cost
  and resource choices before provisioning.
- Evidence: Git SHA/branch/status, contract identities, local environment inventory
  without values, official Next/Supabase/Vercel compatibility references.
- Non-goals: no service/data mutation. Complete when the active revision and safe
  validation boundary are recorded.

### CLOUD-01 — Theme bootstrap

- Normative targets: Freeze Next.js App Router/PWA; existing Forest theme contract.
- Prerequisite: CLOUD-00. Allowed files: `src/app/layout.tsx`, existing theme
  component and focused theme test files if needed.
- Objects/behavior: no database objects; preserve early initial theme, persisted
  preference, system preference, hydration and accessible control.
- Evidence: installed Next 16.4.6 guidance, focused browser regression with no
  React script/hydration warning, format/lint/typecheck/build.
- Non-goals: no visual redesign, package upgrade or theme removal. Complete when
  the warning is absent and first-load behavior is verified.

### CLOUD-02 — PostgreSQL connection and page stability

- Normative targets: schema/RLS contract transaction-local same-handle context;
  AGENTS.md §§8, 15; plan M1.2 and M17.2.
- Prerequisite: CLOUD-00. Allowed files: DB pool/context, Field page/read queries,
  narrow server error UI and associated focused tests/evidence only.
- Objects/behavior: no new table or role. Measure pool wait/acquisition and
  operation duration without secrets/PII; inspect active/idle sessions, blocking,
  slow queries and duplicated pools. Reduce demonstrated query amplification;
  preserve transaction, RLS, idempotency and explicit outage error behavior.
- Evidence: before/after measurements, two-tenant and pooled connection checks,
  concurrent tabs/visits, interruption/recovery and narrow test gates. No generic
  write retry. Complete when the proven failure path is corrected and remaining
  infrastructure limits are stated.

### CLOUD-03 — Hosted migration and operations path

- Normative targets: Freeze PostgreSQL/Supabase/Vercel/forward-only migrations;
  schema/RLS contract roles, grants, FORCE RLS and Storage; plan M4, M5.2, M17.
- Prerequisite: CLOUD-00; deploy uses CLOUD-01/02 revisions. Allowed files:
  `scripts/db/` hosted migration tooling, deployment runbook, narrow config and
  tests; new forward-only SQL only if a verified hosted incompatibility requires
  it. Existing applied migrations are immutable.
- Objects/behavior: the existing 63 migrations, custom runtime roles, private
  bucket/policies and outbox wake-up. Prove hosted privilege compatibility on an
  empty homologation project before replay; separate migrator from USER, SYSTEM
  and PUBLIC_CAPABILITY. Choose and verify the pooler mode with transaction-local
  context. Document backup, restore and deploy/rollback procedure.
- Evidence: empty replay and upgrade path, real role/RLS/Storage tests, schema
  inventory and command logs with no secrets. Complete when migrations are
  reproducible and the hosted database passes its gates.

### CLOUD-04 — Supabase homologation provisioning

- Normative targets: Freeze recommended São Paulo Supabase; AGENTS.md §§8, 15.
- Prerequisite: CLOUD-00 and cost/access check. Allowed changes: external new
  homologation project and private ignored local credentials; ledger/runbook.
- Objects/behavior: project in `jabotios` organization, available Americas region
  accepted by the user (actual allocation `us-west-2`), Auth, private Storage and
  restricted runtime URLs. Use synthetic accounts/data only. Save the
  database password encrypted or in a credential store, never in Git/reports.
- Evidence: project reference/region/plan, role catalog, migration history,
  Auth/Storage configuration, test account access. Complete only after hosted
  checks; creation alone is not migration completion.

### CLOUD-05 — Vercel homologation and service wiring

- Normative targets: Freeze one deployment; plan M4 outbox and M17 release.
- Prerequisites: CLOUD-01–04. Allowed changes: Vercel project/environment and
  minimal app/config fixes, runbook and ledger.
- Objects/behavior: deploy one Next.js application; set server-only database,
  Auth, Storage, cron and invitation SMTP secrets in the correct environment;
  configure site/redirect URLs and synthetic invitation delivery. Do not expose
  admin or service credentials to browser code.
- Evidence: deployed revision/URL, cron authorization and run result, invited
  synthetic user, TLS/cookie/redirect test, platform logs without secrets.
- Non-goals: no production alias or real customer data. Complete after core
  hosted flows are verified, not when only login loads.

### CLOUD-06 — Hosted acceptance and AI decision

- Normative targets: plan M17.1–M17.3; AI pilot amendment (local only).
- Prerequisites: CLOUD-03–05 for hosted tests. Allowed files: focused fixes,
  tests, evidence, ledger; separate proposed normative amendment for hosted AI.
- Evidence: relevant format/lint/typecheck/build, unit/DB/RLS/concurrency/goldens/
  Storage, two-tenant role isolation, Auth, quote/Field/Textile/finance/analytics,
  theme and desktop/mobile flow, outbox and recovery. State each environment and
  SHA. Test only with synthetic data.
- Hosted AI requires an impact analysis and new explicit amendment addressing
  human-approved writes, secrecy, usage limits, observability, retention and
  transfer. The current production block remains until authorized. Do not claim
  hosted copilot acceptance on local evidence.
- Complete with a concrete homologation verdict, cost/dependency list, restore
  evidence and exact remaining gates. Production cutover requires separate approval.

## Closure

Review each scoped diff, run `git diff --check`, commit atomically by CLOUD step,
push and open a PR as authorized. Record SHA, commands/results, migrations, URLs,
synthetic test account location, residual risks and production approval boundary.
