# Remediation backlog — 2026-10-28/29

Status: local audit and prioritized bounded corrections complete.627 selected
tests pass. Confirmed fixes and exact evidence are tracked in
SECURITY_INTEGRITY_AUDIT.md. No confirmed unfixed P0/P1 is currently identified;
this is not a claim of complete security or release approval.

Priority order: first close hosted isolation, runtime/secret/log/TLS and recovery
release gates; next validate global abuse controls and Auth availability; then
measure residual accumulated-data performance and session-renewal deployment
evidence. CI pinning and broader PDF-scope review are preventive lower-priority
work. A release gate denotes missing evidence, not a demonstrated P0 exploit.

| ID / priority                      | Impact and current evidence                                                                                                                                                                                                | Dependencies / change risk                                                                                            | Objective acceptance                                                                                                                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M14-PERF-001 / P2 residual         | Confirmed repeated reads fixed:101 same-debt origins202→2 reads,52.785s→2.640–4.087s locally. Broader accumulated whole-tenant aggregate capacity remains unproved                                                         | Synthetic multi-debt/size measurements and actual hosted runtime plans; medium financial compatibility risk           | Preserve exact audits/final DB validation and all52FG/races; measure accumulated organizations and concurrency with explicit latency budget; no increased timeout                                     |
| SEC-RLS-HOST / release gate        | Direct local PostgreSQL is not the hosted transaction pooler; misconfigured roles/context could invalidate tenant isolation                                                                                                | Authorized separate hosted test environment; production changes outside this task                                     | Actual deployment runtime is not owner/superuser/BYPASSRLS; transaction-local same-handle A/B/context/pool/savepoint/membership/assignment/capability/Storage negatives pass in deployed pooling mode |
| SEC-RECOVERY / commercial gate     | No current audit proof of continuous DB+object recovery, role/secret/config restore or adopted retention; local test PASS cannot establish recoverability                                                                  | M16 authorization, responsible operator and policy/legal decisions; no destructive production drill                   | Recover manifest/checksums and DB references, record RPO/RTO, restore isolated environment, keep integrations suspended until reconciliation; approved policy covers protected classes                |
| SEC-AUTH-LIMIT / P2                | Limiter remains per-process/address-email pair; distributed bursts or rotated keys are not globally limited; saturation denies unseen keys                                                                                 | Verify actual provider/ingress controls; small tenant-aware solution within current architecture only                 | Reproducible deployed two-instance/rotation test; account and provider protection documented; bounded memory and legitimate-user behavior preserved; no invented Redis service                        |
| SEC-COOKIE-HOST / release evidence | SEC-010 code correction sets HttpOnly/production Secure at all3writers, verified with actual SDK; hosted TLS and already-issued cookies remain outside local proof                                                         | Hosted synthetic browser and session renewal; no actual deployment in this task                                       | Verify login/refresh/callback/logout/Storage over production HTTPS; no persistent auth cookie in document.cookie; existing sessions receive flags at renewal/new login                                |
| SEC-AUTH-AVAIL / P2 reliability    | Actual Auth504 was observed during earlier browser/Storage failures. Attribution to every failure is unproved; later manual zero-value rejection also stayed pending beyond15s. SEC-011 corrects credential messaging only | Measure resource/connection saturation and provider/request logs in an authorized environment; no secrets in evidence | Reproduce outages/pending responses and recovery; no false success, useful generic feedback, stable request latency and no masking retries                                                            |
| SEC-CI / P3                        | Actions use mutable major tags; no explicit advisory audit gate; no compromise demonstrated                                                                                                                                | Normal CI maintenance and dependency policy                                                                           | Pin verified action SHAs and add an intentional advisory policy with useful failure evidence; no suppressed audit failures or broad automatic major upgrade                                           |
| SEC-CI-REMOTE / release evidence   | SEC-014 fixes the observed EXP missing-workdir and aggregate20-minute budget defects locally; no new remote CI has run                                                                                                     | Publishing code/dispatch is outside the no-push task; maintain current foundation required-check identity             | After separately authorized publication, all quality/DB, Storage and browser jobs and strict foundation pass on the actual new SHA; no skip/cancel accepted as success                                |
| SEC-HOSTED-LOG / release evidence  | Public-capability URL/log redaction and production runtime/ingress behavior not observed here; source hides/referrer-restricts protected paths                                                                             | Hosted synthetic environment and provider settings; no real tokens in evidence                                        | Prove no pure capability/provider secret in application/provider logs; verify actual Node security baseline, XFF/XFH overwrite, TLS, no-store/no-referrer/nosniff and protected downloads             |
| SEC-PDF-SCOPE / P3                 | Structural checks do not prove all external PDFs harmless; no full sanitizer/scanner is implemented or promised                                                                                                            | Preserve restricted file types/attachment delivery; external scanner remains deferred under Freeze                    | Keep byte/CPU/memory/decode bounds and attachment headers verified; reconsider only under authorized wider office/ZIP/public-upload scope                                                             |

SEC-008 inbox identity is confirmed and corrected, not an unconfirmed backlog
item: two original failing real-PostgreSQL regressions now reject mismatched effect
and restoration-origin identities. No live PSP activation is authorized.

SEC-009 implements2U actual debt reads for U distinct debts, exact intermediate
audit deltas and final raw/allocated/outstanding comparison. Its context-loss
rollback and multi-debt/partial-origin tests pass; full integrated evidence is
recorded in the audit. Wider performance claims remain deliberately open.

SEC-012/013 are corrected in the isolated branch: local provider cookie families
are independent and malformed cookies no longer block recovery through login.
The existing3260 checkout is untouched. The exact deleted-cookie incident is not
retrospectively proved; ordinary hosted names remain compatible, local sessions
require a fresh login and pending local PKCE flows restart. Never import or remove
ambiguous legacy sessions as if they belonged exclusively to one project.

No actual Vercel XFF spoof/CSRF bypass was demonstrated: official Vercel behavior
overwrites forwarded identity headers, and Next's documented Origin/Host check is
present. Unverified self-hosted ingress must not be mislabeled as a confirmed
production vulnerability. Likewise authorized short signed URLs are part of the
frozen contract and intentionally do not promise immediate revocation.

The seven-category0–10 evidence rubric and pilot decision are recorded in
SECURITY_INTEGRITY_AUDIT.md. Completion of the audit does not close these
commercial release gates or authorize a production mutation. New infrastructure,
domain semantics and future milestones still require their applicable authority.
