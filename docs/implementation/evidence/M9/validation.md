# M9 — Manual payments and explicit allocations

Status: PASS, M9.1/M9.2/M9.3 complete. User authorized M9 after M8. Plan v1.1-final/hash
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Base M8 `a57ebfe61469379db6b733bc3945314d2f1380b8`; branch
`codex/m9-manual-finance`, same4d6f worktree. No account/PSP credentials are needed.

Contracts: Freeze §§9/10;02 E25/E26/E42;03 T25/T26/T42/FIN/OBJECT/LINK/L-FIN;
04 FG-001–007/030/031/041/042/046/047/050. M8 and M5.2 prerequisites PASS.

M9.1 adds three immutable tenant tables, reinforced currency FKs, FIN grants and
RLS, security_invoker canonical/payment/receivable views and narrow payment locks.
M9.2 records a manual payment either unallocated or with explicitly selected
allocations in one transaction; AllocatePayment supports N:N and exact cumulative
balance checks. Audit and receipt include all result IDs and amounts as strings.
Third-party allocation requires O/M, reason and evidence; customers remain distinct.
M9.3 adds exact authorized queries, private MANAGEMENT financial receipts, guarded
Storage JWT access, sealed READY/new-object replacement and mobile BFF/UI.

IMPLEMENTATION_DECISION-FIN-003: T42 purpose RECEIPT binds PAYMENT_RECEIPT objects
with MANAGEMENT visibility. Tenant byte quota is serialized at the existing root;
no arbitrary job/order attachment limit is invented for payments. FINANCIAL
retention metadata is selected under O/M RLS; policy adoption remains M16.

IMPLEMENTATION_DECISION-FIN-004: manual confirmation input explicitly uses UTC;
lists display the organization's timezone. Server-side checks compare chronology
at PostgreSQL microsecond precision. Database timestamps stay text, never passing
through JavaScript Date before being persisted as allocation effective_at.

IMPLEMENTATION_DECISION-FIN-005: controlled action-state forms retain input and
operation keys across failures. A new allocation key is issued only after a known
commit; hash mismatch remains the existing M8 code for IssueReceivable and the
FG-047 IDEMPOTENCY_CONFLICT code for payment commands. Rejected transactional
commands log only command/code/correlation, without payload, money, PII or tokens.

Review fixes: SQL/text timestamp precision with independent microsecond boundary
tests; camera receipts normalize orientation, size to2048px and metadata before
reservation, retaining the same normalized Blob during retry. Storage validates
the actual uploaded bytes independently. No network call occurs under SQL locks.

IMPLEMENTATION_DECISION-FIN-006: browser-prepared receipt images use PNG, keeping
alpha and rejecting normalized output above12 MiB before reservation. The pinned
Chromium canvas JPEG/WebP encoders insert an ICC profile; synthetic decode evidence
confirmed that PNG carries no EXIF/ICC/XMP/IPTC. This local encoding choice preserves
the existing strict metadata validation rather than relaxing it. PDF is unchanged.
The browser regression uses a3000x2000 camera JPEG containing metadata and checks
the actual downloaded image has2048px maximum dimensions and no EXIF/ICC.

Form recovery cancels React's native reset, which otherwise cleared the selected
customer after a rejected action. Inputs and operation IDs survive failures; a
successful allocation explicitly clears the fields and issues its next operation.
Pending receipts remain recoverable after reload: verify existing bytes or reject
the reservation, both through authenticated, versioned named commands.

Integrated verification:

| Gate                                                      | Result                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| Empty reset / forward replay / schema check               | PASS;39 migrations,37 app tables,0 public relations                      |
| Unit                                                      | 54/54 PASS                                                               |
| Database                                                  | 48/48 PASS, including populated M8 upgrade and real append-only failures |
| RLS                                                       | 78/78 PASS with runtime SQL roles                                        |
| Concurrency                                               | 120/120 PASS,19 files, real separate connections                         |
| Financial golden                                          | 16/16 PASS:14 M9 cases plus two M8 FG-051 destination variants           |
| Real Storage                                              | 11/11 PASS across M5/M6/M7/M9                                            |
| Production browser                                        | Previous16 scenarios PASS; final M9 scenario1/1 PASS after fixes         |
| Format / lint / typecheck / production build / diff check | PASS                                                                     |

Commands: `pnpm db:reset:test`, `pnpm db:migrate:test`, `pnpm db:check`,
`pnpm test:unit`, `pnpm test:db`, `pnpm test:rls`, `pnpm test:concurrency`,
`pnpm test:golden`, `pnpm test:storage`, `pnpm test:e2e`, then focused
`pnpm test:e2e tests/e2e/m9-manual-payments.spec.ts` after browser fixes;
`pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check`.
Database suites ran sequentially because inherited outbox fixtures are shared.
No hosted transaction-pooler evidence or complete52-golden Finance Gate is claimed.

Reproduce: Node24.14.1, pnpm11.19.0, Next16.3.5, TypeScript6.0.3, Vitest5.0.0,
Playwright1.63.0, SupabaseCLI2.117.0, PostgreSQL18.6. DOCKER_CONTEXT=default;
standalone test port54331 with app_user_runtime/app_public_runtime/
app_system_runtime and separate migration credentials. Storage uses disposable
JABOTIOS_STORAGE_TEST_API_PORT=58321. Browser uses temporary project
jabotios-m9-e2e-4d6f on59321/59322, JABOTIOS_TEST_SUPABASE_WORKDIR,
JABOTIOS_E2E_PORT=3200 and JABOTIOS_E2E_PRODUCTION=1 after build.

The integrated browser run exposed the native form reset and camera ICC issues;
both were fixed as described above. Independent read-only finance review found
no remaining blocker, including final recovery and PNG encoding changes. All
eight normative identities remain unchanged; no dependencies were added.

Final coverage:344 applicable cases, zero remaining failures/skips. The browser
also proves lost-upload recovery after reload, explicit rejection of the pending
reservation, actual normalized-byte download and WORKER page/receipt denial.
The mobile390x844 screenshot `mobile.png` was inspected without horizontal overflow.
Initial browser failures were resolved, including selectors that must await actual
application error text rather than Next's unrelated empty route announcer.
Final implementation SHA: `a897c38d0dc1754e4e2211d7fd2cf39b120c1b6b`.
The following documentation closure records this SHA without runtime changes.

Non-goals: PSP/attempt/inbox/integration, reversal/restoration/correction/adjustment,
recurrence/analytics, automatic allocation or debt, bank setup, production/remote
actions. No dependencies or normative documents changed. Dedicated disposable
test providers only; user previews3100/55321/56321 are preserved. Both disposable
Supabase test providers were stopped after verification.
