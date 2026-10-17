# M6.2 — conversion, visits and mobile agenda

Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
canonical hash `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Starting detached SHA: `891c4d217b27305fe03b7dd40ea2f8ffb32d3dea`.
Contracts: 02 E07/E12–16, 03 conversion XOR/write-once, FIELD/ASSIGN/OBJECT/LINK.
Three forward migrations007–009;24 migrations,27 application tables.

Implemented accepted quote/request → one Field job; receipt-compatible legacy
SERIES conversion; immutable accepted snapshot/PDF and bounded operational scope.
Named job start/hold and visit reschedule/start/complete/no-show/cancel commands.
An assigned worker cannot start a job, access a sibling visit, or control another
uploader's pending reservation. Every BFF action validates identity, origin,
membership and organization. Calendar uses civil timezone boundaries and half-open
overlap. Mobile forms preserve an existing operational note when omitted.

Decisions:

- `IMPLEMENTATION_DECISION-FIELD-004`: accepted scope beyond the job's10000-character
  operational description uses an explicit bounded summary; original complete
  accepted snapshot and PDF remain unchanged. Management may provide operational
  instructions. Prices never enter the worker DTO.
- `PLAN_DEVIATION-M6-E2E-001`: browser fixtures now colocate application schemas,
  real Auth and independent Storage policies in a validated disposable local
  jabotios provider project. The previous split databases could not prove JWT
  Storage authorization for UI uploads. No production architecture changed.
  Wrong project/container is rejected before reset or provider mutation; two unit
  negatives prove that boundary. Repeated reset removes only four own Storage
  policies and three own application schemas. An opt-in retains the local stack.

Verification: unit50, DB40, RLS65, concurrency75, browser14 cases. All final runs
passed with no skips. Full browser14 passed before the final pending-ownership
policy; affected Field mobile flow passed again afterward. Actual Storage7 from
M6.1 remains prior evidence; M6.3 extends that provider gate. Format/lint/typecheck,
production build and whitespace checks pass. Populated upgrade preserves every
old column in all19 pre-Field tables. No normative documents changed.

The initial concurrency run had one inherited quote fixture CLAIM_MISSING; a
serial full reexecution passed75/75. Browser diagnostics fixed ambiguous test
locator and waiting for the actual completed state before checking SQL; no domain
precondition was weakened. A repeated provider reset exposed residual deny-only
Storage policies, fixed by explicit fixture cleanup. Independent review found
pending-upload ownership; forward migration009 and actual-runtime RLS regression
prove another uploader remains PENDING while a worker rejects only their own.

Node24.14.1, pnpm11.19.0, Next16.3.5, Vitest5.0.0, Playwright1.63.0,
PostgreSQL18.6 and SupabaseCLI2.117.0. Standalone PostgreSQL54331 and isolated
provider55321/55322; app_user_runtime/app_public_runtime/app_system_runtime for
domain assertions, administrator only schema/synthetic fixture setup. Mobile
390×844 screenshot visually inspected; no horizontal overflow. Local preview
uses3100, synthetic owner one@example.test and worker@example.test, password
JabotiOS-test-2026. No remote push, deployment, production mutation or finance.

Inherited release dependency advisory M5-SEC-001 remains; production pooling,
deployment and provider operations are later gates. Final SHA recorded in the
next step preflight after the atomic M6.2 commit.
