# AGENTS.md — jabotiOS

Experimental amendment: `docs/architecture/AMENDMENT_AI_PILOT_v1.md` activates only
the user-authorized local AI pilot (2026-10-29). Base hashes below are historical
identities; entity/table/RLS/golden/metric counts remain unchanged.

## 1. Purpose and scope

This file governs every agentic coding session in the jabotiOS repository. Place it at the repository root. A nested `AGENTS.md` may add local commands or file conventions, but it must not weaken or contradict this file, the Architecture Freeze, the post-Freeze contracts, or an approved Implementation Plan.

jabotiOS is a Brazilian B2B, multi-tenant, mobile-first vertical SaaS for small field-service businesses and simple textile service/production operations. Its shared business flow is:

```text
customer → service request → quote/revision → accepted work
         → Field job/visits OR Textile production order/operations
         → receivable → payment/allocation → recurrence → analytics
```

The product is intentionally narrow. It helps small teams manage customers, quotes, work, evidence, collections, returns and recurrence. It is not an ERP, accounting suite, industrial PCP/MRP/WMS, marketplace, fintech, native mobile app or AI-first product.

This file defines how agents execute authorized work. It does not itself authorize implementation before an approved Implementation Plan exists.

## 2. Normative source hierarchy

Before planning or editing, locate and read the documents relevant to the active task. Use this precedence:

1. `ARCHITECTURE_FREEZE_v1.md` — normative architecture and product boundaries; SHA-256 `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3`.
2. `02_DOMAIN_DATA_MODEL_DETAILED.md` — entities, lifecycle, commands, invariants and authorization expectations; SHA-256 `f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e`.
3. `03_DATABASE_SCHEMA_AND_RLS.md` — tables, columns, types, keys, RLS, grants, transaction boundaries and enforcement split; SHA-256 `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b`. `CONTRACT_ERRATA_03_04_v1.md`, SHA-256 `4d01c11639985d66f031bd1a72721314c601c0c220aedae1e5eac549595dacd7`, prevalece somente em `ERRATA-03-001`.
4. `04_FINANCIAL_INVARIANTS_AND_GOLDENS.md` — financial truth and independent golden cases; SHA-256 `b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4`. A mesma errata prevalece somente no cross-reference `ERRATA-04-001`.
5. `05_ANALYTICS_METRICS_CONTRACT.md` — metric facts, formulas, grains, dates, cohorts and exclusions; SHA-256 `74b5cc212a768a8936bed9b9e95ee70e2a99c3e0408b3071c62ab192fc6300a4`.
6. `POST_FREEZE_CONTRACT_VALIDATION.md` — current cross-contract readiness summary; SHA-256 `1ea6c39c49c07381301a96f7bdd9e49ecb3b6e0e7a0b75bb283a834b7787baf2`.
7. `06_IMPLEMENTATION_PLAN.md` v1.1-final, SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d` — authoritative for sequencing, task scope, dependencies and acceptance criteria only. It cannot override items 1–6, and M0 requires explicit user authorization.
8. `ARCHITECTURE_CANDIDATE_v1.1.md`, `ARCHITECTURE_CROSS_AUDIT_v1.md`, `PATCH_RESOLUTION_LOG.md` and `TESE_CONGELADA_FIELD_SERVICE_TEXTIL_OS_APUCARANA.md` — rationale and supporting context, in that order.

`01_ARCHITECTURE_DOMAIN_PRE_SKETCH.md` is historical input. It is not an implementation authority and must not reintroduce concepts superseded by the Freeze.

The current Freeze v1 handoff, after the adopted narrow errata, contains 50 persistent entities, 50 proposed tables, 20 primary RLS policy families, 52 financial goldens and 44 metric contracts. `ERRATA-03-001` is the explicit normative post-Freeze correction for public quote acceptance locking; `ERRATA-04-001` changes only one financial cross-reference. A mismatch means the agent may be reading stale or incomplete documents. Resolve document identity before coding. If an explicit amendment supersedes this baseline, update this file and the validation summary together.

If a source is absent, duplicated under ambiguous names or internally inconsistent, do not guess which version is normative. Finish safe read-only inspection, report the exact ambiguity and stop before the affected mutation.

Existing code and tests describe the current implementation; they do not overrule the normative documents. When code conflicts with a frozen contract, classify it as an implementation gap unless the documents themselves contain a real contradiction. Do not edit normative documents in an implementation commit to make existing code appear compliant.

## 3. Authority of classifications

Interpret the Freeze labels literally:

- **FROZEN:** implement exactly. Changing it requires an explicit amendment or ADR with impact analysis.
- **RECOMMENDED:** use the documented default for this implementation. A substitution is allowed only when the approved plan or the user explicitly authorizes it and every frozen boundary remains intact.
- **DEFERRED:** do not scaffold, model or implement it in V1 unless an explicit amendment activates it.
- **REJECTED FOR V1:** do not implement it.

An implementation detail may be chosen locally only when the Freeze and contracts deliberately delegate that detail and both options preserve the same externally visible behavior and invariants. Choose the simplest option that fits the existing repository. Record material physical choices as `IMPLEMENTATION_DECISION-XXX`; this record cannot redefine domain semantics.

Never silently fix a real contradiction in the normative sources. Record:

```text
FREEZE_CONFLICT-XXX
Source and exact passage:
Problem:
Implementation impact:
Smallest amendment required:
Work that can safely continue:
```

Continue unaffected work when it is independent. Do not use a conflict as permission to redesign adjacent areas.

## 4. Frozen architecture guardrails

All implementation must preserve these decisions:

- Modular TypeScript monolith, one application repository and one application deployment.
- Next.js App Router for web/BFF, strict TypeScript and a responsive installable PWA.
- PostgreSQL as the only transactional source of truth.
- Supabase PostgreSQL/Auth/Storage and Vercel hosting as the current implementation defaults.
- Drizzle as typed data access plus explicit SQL where transactions, RLS, views, constraints or performance require it.
- Versioned, forward-only SQL migrations applied by pipeline. Dashboard changes are not source of truth.
- Shared database/shared schema, mandatory `organization_id`, tenant-safe composite foreign keys, RLS and backend authorization.
- Runtime credentials that are not owner, superuser or `BYPASSRLS`; migration credentials are separate.
- Transaction-local SQL context that fails closed when missing, empty or invalid.
- Exactly three V1 product roles: `OWNER`, `MANAGER`, `WORKER`.
- Exactly three authority modes: `USER`, `PUBLIC_CAPABILITY`, `SYSTEM`.
- Field execution as `job → visits`; Textile execution as `production_order → operations → quantity events`.
- Operational finance facts separated into receivable, attempt, canonical payment, allocation, reversal, restoration, correction and commercial adjustment.
- PostgreSQL inbox/outbox with at-least-once processing, claims, leases, bounded retry and reconciliation.
- Analytics derived from operational PostgreSQL with the metric contracts as the semantic source.
- Private object storage with database metadata, explicit attachment foreign keys and independent Storage policies.
- WhatsApp and AI as a future extraction/draft/human-approval layer. They do not write directly to the domain.

Do not introduce microservices, Kubernetes, Kafka, Redis, GraphQL, Elasticsearch, another transactional database, event sourcing, full CQRS, a warehouse, a native app, Supabase Realtime/Queues/Edge Functions, a separate worker platform, complex offline synchronization, custom RBAC, enterprise SSO, automated platform billing, complete expenses/AP, net cash, split/custody, NFS-e, full RRULE, PCP, MRP, BOM, WMS, inventory, capacity planning, lots or serial traceability without a new authorized amendment.

Do not add empty abstractions, packages, tables, adapters, feature flags or interfaces for deferred capabilities “for later.” Add structure when an active plan item uses it.

## 5. Implementation Plan execution contract

Once an Implementation Plan is approved, treat it as an execution ledger. Before the first edit, record its path, version or hash and the starting Git SHA in `IMPLEMENTATION_STATUS.md` or the status file named by the plan.

For each plan item, the coordinating agent must extract:

- step ID and objective;
- normative sections and contract IDs it realizes;
- prerequisites and artifacts expected from earlier steps;
- allowed files or modules;
- database objects and public behavior affected;
- tests and evidence required;
- explicit non-goals;
- completion criteria.

Execute items in dependency order. A later step may start in parallel only when it neither depends on nor edits the interfaces, migrations, types or files of an incomplete earlier step.

Stay inside the active item. Do not perform opportunistic upgrades, dependency replacement, folder reorganization, formatting of unrelated files, broad refactors or “cleanup while here.” Record useful unrelated findings under `DEFERRED_FINDING` and continue the authorized item.

A plan deviation is exceptional. Use `PLAN_BLOCKER-XXX` when the step cannot be completed as written because an expected dependency or repository fact is absent. Use `PLAN_DEVIATION-XXX` only for the smallest implementation adjustment required to meet the same acceptance criteria and normative contracts. Include evidence, changed surface and why no broader change is needed. A deviation cannot alter a frozen decision or activate deferred scope.

Resolve routine reversible details autonomously when the contracts clearly constrain the result. Ask only when different choices would produce materially different product behavior, a real Freeze conflict exists, required credentials/input are missing, or the next operation is destructive or externally irreversible. Complete all safe preparatory work before asking.

## 6. Standard work loop for every plan item

### 6.1 Preflight

1. Read the repository-root and applicable nested `AGENTS.md` files.
2. Read the active plan item and its referenced normative sections.
3. Inspect `git status`, current branch/worktree, recent relevant history and existing implementation.
4. Preserve user changes. Never reset, overwrite or reformat unrelated work.
5. Identify the smallest coherent change and its verification boundary.
6. Confirm that no deferred/rejected capability is being pulled in transitively.
7. Update the status ledger to `IN_PROGRESS` with starting SHA and targeted contracts.

If current framework/provider behavior must be verified, use the repository’s pinned versions and official primary documentation. Record the compatibility evidence. External documentation may reveal a `FREEZE_CONFLICT`; it cannot silently authorize a stack replacement or scope expansion.

### 6.2 Implement

1. Work from schema/domain contracts toward application behavior: database guarantees, domain command/transaction, authorized query/read model, then UI or transport needed by the active slice.
2. Use named commands for state transitions. Do not expose generic `PATCH status` or generic repository writes for critical aggregates.
3. Keep provider SDKs, HTTP payloads and framework objects at adapters. Domain commands receive normalized typed values.
4. Put business truth in typed columns and facts. JSONB is limited to external payload, versioned configuration, optional metadata and custom fields without central invariant or metric meaning.
5. Write audit, command receipt and required outbox row in the same transaction as the protected domain change.
6. Keep network calls, email, PSP, file processing and PDF generation outside long database transactions.
7. Add only tests needed to prove the contract and remaining risk of the active item.

### 6.3 Review before validation

Inspect the diff as a reviewer:

- Does every new table or relation exist in the domain contract?
- Does every tenant-owned relation use the same tenant in the database?
- Are states reachable only by named commands and valid transitions?
- Are historical facts and snapshots preserved?
- Can retry, concurrency, stale versions or duplicate delivery create a second effect?
- Can `WORKER`, public capability or system processing see or mutate more than allowed?
- Can a join multiply money, opportunities or textile quantities?
- Did any deferred feature enter through a dependency, enum, table or UI promise?

### 6.4 Validate

Run the narrowest meaningful checks first. Then run the repository gates required by the plan and package scripts: formatting/check, lint, typecheck, relevant unit/integration tests, migration validation and production build when the changed surface affects it. Do not invent command names; inspect the repository scripts.

Use real PostgreSQL behavior for database invariants. Mock-only tests cannot prove constraints, RLS, locks, isolation, query grain or migration behavior. Use the actual runtime SQL roles and pooling mode for tenancy gates.

### 6.5 Close

An item is complete only when:

- implementation and migrations match every referenced contract;
- required tests pass and expected failures are asserted;
- no unrelated diff remains;
- documentation/evidence requested by the plan is updated;
- `git diff --check` is clean;
- status ledger records final SHA, changed files, commands/results and residual limitations;
- no unrecorded TODO, skipped invariant or silent fallback remains.

Commit atomically with the plan step ID and outcome. Do not push, merge, deploy, tag, rotate secrets or mutate production unless the user has authorized that action. Authorization already given in the session must not be requested again.

## 7. Domain and data rules

Use opaque UUID primary keys. Human numbers such as `OS-2026-0042` are tenant-scoped alternate keys, never authority or primary keys. Every tenant-owned parent exposes `(organization_id, id)` and every tenant-owned child references that composite key. Do not accept `organization_id` from an external payload as authority.

Timestamps are `timestamptz` in UTC; civil rules use the organization’s IANA timezone. Dates, periods and cutoffs must follow the relevant contract. Money is `BIGINT` minor units in PostgreSQL and decimal string/`bigint` through TypeScript boundaries. Never use floating point for money, fee, allocation, rateable amount or financial metric. V1 currency is BRL and remains explicit.

Quantities preserve unit and configured scale. Do not silently round invalid input. Quote line totals use the single `HALF_UP` rule from the domain contract. Allocation or rate distribution uses the documented integer/remainder algorithm; parts must sum exactly to the original.

Immutable facts are inserted and compensated by a new fact. Do not edit/delete a payment, reversal, restoration, allocation, adjustment, quantity event, audit event, external reference or command receipt to simulate correction. Mutable aggregates use optimistic version checks. A stale expected version fails without last-write-wins.

Do not use cascade deletion for domain history. Anonymization, retention, raw-payload purge and object deletion must follow approved retention policy, legal hold and audit requirements. Financial facts, issued snapshots and minimal dedupe identity survive ordinary customer deletion/archive.

## 8. Tenancy, authorization and RLS

The browser is an interface, not a domain database client. Business queries and mutations go through the BFF/application service. Each protected transaction must:

1. validate the actual session, capability or system credential;
2. derive organization from a trusted membership, capability, integration account or claimed durable row;
3. start one transaction on one connection/handle;
4. set the complete transaction-local context;
5. execute every query and mutation on that same handle;
6. commit or roll back the whole command.

No context means no rows. Never add a fallback to all tenants, a permanent tenant claim trusted from the client or a generic impersonation helper. A service/admin key is not the normal domain data layer.

Every Server Action and Route Handler authenticates and authorizes its own request. UI visibility, middleware navigation checks and possession of an aggregate ID are not authorization. Supabase Auth establishes identity; active membership, role, assignment and aggregate state establish domain permission.

RLS uses distinct `USING` and `WITH CHECK` predicates. Enable and force RLS as defined in the schema contract. Tenant-facing views use `security_invoker`. Security-definer helpers must be narrow, use qualified names and safe `search_path`, revoke execution from `PUBLIC`, avoid dynamic SQL and grant only the required role.

Product authorization remains:

- `OWNER`: settings, members, integrations, finance and all operations; the only role that transfers ownership.
- `MANAGER`: CRM, catalog, quotes, schedule, execution, recurrence and operational finance; no ownership or provider secrets.
- `WORKER`: assigned jobs, visits or textile operations; minimum customer context, checklist, notes, material quantities and authorized attachments; no broad finance or cost fields.

System operations use an explicit allowlist and the current claim/account. Public capability binds one high-entropy hashed token to one tenant, revision, action, expiration and revocation state. Neither mode accepts arbitrary IDs as proof of access.

Every new tenant table or policy requires isolation tests covering at least: tenant A versus B; missing/empty/invalid context; membership suspension; altered organization/ID/slug; cross-tenant FK; reused pool connection; rollback/savepoint; applicable `WORKER` assignment scope; public capability scope; system tenant derivation; and view/function access. A test using owner/service-role credentials does not prove RLS.

Storage authorization is independent of the Drizzle transaction context. Storage policies must verify the current JWT identity, database metadata, object state, explicit attachment, role/assignment and visibility for each `INSERT`, `SELECT`, `UPDATE` and `DELETE`. Path prefix alone never authorizes. `READY` bytes are sealed; replacement creates a new object and audited link. Public quote access never exposes financial receipts.

## 9. Quotes and conversion

A `quote_series` is one commercial opportunity. Revisions do not create additional opportunities. A quote is editable only in `DRAFT`; sending it seals items, values, terms, customer snapshot, template version, presented snapshot and hash. A new sent revision makes earlier revisions ineligible for new acceptance.

Acceptance locks the series and validates current eligibility, expiration and absence of a previous acceptance in the same transaction. It preserves the exact presented snapshot and issued PDF. One accepted revision converts at most once to exactly one execution destination: Field or Textile. Retry returns the existing destination. Later commercial additions create a new explicit commitment; they do not rewrite the accepted revision.

## 10. Field execution

Keep `job` separate from `visit`. A job may have zero visits only during preparation or under the explicit audited no-visit exception defined by the contracts. Starting and completing work use commands; a completed/no-show visit does not automatically complete the job.

Job completion requires acknowledged operational delivery, every relevant visit closed, required checklist complete and required evidence `READY`. `NO_SHOW` closes the visit without service performed. A completed job is not reopened in V1. A technical return or warranty creates a new job linked to the previous job and does not automatically create a receivable.

Material usage is operational history. It does not create inventory, accounts payable or accounting cost. `WORKER` cannot read/write optional cost fields. Template changes do not rewrite instantiated checklists.

## 11. Textile execution

Conservation is per production item and unit. Operations are linear and apply in a unique sequence. The next required operation does not start before the previous one is closed. V1 has no partial transfer between operations.

`GOOD` is output of one operation and must never be summed across operations as final production. Final good/ready derives from the last applicable operation, final losses and deliveries. `REWORK_OPEN`, `REWORK_RESOLVE` and `REWORK_PASS` have distinct meanings; a pass measures effort and creates no unit. `SKIPPED` requires authorized reason and explicit `BYPASS_NO_OUTPUT`; it creates no good quantity.

Quantity events are positive append-only facts. Compensation references an original event and cannot exceed its correctable balance or invalidate downstream consumption/delivery. Partial delivery stays open. `DELIVERED` requires delivered quantity equal to the currently agreed quantity for every item, including explicit audited scope reductions. Do not add BOM, inventory, work centers, capacity, graph routing, lots or industrial costing.

## 12. Financial implementation rules

Preserve the exact model:

```text
G = confirmed gross principal
R = effective reversals − valid restorations
A = Σ(allocation − allocation reversal)
U = G − R − A ≥ 0

O = P + D − C − W − Ar ≥ 0
```

`O` is presented with the contract’s clamp only after the command has proved that the unclamped result is non-negative. A clamp must never hide over-allocation or excessive adjustment.

For a new effective reversal `r`, explicitly selected allocation removal `x` must satisfy, using the state immediately before the operation:

```text
max(0, r − U) ≤ x ≤ min(r, A)
```

The reversal and related allocation reversals are atomic. Restoration references one prior reversal, cannot exceed its remaining restorable amount, reduces `R`, increases `U` and never recreates an old allocation. Reallocation requires a new allocation fact.

Use the single `L-FIN` protocol from the schema contract for every allocation, reversal, restoration, correction, write-off, cancellation, commercial adjustment and reconciliation. Acquire the organization financial root first, then accounts, payments, receivables and origin facts in deterministic order through the documented narrow locking helpers. Re-read and revalidate every sum after locks. Never call a provider while holding these locks.

Payment event identity and economic payment identity are different. An external payment is canonical by environment + provider + account + external resource/transaction. Webhook event ID only deduplicates delivery. Different events can describe the same payment. Manual and PSP records are not merged by customer, date and value; an ambiguous match creates a reconciliation case and does not increase received.

Manual registration is the first usable path and must remain functional without a PSP. When an automatic PSP adapter is activated, V1 uses one validated provider integration and each organization receives through its own approved account/arrangement. jabotiOS does not receive, hold or split tenant funds. Operational finance remains separate from the jabotiOS platform-access/plan state, which is administered manually in V1.

Confirmation, settlement, known fee, pending dispute, effective reversal and restoration are distinct facts. A pending dispute is not a reversal. A fee does not reduce gross principal or reopen a receivable. A late payment after an expired attempt is still recorded and reconciled when authoritative evidence confirms it.

Correction without real money uses the documented correction facts. It must not create a fake PSP refund, reversal or second payment. Write-off and commercial cancellation reduce an obligation and never count as received.

Financial completion requires all 52 independent goldens in `04_FINANCIAL_INVARIANTS_AND_GOLDENS.md`, including invalid alternatives and concurrency. A plan item implementing a subset runs its applicable goldens; the financial milestone cannot pass until the complete suite passes against the real transaction layer.

## 13. Async, webhooks and external effects

Persist a verified webhook in `webhook_inbox` before returning success. Resolve tenant from the authenticated integration account. Processing uses current claim token/generation and lease. Applying the local fact and marking inbox processed happen in one local transaction. A stale claimant writes no domain fact.

Outbox messages are persisted in the same transaction as the domain change. Claims are short transactions using `FOR UPDATE SKIP LOCKED`; external work occurs after releasing claim locks. Finalization succeeds only for the current token/generation. Retry preserves the original idempotency key and follows bounded backoff. Unknown external result moves to reconciliation; do not resend a financial effect blindly.

Exactly-once across networks is not promised. Local idempotency, canonical identity and reconciliation protect domain truth. Do not add a broker, Redis lock or separate queue as a local convenience.

## 14. Analytics

Implement every metric from its contract: fact source, formula, date, timezone, period/snapshot, cohort/denominator, included/excluded states, correction behavior, cancellation behavior and golden example. Do not derive business meaning from UI labels or convenient statuses.

Flow over a period is different from balance at a cutoff. Use the organization IANA timezone for civil boundaries and half-open periods. Use the documented knowledge cutoff where applicable. A zero denominator yields `NULL`/“sem base,” not 0% or 100%.

Prevent N:N multiplication before joins:

- one balance row per payment and one per receivable;
- independent pre-aggregation of allocations, reversals, restorations and adjustments;
- one row per quote series for commercial opportunities;
- distinct `(visit, membership)` for workload;
- item + unit + operation grain for Textile, selecting the last applicable operation for final quantities;
- canonical payment as received source; allocations only distribute attribution.

Do not implement complete net cash. “Received net of known fees” is available only with explicit fee coverage; unknown fee is not proven zero. Write-off is separate from received. Cancelling a job/order does not erase financial facts.

The analytics milestone requires all 44 metric contracts and their golden examples. Queries and views run under the same RLS/authorization boundaries as operational data. A materialized view, warehouse or broad aggregate cache is not an implementation shortcut for V1.

## 15. Testing and evidence gates

Tests should prove contracts, not mirror implementation lines. Each milestone selects the relevant layers below; mandatory gates cannot be waived by a passing UI test.

### Foundation gate

- clean migration from an empty database and upgrade from the previous committed schema;
- expected PK/FK/unique/check/immutability failures;
- FORCE RLS and grants with actual runtime, helper and migration roles;
- tenant A/B, missing context, pool reuse, membership revocation and assignment scope;
- Storage policy tests for each operation and sealed `READY` object;
- no browser/service-role path that bypasses the BFF/domain command.

### Domain gate

- allowed and forbidden state transitions;
- optimistic concurrency and command idempotency hash mismatch;
- quote snapshot/acceptance/conversion uniqueness;
- Field completion/no-show/return behavior;
- Textile conservation, correction, skip, partial delivery and final output.

### Finance gate

- all applicable financial goldens with exact rows and balances;
- two real concurrent connections for allocation/reversal/write-off races;
- duplicate/out-of-order webhook, stale claim and manual/PSP reconciliation;
- no partial fact/audit/receipt/outbox after rollback;
- exact minor-unit transport through API, job, database and UI boundary.

### Analytics gate

- metric goldens at half-open date boundaries and timezone rollover;
- payment/reversal/correction and fee-coverage cases;
- quote revisions do not multiply opportunities;
- N:N fixtures do not multiply money, workload or production;
- Textile final output does not sum good across operations.

### Release evidence

Record commands, tool/runtime versions relevant to reproducibility, database role used, migration version, test counts, failures resolved and final Git SHA. Do not paste secrets, full provider payloads, personal data or unstable signed URLs into evidence.

## 16. Code and migration discipline

- Follow the repository’s formatter, linter, package manager and lockfile. Do not replace them because another tool is preferred.
- Keep TypeScript strict. Validate untrusted input at the boundary and convert to domain types once. Do not use `any`, unsafe casts or non-null assertions to bypass a contract.
- Keep application services explicit. Repository helpers do not choose tenant, role, state transition or financial amount.
- Use parameterized queries. No dynamic table names/SQL in authorization helpers.
- Do not catch and convert invariant failures into success, default values or empty lists.
- Emit stable domain error codes without leaking whether a cross-tenant ID exists.
- Keep migrations deterministic and forward-only. Use expand/backfill/validate/contract for destructive shape changes when an authorized plan requires them.
- Never modify an applied migration to change history. Add a new migration.
- Never weaken a constraint/RLS policy merely to make a test pass. Fix the command, fixture or contract conflict.
- Avoid dependency additions for behavior available in the existing stack. Any new production dependency needs a concrete active-plan use, maintenance check and recorded reason.
- Generated files must be changed through their generator. Do not hand-edit generated output.

## 17. Agentic delegation model

Delegation is a way to obtain independent evidence and bounded implementation throughput. It does not create architecture authority. Use it when the active plan item is large enough to split by independent ownership or benefits from adversarial review. Keep small, tightly coupled changes with one agent.

Recommended topology:

```text
Principal / Coordinator
├── Scout (read-only repository and contract map)
├── Implementer (single writer for one bounded plan item)
├── Specialist reviewer (read-only: domain, RLS, finance or analytics)
└── Verifier (independent commands and acceptance evidence)
```

Default to one coordinator plus at most three concurrent agents. More parallelism usually increases merge risk in a monolith. Agents are temporary roles; they must not become services, packages or permanent organizational boundaries in the code.

### Coordinator responsibilities

- own the plan/status ledger and source hierarchy;
- create the dependency graph and assign one bounded result per agent;
- define file ownership and prevent overlapping writes;
- integrate in dependency order and resolve ordinary implementation conflicts;
- ensure every handoff cites contracts and evidence;
- be the only agent that marks a plan item complete;
- escalate actual Freeze conflicts and externally irreversible actions.

### Delegation packet

Every delegated task must include:

```text
Task/plan step:
Starting branch and SHA:
Normative sections/IDs:
Objective and acceptance criteria:
Files or module allowed:
Files/interfaces read-only:
Explicit non-goals:
Required tests/evidence:
Expected handoff format:
```

“Review the project” or “implement finance” is too broad. Prefer tasks such as “review migration X against T23–T33 and FIN-01…FIN-11 without editing,” or “implement command Y and tests FG-014/015 within the listed files.”

### Single-writer rule

Only one agent edits a file or tightly coupled interface at a time. Use separate Git worktrees/branches for independent implementation tasks. Do not run two agents concurrently on the same migration chain, shared domain types, lock helpers, RLS helper functions, package lockfile or generated schema.

Parallelize safely:

- read-only repository inspection and contract mapping;
- independent adversarial reviews of an already stable diff;
- disjoint UI slices after command/DTO interfaces are committed;
- independent test-fixture authoring only when fixtures and interfaces are already frozen;
- documentation/evidence that does not modify the same file.

Keep sequential:

- schema migration → generated/typed schema → repository/domain command;
- RLS helpers → policies → isolation tests;
- financial lock protocol → financial writers → concurrency goldens;
- metric views → API/read model → dashboard;
- any tasks sharing a lockfile or public type.

### Specialist reviews

Use reviewers as read-only by default:

- **Domain reviewer:** state machines, snapshots, conversions and Field/Textile scope.
- **Tenancy/RLS reviewer:** grants, FORCE RLS, context, helper privilege, Storage and assignment scope.
- **Finance reviewer:** G/R/A/U, O, locks, identity, corrections and goldens.
- **Analytics reviewer:** grains, dates, cohorts, reversals and double counting.
- **Operations reviewer:** migrations, async claims, retry, observability, restore implications and deployment gates.

A reviewer reports findings with severity, contract reference, failing scenario and smallest correction. It does not redesign the subsystem or directly edit the implementer’s branch unless the coordinator assigns a separate fix task.

### Handoff from every agent

```text
STATUS: PASS | PARTIAL | BLOCKED
PLAN STEP:
BASE SHA / FINAL SHA:
CONTRACTS SATISFIED:
FILES CHANGED:
MIGRATIONS/DB OBJECTS:
TESTS RUN AND RESULTS:
NEGATIVE CASES PROVED:
UNRESOLVED FINDINGS:
FREEZE_CONFLICTS:
SAFE NEXT ACTION:
```

No agent may claim `PASS` because code was written. `PASS` requires the task’s acceptance evidence. `PARTIAL` must name exactly what remains. `BLOCKED` must identify the missing fact or conflict and include all safe work already completed.

### Integration protocol

1. Rebase or merge only after the delegated task has a clean diff and handoff.
2. Integrate prerequisite branches before dependents.
3. Re-run tests at the combined state; agent-local passes are not final evidence.
4. Re-run cross-contract checks when schema, public domain types, finance facts or metric views change.
5. Record integrated commit SHA in the status ledger.
6. Delete worktrees/branches only after evidence and commits are retained and no user work is present.

If delegation tools are unavailable, execute the same roles sequentially: scout, implement, adversarial review, verify. Do not collapse independent review into an unexamined self-approval.

## 18. Reporting style

Progress updates should state what was learned, what changed, the contract being realized and the next risk being tested. Final reports lead with the outcome and include branch/SHA, changed behavior, migrations, validation results and material limitations.

Do not report aspirational behavior as implemented. Distinguish:

- documented contract;
- code implemented;
- automated test passed;
- real database/RLS/pooler verified;
- provider sandbox verified;
- production gate passed.

Avoid dumping routine command output. Preserve complete logs as artifacts only when the plan requires them; summarize the evidence a reviewer needs.

## 19. Final prohibition and completion rule

An agent must not broaden jabotiOS to make implementation easier, replace frozen primitives with generic CRUD, convert financial facts into mutable statuses, treat RLS as a tenant filter supplied by the client, or claim analytics correctness from plausible-looking dashboards.

The correct implementation is the smallest one that satisfies the approved plan and all applicable frozen contracts, with direct evidence for the risks changed by that step.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
