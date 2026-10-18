# M8 — Receivables

Status: PASS, M8.1/M8.2/M8.3 complete. Plan v1.1-final, canonical LF SHA-256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Base `6d6cbd9`, branch `codex/m8-receivables`. User authorized M8 and M9 if feasible
on 2026-10-18. No production, provider account, push, merge or deployment involved.

Contracts: Freeze §§8–10;02 E23/FIN-11;03 T23/common facts/FIN/L-FIN;04 FG-051.
M6.3/M7.3 and M5.2 prerequisites are present in the inherited local M7 branch.

M8.1 adds T23, origin discriminators, tenant/currency identities, positive exact
BRL principal, finite dates/timestamps, append-only trigger, FORCE RLS and narrow
row-lock grants. M8.2 issues explicit obligations under the organization financial
root and normalizes converted Field/Textile sources to the accepted quote UUID.
Identical commercial content resolves to one obligation even with another operation
key; differing principal/date/customer/description fails. Audit and receipt commit
with the fact. No external effect requires an outbox message for manual issuance.
M8.3 adds exact string read models, civil-time overdue, paginated authenticated
receivables UI, customer balances and explicit quote/job/order issuance links.

IMPLEMENTATION_DECISION-FIN-001: financial helper/view definitions are prefix-safe:
only the RECEIVABLE lock class and P/O projection exist in M8. Future owners extend
them through forward migrations when payment/adjustment/reversal facts exist.
No deferred table or dummy fact is created. SYSTEM finance remains denied until
its account/claim-scoped M12 implementation. M8 enables only operational O/M.

IMPLEMENTATION_DECISION-FIN-002: installments after the first require an explicit
agreement reason in the command/audit. This uses existing audit fields, without
adding a billing engine or a non-contract domain column. CR public numbers use
the existing NUM-001 full opaque UUID convention, with tenant uniqueness.

PLAN_DEVIATION-M8-001: inherited M6/M7 upgrade tests selected all later migrations
except their own suffix. Added M8 otherwise ran before its missing execution
tables in those historical tests. Their selected migration prefixes are now frozen
at the exact milestone boundary. A PDF artifact test now creates its own output
directory immediately before writing, as a fresh worktree has none. No production
behavior or old migration changed. Historical catalog assertions exclude only
the newly authorized table/policies or expect the exact integrated count34.
The Field return regression now checks zero obligations for its tenant, rather
than absence of the entire receivables table; automatic issuance remains denied.

Review fixes: preserve source, manual origin key and operation ID across failed
form submission, including uncertain transport outcomes; never silently change
an execution-origin obligation to manual. FG-051 now creates earlier revisions
and accepts revision 3 through named commands for both execution destinations.

| Gate                                     | Observed result                                                                                                   |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Empty reset / forward migrations / check | PASS;37 migrations,34 app tables,0 public relations                                                               |
| Unit                                     | 54/54 PASS                                                                                                        |
| DB                                       | 45/45 PASS, including populated M7 Field/Textile upgrade                                                          |
| RLS                                      | 75/75 PASS, actual runtime roles                                                                                  |
| Concurrency                              | 114/115 initially; stale no-table assertion corrected; complete affected Field file7/7 PASS; all115 cases covered |
| Financial golden                         | FG-051 literal Q3, Field and Textile variants2/2 PASS                                                             |
| Production browser                       | Full16/16 PASS; final M8 follow-up1/1 PASS, including manual search retry                                         |
| Real Storage                             | 9/9 PASS, actual Supabase JWT/operation policies                                                                  |
| Format/lint/typecheck/build/diff         | PASS                                                                                                              |

Real transaction evidence covers O/M versus W/P/S, A/B, invalid/missing context,
suspended membership, savepoint/rollback/pool reuse, wrong-tenant FK and origin
shape failures, immutable facts, race/replay/hash mismatch, agreement guard and
receipt-insertion failure rolling back fact plus audit. Native runtime pools use
separate real connections. No hosted transaction-pooler validation is claimed.

Reproduce: Node24.14.1/pnpm11.19.0/PG18.6/Next16.3.5/TS6.0.3/Vitest5.0.0/
Playwright1.63.0/SupabaseCLI2.117.0. Set DOCKER_CONTEXT=default; standalone54331.
Run standalone DB/RLS/concurrency/golden suites sequentially because prior outbox
fixtures are shared. Browser uses a dedicated temporary project
`jabotios-m8-e2e-4d6f` on59321/59322, JABOTIOS_TEST_SUPABASE_WORKDIR, browser3200
and JABOTIOS_E2E_PRODUCTION=1 after build. Storage uses
JABOTIOS_STORAGE_TEST_API_PORT=58321. Preview3100/providers55321/56321 preserved.
Builds require subprocess permission on this Windows sandbox; no dependency upgrade.

Independent read-only finance review has no remaining blocker after error/source/
retry preservation through search and pagination. Mobile390x844 screenshot was
inspected; no horizontal overflow. Normative identities8/8 remain unchanged.
Scope is M8 only; finance completion and all52 goldens remain owned by M12.

Final applicable coverage316/316, no remaining failures/skips. Earlier fixture and
historical-prefix failures are documented above and their affected suites passed.
Both dedicated Supabase test providers stopped after the successful runs. No
ignored preview configuration was changed. The screenshot is `mobile.png`.
