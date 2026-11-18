# M5.1 — quote foundation validation

Plan v1.1-final, canonical SHA256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`; starting SHA `d362860e0b602c57b8b9b272133c86a8df94d7ce`; branch `codex/m5-commercial-quotes`.

## Scope and contracts

Freeze §7 quotes/service request;02 E07/E09–E12/E48;03 T09–T12/T48,T07/T43 extensions, reinforced same-series links, minimum revision cardinality, SALES/QUOTE/ACCEPT/CAP;Errata03-001 revocation coordination. M3.2/M4 prerequisites PASS.

Migration `202610160003_m5_1_quote_foundation.sql` adds exactly five tables (prefix17), tenant/composite FKs, sent uniqueness, DRAFT-only mutations, numeric row guarantees and deferred minimum1 revision. T07 only gains series conversion; T43 gains capability/public actor/provenance shape. T12 read-only foundation, no Accept producer yet. No future execution/recurrence FK or public/SYSTEM quote-domain grant. Public context remains disabled until M5.4.

Commands: CreateQuoteSeries/CreateQuoteRevision/EditDraftQuote/AddQuoteItem/EditQuoteItem/RemoveDraftQuoteItem/IssueQuoteCapability/RevokeCapability/ConvertRequest(SERIES). All use one authorized transaction, org→series/quote or request locks, exact values, optimistic versions and atomic root audit/receipt. Membership/organization authorization occurs before returning an idempotent receipt, including after suspension. Revision copy preserves multiple item snapshots without touching previous rows. Conversion retries return one destination even with a different operation key. Intake cannot close/edit after conversion; DTO exposes explicit lineage.

`IMPLEMENTATION_DECISION-NUM-001`: display label `ORC-<UTC year>-<first16 UUID hex>`; UUID remains authority and the full series ID is never inferred from the label. Tenant unique index is final collision guard. No fiscal/sequential numbering promise, counter table or configuration was introduced.

Capabilities use CSPRNG32 bytes/base64url, SHA256 only in T48; token hash excluded from metadata/audit/receipt DTOs. Caller retains generated token for command retries; it is not recreated from the hash. Issuance binds one exact revision; no usable public resolver exists in this step. Revoke locks the same series before capability per errata.

## Verification

- Fresh PostgreSQL18.6 replay10/10 migrations;17 app tables,0 public relations.
- Populated M4 prefix9→10 upgrade preserved existing customer and QUALIFIED request; new conversion columns remained NULL.
- Integrated unit37;DB baseline25 plus M5.1 schema5=30;RLS baseline36 plus M5.1 cases7=43;concurrency baseline31 plus M5.1 cases9=40. All applicable cases PASS,zero failure/skip/unhandled error.
- Static format/lint/strict typecheck and production build PASS. No UI/transport added; M5 UI/E2E remains owned by M5.3/.4; prior M4 E2E11 was retained as historical evidence, not re-claimed at this step.
- Negative cases: deferred empty series commit; same-series supersedes/acceptance; real foreign-tenant parent for all five relations; one SENT; sealed parent writes; exact HALF_UP/discount/formula/positive scale;9e15 aggregate overflow rolls back item/audit/receipt; stale quote/item/series versions; concurrent revision and request conversion; token secrecy/revocation; active MANAGER; WORKER/PUBLIC/SYSTEM denial; changed tenant/ID; nonempty B fixtures on all relations; suspension including receipt replay; context/pool reuse/rollback/savepoint; exact public actor union.
- Runtime roles app_user_runtime/app_public_runtime/app_system_runtime are actual nonowner/NOBYPASSRLS connections. Administrator is used only for isolated schema/historical fixtures and expected constraint failures, not to claim RLS PASS.
- Read-only specialist review found and prompted PUBLIC_LINK provenance, clone insertion branch and replay reauthorization fixes; all proved by runtime tests.

Historical prefix tests were scoped to their owned relations/policies so adding the authorized M5 catalog does not falsely fail the M1/M4 count assertions. The new M5 exact-prefix test asserts17 tables. No old invariant was weakened.

No Freeze conflict, hidden Send/Accept/PDF/public behavior, provider activation, production mutation or lockfile/dependency change. Storage scout is supporting evidence only and does not authorize a contract override.
