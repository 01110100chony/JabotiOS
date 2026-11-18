# Security & Integrity Audit — 2026-10-28/29

> Historical branch evidence. The 2026-11-17 PR #1 integration updates the
> October Node/Next pins and requires new combined-state validation. See
> BRANCH_INTEGRATION_REVIEW_20261117.md; the 627 cases below are not a claim
> about the integrated SHA.
> Status: COMPLETE_LOCAL. Fourteen confirmed findings have bounded corrections;
> 627 distinct selected tests pass. New remote CI and commercial release evidence
> remain unverified. The scheduled duplicate is PAUSED.

## Executive assessment

Two high-priority defects were confirmed: an affected Next Server Actions version
and an unhandled idle database error capable of terminating the application
process. Small additional corrections cover login limiter memory retention, local
logout during provider failure and nested active content in external PDFs.
Dependency/runtime security patches remain within the existing stack. Additional
confirmed corrections bind inbox economic-effect identity, remove repeated debt
balance reads, protect persistent session cookies and distinguish Auth outages.
User steering identified recent EXP/CI and local-cookie symptoms. Additional
confirmed fixes isolate local provider sessions, restore login recovery from
malformed cookies and repair disposable-provider preparation/CI gate scheduling.

No cross-tenant disclosure or financial conservation defect was confirmed by the
independent static reviews. This is not proof that every attack is absent.
Current local automated evidence, hosted behavior and commercial release gates
are different claims. Production/pilot readiness cannot be inferred from passing
local tests, and no M15/M16/M17 milestone is activated by this audit.

## Audited identity and authority

- Actual base: `ae9e0a740ed616cbde8772007ddbc6fd0dced4ce`, clean local
  `codex/m14-pilot-analytics` through EXP-07. The supplied reference `2cf71c0`
  is older; `main` at `5004b86` contains only the earlier M3 implementation.
- Exclusive managed worktree: `jabotios-security-hardening/JabotiOS`; branch
  `codex/jabotios-security-hardening`. All existing checkouts/resources preserved.
- Execution plan: [HARDENING_EXECUTION_PLAN.md](HARDENING_EXECUTION_PLAN.md).
  Approved implementation plan v1.1-final canonical LF SHA256
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Freeze,02–05,errata,validation identities match AGENTS after LF normalization;
  all three plan copies match. Baseline50 tables/63 migrations,52FG/44MC.
- No schema, grant, RLS policy or normative document changed. The financial
  withdrawal writer changed only its repeated read strategy, retaining actual
  final database validation, exact intermediate audits and L-FIN locking.
  No push, merge, deploy, real PSP, remote migration or credential rotation.

## Surface map and audit boundary

| Area                    | Inspected implementation and evidence                                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication          | Auth Actions, Supabase SSR/route/proxy adapters, verified getUser, callback redirect, Origin/Host/XFH and XFF, session cleanup and limiter                                               |
| Tenant authority        | Same-client transaction context, actual USER/PUBLIC/SYSTEM roles, fail-closed RLS, narrow definer/row-lock helpers, memberships and assignments                                          |
| Public/files            | Capability hash/action/revision/expiry/revocation, Errata03-001 acceptance lock, sealed snapshots, private PDFs, reserved uploads, independent Storage JWT policies and signed downloads |
| Domain                  | CRM/intake/catalog commands, quote revisions/conversion, Field completion/no-show/return, Textile conservation/compensation/delivery and recurrence conversion lineage                   |
| Finance/async           | L-FIN, G/R/A/U/O, immutable facts, command hash/receipts/audits, webhook versus economic identity, claim fencing, outbox retries and reconciliation                                      |
| Analytics               | Independent preaggregation, series/workload/item-operation grain, half-open civil dates, T/K and read-only REPEATABLE READ;44MC/52FG suite mappings                                      |
| Operations/supply chain | Pinned package graph/runtime, CI scripts, pool errors, resource limits and reproducible synthetic financial profile                                                                      |

Three read-only specialist reviews covered auth/supply chain, tenancy/Storage and
finance/analytics; a further operational-state and corrected-diff review was
performed. The coordinator alone edited source and ran mutating tests. Existing
test coverage was examined rather than treated as a substitute for current runs.

## Confirmed findings and remediation

| ID      | Priority | Root cause / impact / preconditions                                                                                                                                                                                                       | Minimum correction and status                                                                                                                                                                                                                                                              |
| ------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SEC-001 | P1       | package.json Next16.3.5 is in GHSA-p3m5-59mp-jv5r affected range; reachable App Router Server Actions permit unauthenticated CPU DoS                                                                                                      | Next and matching ESLint plugin16.4.1; implemented; current local regression/build/browser gates PASS                                                                                                                                                                                      |
| SEC-002 | P1       | getApplicationPool in src/server/db/pool.ts lacks idle error listener; a background PostgreSQL disconnect emits an uncaught EventEmitter error                                                                                            | Sanitized listener matching the existing PUBLIC/SYSTEM approach; regression reproduced and passes                                                                                                                                                                                          |
| SEC-003 | P2       | rate-limit.ts retains arbitrary expired address/email keys forever; attacker-selected valid emails grow process memory                                                                                                                    | Hashed fixed-size keys,10,000-entry cap, expiry sweep and fail-closed saturation without evicting active limits; regression reproduced and passes                                                                                                                                          |
| SEC-004 | P2       | file-inspection.ts checks only outer indirect dictionaries; nested direct dictionaries/arrays and indirect /S /Launch names evade the existing active-content check                                                                       | Bounded iterative graph walk including stream dictionaries, visited set and resolved action names; four negative PDF shapes and benign PDF regression                                                                                                                                      |
| SEC-005 | P2       | logoutAction skips SDK signOut if getUser fails; expired refresh failure can also leave token cookies even after unconditional SDK signOut                                                                                                | Always attempt local signOut; finally clear only the configured project's token/numeric chunks and active-org preference; returned/thrown provider failure and cross-origin denial regressions                                                                                             |
| SEC-006 | P2       | Registry confirms vulnerable brace-expansion, source-map-js, Vite and @vitest/mocker versions; most triggers require exposed development tooling or attacker-controlled source maps/patterns, not a demonstrated tenant route             | Vitest5.0.3 and compatible named transitive patches; minimal Vite peer override; final registry audit has zero known advisories                                                                                                                                                            |
| SEC-007 | P2       | Node24.14.1 predates October21 security release, including Brotli/TLS/DNS/HTTP fixes; arbitrary attacker-controlled decompression/host path was not demonstrated in this application                                                      | Pin and validate Node24.22.1 in the same LTS line using a SHA256-verified task-local runtime; no global installation                                                                                                                                                                       |
| SEC-008 | P2       | `platform/inbox.ts`, applyWebhookFacts: only payment/kind matched the authoritative read; another already-applied reversal could incorrectly complete a new inbox row, and a restoration could target another valid same-payment reversal | Bind reversal/restoration resource and restoration origin before applying. Both real-runtime regressions fail original and pass fixed; requires faulty/mismatched adapter response, no real PSP adapter is activated                                                                       |
| SEC-009 | P2       | `finance/corrections.ts`, withdrawAllocations: two aggregate debt reads per allocation hold the tenant financial lock unnecessarily;101 origins required202 reads and52.785s locally                                                      | Two real reads per distinct debt, exact transaction-local intermediate audit deltas and final DB comparison. Interleaving/partial-origin/context-loss rollback regressions pass                                                                                                            |
| SEC-010 | P2       | `auth/supabase.ts` and `auth/proxy.ts` inherit SSR0.12.7 HttpOnly=false and no explicit Secure policy, exposing persistent auth/refresh cookies to script reads and non-TLS transport if available                                        | All three clients set HttpOnly and production Secure; existing Lax/path/name/TTL/chunking preserved. Six actual SDK regressions fail original; corrected server/route/refresh and PKCE tests pass                                                                                          |
| SEC-011 | P3       | `app/actions/auth.ts`, loginAction: network/503/504 is presented as invalid credentials, observed during integrated local Auth504 failures                                                                                                | SDK retryable errors map to generic auth_unavailable;400 stays generic invalid credentials. No retry, success fallback, provider details or limiter reset on failure; three regressions fail original                                                                                      |
| SEC-012 | P2       | Supabase's default cookie key ignores ports and uses only the first hostname component; login/logout in one local or LAN provider overwrites/deletes another session                                                                      | All three clients/logout share an origin-derived name for IP/localhost/nonstandard-port providers; ordinary hosted keys stay unchanged. Actual SDK two-provider regressions fail original and pass fixed                                                                                   |
| SEC-013 | P2       | `auth/proxy.ts` directly awaits getClaims; malformed session/JWT data can throw TypeError/SyntaxError or a crypto DataError before the login route/Action                                                                                 | Discard only clearly malformed owned cookies; preserve other/ambiguous legacy families. Unexpected claims-verifier failures log a stable code and grant no identity; protected BFF still requires authoritative getUser. A provider401 remains unauthenticated and password login recovers |
| SEC-014 | P2       | EXP introduced a test requiring explicit disposable workdir that CI omitted; the monolithic20-minute job also ran out of time during progress28                                                                                           | Exclusive temporary CI configuration, separate quality/DB, Storage and browser jobs with original20-minute bounds; foundation always requires3/3 success. Guards/controlled-failure/oracles unchanged; actionlint and local setup replay, remote rerun pending                             |

No P0 finding was confirmed. Priorities express demonstrated application impact;
a package advisory's published severity is retained separately from reachability.

Reproduction evidence:

- The first new regression run failed5/6 on original application source: idle
  error threw; saturated limiter admitted new keys; three nested PDF variants
  were accepted. Ordinary PDF content was accepted as expected.
- A later targeted run, after the first fixes, failed3/10: logout provider-error
  branches and indirect Launch. Corrected targeted run passed10/10.
- Tests are in `tests/unit/security-hardening.test.ts` and `logout.test.ts`.
  The pool reproduction opens no connection and asserts credential-bearing error
  text is not logged. Logout mocks transport failures and verifies cookie scope;
  the reviewer additionally reproduced valid and expired-session503 behavior
  against the exact installed Supabase SDK in a synthetic in-memory cookie jar.
- No CPU-exhaustion or memory-corruption exploit was sent. SEC-001/006/007
  applicability is established by pinned versions and primary advisories;
  installation, strict checks and integrated regression establish compatibility.
- `tests/concurrency/security-inbox-identity.test.ts`: original source passed
  incorrectly in both negative scenarios (the tests failed2/2); the corrected
  implementation rejects both and preserves CLAIMED/no extra economic facts.
  PostgreSQL USER/SYSTEM roles are real; only the provider transport is synthetic.
- `tests/unit/auth-cookie-security.test.ts`: actual installed SDK writes are
  exercised for server and route login, expired-session refresh and positive
  PKCE callback. Only network and Next cookie transport are synthetic. Six
  original cookie assertions failed; all seven corrected cases pass. The new
  callback test's initial exact cache-header expectation was corrected to the
  SDK's stronger private/no-cache/no-store/must-revalidate/max-age=0 header;
  no existing gate or security assertion was weakened.
- `tests/unit/login-availability.test.ts`: original3/6 fail, corrected6/6 pass;
  provider400,503,504,status0, denied limiter and normal success are distinguished.

Compatibility/residual boundaries:

- Next16.4.1 declares Node>=20.9 and React19 peers; pinned React19.3 and SSR0.12.7
  remain compatible at package level. Production build/browser behavior did
  pass. Hosted behavior remains unverified; no major framework/provider replacement occurred.
- Login control remains per-process/address-email pair, not distributed. At cap,
  unseen keys are denied until expiry/cleanup; active limits are preserved.
- Local logout removes browser credentials during provider outage. Remote refresh
  token revocation is not claimed successful when the provider is unavailable.
- External PDFs remain untrusted attachments; graph inspection is not a complete
  sanitizer/scanner and does not establish absence of every PDF exploit.
- Node runtime is changed only in repository pins and task-local test environment;
  deployed/provider runtime and global developer installation are not changed.
- HttpOnly protects persistent cookies, including refresh credentials. Authorized
  file reservation Actions still supply short-lived access JWTs to browser Storage
  uploads; this change does not neutralize arbitrary same-origin script execution.
  Existing cookies acquire the new flags only after a new login or renewal.
  Production requires HTTPS; Secure follows the application's production mode,
  not the independent provider URL. Local development HTTP remains supported.
- New local cookie names require one fresh login; pending local PKCE flows must
  restart. Ambiguous old sb-127/sb-192 families are neither copied nor removed as
  if exclusively owned. Ordinary hosted provider names remain unchanged. Naming
  prevents session clobbering; ports are not cookie security boundaries.
- Envelope checks use the pinned SSR chunk/encoding utilities and SDK-compatible
  JWT structures. They establish no identity. The narrow proxy getClaims catch
  preserves cookies on operational/crypto errors and logs only
  auth.proxy.claims_unavailable. Actual getUser401 still yields no verified user;
  no protected transport relies on proxy claims for authorization.

## Integrity and authorization assessment

Static review found that protected transports reauthenticate and derive tenant
authority from membership/capability/durable claims. The proxy is not the final
authorization boundary. Existing runtime tests cover A/B, missing/empty/malformed
context, altered identifiers, suspended membership/org, cross-tenant FK, pool
reuse, rollback/savepoint, restricted views/functions and assignment revocation.

Public acceptance coordinates organization/series, revalidates eligibility and
commits acceptance/snapshot/audit/receipt/token consumption atomically. Storage
uses independent JWT/metadata/link/state/role checks; READY cannot be overwritten.
Authorized120-second signed URLs are intentional temporary capabilities under
the Freeze, which does not promise instant revocation.

The implemented CSV export (`analytics/export.ts` and its authenticated route)
quotes/escapes cells and prefixes formula-like text while retaining exact negative
numeric text. Existing unit/browser tests exercise formula injection and scoped
export parameters; no bypass was confirmed. The outbox internal GET checks a
minimum-length configured secret through equal-length SHA256 timingSafeEqual,
rejects unauthenticated execution, returns no-store and emits sanitized failures;
route/runner regressions remain in the unit/integration gates. No production cron
or external-effect dispatch was invoked.

Field completion requires delivery acknowledgement, terminal visits, completed
visit or audited exception, required checklist and READY evidence; NO_SHOW is not
delivery and technical return creates a new job without automatic debt. Textile
validates downstream conservation and final agreed/delivered equality after
compensation batches; recurrence conversion preserves one destination and lineage.

Financial writers use organization-first L-FIN, exact minor-unit strings/bigint,
immutable compensations, receipt/hash checks and same-transaction audit. Inbox
facts and final claim CAS share a transaction. Received analytics uses canonical
payments rather than attempts/allocations, with independently aggregated facts.
No financial arithmetic or authorization invariant was weakened for this audit.

## Performance and reliability

DEFERRED_FINDING-M14-PERF-001 is investigated with the new reproducible
`tests/concurrency/security-finance-profile.test.ts`:1/10/101 allocation origins,
actual USER runtime/context, EXPLAIN ANALYZE/BUFFERS and exact post-reversal
balances. The original and corrected measurements use the same exact balance
oracles and runtime roles. Times below are observations, not capacity/SLA promises.

| Origins / one debt | Original reads / queries / milliseconds | Corrected reads / queries / milliseconds |
| ------------------ | --------------------------------------- | ---------------------------------------- |
| 1                  | 2 /29 /168                              | 2 /29 /147                               |
| 10                 | 20 /83 /795                             | 2 /65 /512                               |
| 101                | 202 /630 /52,785                        | 2 /430 /4,087                            |

The separate first corrected101-origin run took2,640ms. Fixture accumulation and
host load differ across runs; the reproducible structural result is202→2 aggregate
debt reads and630→430 total command queries. Linear per-fact inserts/audits remain.
EXPLAIN ANALYZE/BUFFERS plans are retained in raw local JSON. This fixes a measured
contributor without claiming that every historical M14 timeout/capacity cause is
resolved. Broader accumulated multi-debt/query profiling remains in the backlog.

The new interleaved two-debt regression preserves exact audit before/after values
with a previously partially withdrawn allocation. A separate real-context-loss
test fails final validation and proves rollback of all facts/audits/receipts;
transaction-local arithmetic never replaces final database authority. No limits,
locks, policy, grant, schema, integer rule or existing timeout were relaxed.

## Actual validation results

Final selected evidence totals627 distinct passing cases, zero final failures or
skips. Full browser35/35 passed without retry/flaky cases on dda14fc, including
Auth recoverya41d41d and the actual CI preparation CLI. Final CI variable
namespacing233a7c8 changes YAML only and passed actionlint. Financial/DB suites
ran on3b917e4; comparison against final source confirms their schema, financial,
platform, DB/access and shared test surfaces are unchanged. Storage-policy/file
processing surfaces are also unchanged; final browser covers the updated Auth
adapter on uploads/downloads. No earlier failed attempt is silently counted as
final. Full case/command/coverage hashes are in
[the sanitized evidence manifest](evidence/security-integrity-20261028.json).

| Gate                            | Current integrated result   | Evidence scope                                                                             |
| ------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------ |
| lint / typecheck                | PASS / PASS                 | Final strict TypeScript and ESLint, zero warnings                                          |
| test:unit                       | 106/106 PASS                | Actual SDK/file/pool logic; synthetic network/cookie transports where stated               |
| test:db                         | 67/67 PASS                  | Empty schema/migration upgrade, constraints, grants/catalog                                |
| test:rls                        | 128/128 PASS                | Actual runtime roles and PostgreSQL isolation/authorization negatives                      |
| test:golden                     | 106/106 PASS                | Exact financial/metric oracles                                                             |
| test:concurrency                | 174/174 PASS                | Separate real connections, idempotency, rollback and seven new cases                       |
| db:check                        | PASS                        | PostgreSQL18.6,50 tables,63 migrations, no public relations                                |
| build                           | PASS                        | Next16.4.1 production build on Node24.22.1                                                 |
| pnpm audit --json               | PASS, zero known advisories | 311 dependencies; registry rechecked2026-10-29 with TLS verification                       |
| test:storage                    | 11/11 PASS                  | Dedicated actual Supabase Storage/Auth64821/64822; isolated repeat, original limits        |
| test:e2e                        | 35/35 PASS                  | Chromium/production server3271; fresh CI-prepared provider64721/64722; no retry/flaky/skip |
| format:check / git diff --check | PASS / PASS                 | Final docs/evidence/source; no existing gate relaxation                                    |

Golden/concurrency assertion names map all52 financial FG and44 analytics MC
contracts. This is explicit literal traceability plus the existing independent
case assertions; it does not claim every possible business scenario is covered.

The original runtime Node24.14.1/Vitest5.0.0 had DB67/67,Storage11/11, strict typecheck
and focused corrective regressions pass. Final gates use Node24.22.1 and patched
dependencies. An early final-DB attempt was intentionally interrupted before
finishing the remaining tooling patches; no PASS is claimed for that attempt.

Retained attempts on the patched runtime before final financial/auth additions:
DB67/67,RLS128/128,golden106/106 passed; concurrency168/170 passed, with only the
two new query-budget tests failing10/101 origins. After the correction, all seven
new financial cases passed. Initial Storage9PASS/1FAIL/1SKIP and browser32/34
are retained: Storage replacement timeout/Auth fixture failure; browser two
experience-attention failures coincided with actual Auth/user/token504 responses.
The source correction distinguishes outage messages but does not claim to fix
the provider outage. Final isolated repeats use unchanged existing timeouts.

The subsequent full browser run on protected-cookie sourcec35db8b produced
29PASS/5FAIL. Four failures were authenticated Node APIRequestContext probes over
HTTP127.0.0.1: the actual browser retained/sent Secure cookies, while the Node
request jar omitted them and exercised anonymous responses. A separate ephemeral
loopback reproduction with pinned Chromium/Playwright confirms both flags=true,
Node-cookie-sent=false and browser-cookie-sent=true. PLAN_DEVIATION-SEC-E-001
changes only authenticated test GETs to same-origin browser fetch, retains the
previous30-second request timeout, follows required303 Storage redirects and
preserves every expected400/403/404 and byte oracle. Anonymous and cron probes
remain unchanged. Textile additionally asserts PNG bytes to reject an HTML200
false positive. Production auth/cookie/authorization code is unchanged.

The fifth failure was distinct: manual-payment zero-value submission remained
pending beyond the unchanged15-second UI expectation. Its cause was not proved;
it is retained as an availability observation, not attributed to cookie transport
or declared fixed. Full-suite repeat uses the same assertions/timeouts.

That complete repeat passed34/34 with zero retries/flaky/skips on application
c35db8b and browser-support645a3de. After the user's further cookie/CI evidence,
the validated application source is dda14fc (Auth recoverya41d41d);106 unit tests,
strict lint/typecheck and production build pass. The final35-case browser run uses the exact
CI preparation CLI/GITHUB_ENV path with a fresh provider; only its generated
local ports/site URL are adjusted to preserve pre-existing54321. All35 passed.
Database/financial/policy/Storage
processing surfaces remain unchanged from their recorded complete passing runs.

One intermediate full unit run passed103/104; the unchanged deterministic PDF
test exceeded its original5-second limit. That failed report is retained. Later
complete105/105 and final106/106 runs passed with the original parallelism and
timeouts. Precommit lint/type errors were repaired without suppressions or any.
All95 historical PNGs match their original SHA256;47 generated replacements were
archived separately before restoration. No historical screenshot diff is committed.

## Recent EXP regression and the reported cookie incident

The user's last green [CI on2cf71c0](https://github.com/01110100chony/JabotiOS/actions/runs/40291702727)
completed its job in14m36s. The [CI onae9e0a7](https://github.com/01110100chony/JabotiOS/actions/runs/40668900672)
failed the second EXP browser test twice with DISPOSABLE_PROVIDER_REQUIRED:
JABOTIOS_TEST_SUPABASE_WORKDIR was absent. Later the job was cancelled during
progress28, and GitHub's check annotation explicitly confirms the20-minute job
limit. Thus progress28 was the cancellation point; an earlier concrete failure
already existed. Both causes are independently corrected by SEC-014.

All previous gates remain mandatory. The foundation check keeps its name,
always runs and explicitly rejects failure/cancellation/skip in any dependency;
[GitHub documents why an ordinary skipped dependency is insufficient](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).
No test timeout, expected status, role or assertion was weakened. Remote CI on
the new commit is unverified because no push or workflow dispatch was performed.

The user reported invalid-credential/page errors at127.0.0.1:3260, relieved by
deleting browser cookies. Auth/proxy sources have no diff between2cf71c0 and
ae9e0a7; the two reproduced cookie mechanisms are not proved to have been
introduced by EXP. They are demonstrated defects with new regression coverage,
not a forensic reconstruction of the deleted historical cookies. Original
recovery regressions failed8/10; corrected recovery plus algorithm/key mismatch,
provider-outage, scope preservation and BFF401 cases pass. The new real-browser
case poisons an owned session, requires unauthenticated redirect and subsequent
successful login, preserving another project's cookie.

The existing3260 checkout/provider/browser profile was not changed by this task.
These corrections are in the isolated branch; they are not claimed already
active in that old preview.

Local namespaces: PostgreSQL `jabotios-security-20261028` loopback54481;
browser Supabase `jabotios-security-e2e-20261028`64721/64722/app3271;
separate Storage64821/64822. Every reset/migration targets a task-created
discardable environment.95 tracked PNGs were hashed/backed up before browser
tests. Original previews/providers/volumes are not reset or stopped.

Initial npm requests failed certificate-chain validation; subsequent requests
used Node's existing Windows system CA store with TLS validation still enabled.
No strict-ssl bypass, new CA installation or credential exposure was used.

## Residual risks, quality and pilot decision

See [REMEDIATION_BACKLOG.md](REMEDIATION_BACKLOG.md). There is no confirmed unfixed
P0/P1 in the inspected implementation. Residual risk remains material for a
commercial release because hosted isolation/configuration and operational
recovery are unverified here. These are release gates, not claims that a hosted
vulnerability was demonstrated. Existing M16/M17 requirements remain in force.

Integer scores are qualitative evidence assessments, not probabilities or a
security certification:0–2 absent/unsafe;3–4 material gates missing;5–6 partial
operational evidence;7–8 coherent implementation with negative local tests but
environment limits;9–10 require independent hosted/operational evidence and
continuous validation. No weighted average is used.

| Category                   | Score /10 | Evidence and limit                                                                                                                                                        |
| -------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Security                   | 7         | Confirmed minimal fixes, negative auth/file tests and no known final registry advisories; unknown exploits, hosted ingress and global abuse controls remain outside proof |
| Multi-tenant isolation     | 8         | Actual runtime RLS, A/B/context/membership/assignment/Storage negatives; hosted pooler/roles and production policies still require evidence                               |
| Transactional integrity    | 8         | Exact financial facts, real concurrent connections,52FG/44MC, identity and rollback regressions; no production/provider behavior is inferred                              |
| Operational reliability    | 6         | Pool-error handling and measured repeated-read correction; actual Auth outages and accumulated/hosted capacity still need investigation                                   |
| Testability                | 8         | Reproducible synthetic real-role suites and original-failure regressions; Docker/provider/resource availability remains a dependency                                      |
| Maintainability            | 7         | Small changes in current stack, atomic local commits and explicit residuals; repeated policies and large SQL aggregate surfaces still demand careful review               |
| Commercial pilot readiness | 4         | Local validation is necessary but insufficient; hosted isolation, secret/log/runtime configuration, adopted retention and joint recovery gates remain open                |

**Pilot decision:** a synthetic local review/test is appropriate. A commercial
pilot with real customer/financial data is not approved by this audit. Require
the hosted runtime/pooler/Storage negative tests, HTTPS/cookie/log/runtime checks,
documented abuse controls and approved retention plus joint DB/object restore
evidence before release. This task changes neither the frozen architecture nor
the authorization status of future milestones.

| Confidence class                          | What this audit establishes                                                                                                                                                                        |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Demonstrated locally                      | Confirmed original failures, corrected regression results, runtime role properties, real PostgreSQL negative cases and completed integrated gates explicitly recorded above                        |
| Assumptions requiring deployment evidence | Production HTTPS, current patched provider runtime, documented Vercel forwarding behavior and configured provider/ingress abuse controls; none is silently promoted to an observed deployment fact |
| Unverified                                | Hosted transaction pooler/RLS/Storage, production secret/capability log redaction, joint recovery/retention, real PSP behavior and sustained accumulated-data capacity                             |

No SQL owner/service credential is used as proof of RLS. Local provider keys and
test passwords are synthetic and remain outside tracked evidence. No real PSP,
remote migration, deploy or production resource has been exercised. External
PDF structural filtering, SDK-level compatibility and zero known advisories are
bounded claims, not proof of harmless files or vulnerability-free dependencies.
The PDF child128MiB setting limits V8 old-space, not total native process RSS;
existing file size/pixel/decode/time restrictions remain separate controls.

## Primary compatibility/security sources

- [Next Server Actions advisory](https://github.com/vercel/next.js/security/advisories/GHSA-p3m5-59mp-jv5r), [16.4.1 release](https://github.com/vercel/next.js/releases/tag/v16.4.1), [package metadata](https://raw.githubusercontent.com/vercel/next.js/v16.4.1/packages/next/package.json).
- [node-postgres pool events](https://node-postgres.com/apis/pool#error).
- [Node October21 security notice](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases), [Node24.22.1 release and official hashes](https://nodejs.org/en/blog/release/v24.22.1/).
- [source-map-js advisory](https://github.com/advisories/GHSA-68fv-2mgg-jv7q), [brace-expansion CPU advisory](https://github.com/juliangruber/brace-expansion/security/advisories/GHSA-q2hr-2g5m-vwhr), [Vite advisories](https://github.com/vitejs/vite/security/advisories), [Vitest mocker advisory](https://github.com/vitest-dev/vitest/security/advisories/GHSA-qxg6-89mg-rqv8).
- [Vercel forwarded-header trust](https://vercel.com/docs/headers/request-headers), [Next data security](https://nextjs.org/docs/app/guides/data-security), [pinned SSR cookie defaults](https://raw.githubusercontent.com/supabase/ssr/v0.12.7/src/utils/constants.ts).

Primary documentation consulted2026-10-28; registry and CI evidence rechecked
2026-10-29. No known applicable Next16.4.1 advisory was found in the
consulted primary sources; this does not exclude unknown vulnerabilities.
