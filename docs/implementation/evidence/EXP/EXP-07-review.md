# EXP-07 — integrated adversarial review

Review source: application cefc141455666a04d87ea43958ac44b35a2b05f5, documentary HEAD 2a5ec765c7bb53b2e4cdc1fdf4dbb7fc0c0a69f3. Root performs the independent review phase sequentially; no subagents. This is a source review, not a substitute for real database/provider/browser gates. Final execution results are recorded separately in EXP-07-gates.json.

## Authorization and read models

Reviewed attention-queries.ts, field-readiness.ts, textile-readiness.ts, work-context.ts and customer-context.ts and their page/action callers. Each authenticates through the existing BFF session/membership path and sets full transaction-local USER context on one handle. New compound projections use repeatable-read/read-only transactions and explicit8s statement limits. IDs, filter names and microsecond keysets are validated. SQL parameters carry values; fixed attention kind templates do not accept dynamic identifiers. Role checks happen before management queries, rather than selecting broad data and hiding it in CSS.

OWNER/MANAGER receive completion, customer, commercial and operational-finance context. WORKER is refused those functions even when assigned; its assigned checklist/rework and operation balance use existing RLS and narrow helpers. AssignedCustomerContext supplies only the existing minimum operational customer columns. Job-assigned versus visit-only scopes remain distinct. Customer history/finances and global quantities are never added to WORKER DTOs. HTML visibility is not treated as authority. Tenant/slug/assignment/suspension/pool-reuse negatives are required in real runtime suites.

## Business truth and navigation

Attention groups are fixed and eligible by recorded facts. Closed visits alone do not complete a job; preparation/future work is not labeled late. Acceptance has one execution destination; net partial delivery considers compensation; recurrence uses its own captured timezone and persisted effective date. Home has3 rows plus lookahead; list has25 plus lookahead, exact ordering/cursors, and distinct absent-data/no-situation/error states. No score or official metric formula was added.

Work relations follow actual request/quote acceptance/execution/return/occurrence foreign keys. FIN-11 uses the accepted quote as canonical origin for converted work; direct work uses its own origin. Previous technical work is contextual, not inherited debt. Financial balances remain exact minor-unit strings and money rendering uses existing exact helpers. New read paths do not invoke financial writers. No completion command creates receivables.

Navigation return metadata accepts only internal organization module paths and bounded allowlisted parameters. It is never authority; every target reauthenticates. Actions preserve meaningful filters/context and invalidate attention after successful commands. CommandForm keeps typed fields on confirmed failure, focuses the error summary, announces success, and freezes uncertain payload/operation identity for retry. Correction review explicitly re-reads selected immutable facts after a confirmed stale failure; it does not silently retry a changed payload.

## Textile conservation

Reviewed complete item balances, last-applicable operation selection, start cutoff, compensation references, final/process losses, scope reductions, delivery and rework composition. Totals are independent of the25-row fact page, and exact original lookup works beyond100 events. Each item retains unit/scale; different units are never combined. GOOD is not summed across stages as final output. REWORK_PASS is effort, not produced units. Readiness is advisory; existing named writers still reject over-delivery, overcompensation, stale versions and invalid sequence under locks. Terminal remaining quantities are labeled historical. No stock/PCP/new production semantics.

## Immutable private documents

Reviewed field-pdf.ts, dispatcher, V2 renderer, named action, page controls and forward migration63. V1 snapshot/renderer/request identity stay compatible; new app emissions explicitly selectV2, whose model participates in its request hash. Renderer selection follows the captured version. READY objects and previously issued snapshots are not replaced. V2 source revision includes relevant captured facts; after rendering outside locks, source/hash/version are revalidated atomically before final object/receipt/audit/outbox completion. Private download still uses current membership/assignment; no signed URL is captured in the PDF. Operational evidence references do not expose financial receipts or costs.

Migration63 only expands the existing narrow SYSTEM helper's version predicate toV1/V2. Existing token/generation/lease/action/session/tenant/hash/UUID guards remain. Atomic ownership handoff restores the same owner; upgrade catalog comparison verifies OID, SECURITY DEFINER/search_path and grants. Unknown model, stale claim and forged tenant/job/object remain denied. No new policy/grant/table/role/mode. No Textile PDF is represented as implemented; closure stays in the application.

## Residual limits

No unresolved defect was found in this integrated source review. Passing final tests remain necessary for closure. Local direct PostgreSQL pooling and real disposable Supabase Auth/Storage are the validation boundaries; hosted pooler, production capacity/security/release gates are not inferred. Inherited M14-PERF-001 and M5-SEC-001 remain recorded. The observed Next destination-stream-close diagnostic is disclosed in the final browser evidence; its cause is not declared fixed without evidence. No normative document, official44 metric formula, financial writer, dependency or deferred capability was changed.
