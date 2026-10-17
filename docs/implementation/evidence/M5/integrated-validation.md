# M5 — Commercial quote milestone

Status: PASS;220 applicable cases, zero final failure/skip. Branch codex/m5-commercial-quotes. Approved plan v1.1-final SHA2566ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d. Normative documents unchanged.

## Delivered scope

Customer/qualified request → one commercial opportunity → revisions/items → exact BRL/HALF_UP and sealed presentation → deterministic private PDF → immutable manual or public acceptance. Management can create/edit draft lines/terms, revise, issue, reject/cancel, download, record manual acceptance, issue/view/revoke capability links and retry failed PDF delivery as OWNER. Anonymous users see only the sealed revision/PDF authorized by their link and can confirm one ACCEPT_QUOTE action. Public acceptance is a capability actor, never a fake USER/SYSTEM identity.

M5.1 de1eac10901ea402ecb11bfce22b102ff6b411c3. M5.2 5742cb84d83b11ee17674e455b2fd617aeb54251. M5.3 96be95624e40b022d638af1db0beb33a64e3a806. M5.4 final code SHA recorded in the closure ledger after commit.

## Integrated verification

| Layer                          | Applicable cases | Final evidence                    |
| ------------------------------ | ---------------: | --------------------------------- |
| Unit                           |               46 | PASS                              |
| Database                       |               36 | PASS                              |
| Runtime RLS                    |               58 | PASS                              |
| Concurrent connections         |               62 | PASS                              |
| Real Supabase Storage/Auth JWT |                5 | PASS                              |
| Browser                        |               13 | PASS — compiled production server |

Fresh15-migration replay:19 application tables,0 public relations. Populated14→15 upgrade uses the actual M5.3 command/transaction layer to create manual acceptance and READY issued PDF, hashes all rows/all columns in all19 tables before/after upgrade, and proves exact preservation. Supporting scripts are in M5.4. Earlier9→10,10→12 and12→14 populated upgrades are preserved in their slice evidence.

Actual app_user_runtime/app_public_runtime/app_system_runtime connections and helper roles are nonowner/NOBYPASSRLS. Tenant A/B, missing/malformed/empty/mixed context, role switching, membership/organization suspension, pooled reuse/savepoint/rollback, action/revision/expiry/revocation, public receipt ownership and helper/update boundaries are exercised. Public has only scoped column grants; no SALES or direct series authority. The exact errata helper coordinates public acceptance under organization→series locks. Concurrent accept/revoke/send/manual/double submit and deferred COMMIT failure prove one effect/atomic consumption. Snapshot/PDF content and history remain sealed.

Private real-provider Storage tests use colocated metadata and actual Auth JWT independently of BFF GUCs. Generated PDF delivery derives origin/hash only from the durable current SYSTEM claim, reserves/link before network, verifies actual bytes, and commits READY/audit/receipts/DONE atomically. Stale claims, unknown network result, expired reservation replacement and rollback preserve history. Controlled PDF font, digest, glyph and resource checks are documented in M5.2; public/management outputs are traced in the production bundle.

Commands: pnpm db:reset:test; db:migrate:test; db:check; test:unit; test:db; test:rls; test:concurrency; test:storage; lint; typecheck; format:check; build; test:e2e. The final E2E uses JABOTIOS_E2E_PRODUCTION=1 and the isolated Supabase workdir55321/55322; CI selects production mode after its existing build. The Windows dev-generated-manifest failure and test refinements are recorded in M5.4, not counted as passing runs. Browser worker polling respects durable retry/backoff and requires exact target READY+DONE, not first-attempt success.

Versions: Node24.14.1, pnpm11.19.0, PostgreSQL18.6, Next16.3.5, Vitest5.0.0, Playwright1.63.0, Supabase CLI2.117.0, real Storage1.79.36/provider PG17.6.1.171. Lockfile/pinned dependencies unchanged in M5.3/.4.

## Limits

No Field/Textile execution destination or M6 code, finance/analytics milestone, automatic quote email, production migration/deployment, live external email/provider activation, Git remote push/merge or remote CI PASS is claimed. Financial/analytics goldens are not applicable to this milestone. DEFERRED_FINDING-M5-SEC-001 requires inherited Next/source-map advisory remediation before production/security release. Hosted pooler, deployment encryption-key/observability/retention and release operational evidence remain the planned release gates. Public pages are no-store/no-referrer/noindex; access denial is verified by no sensitive presentation and PDF404 even when Next streams a not-found page withHTTP200.

Final manual and anonymous public browser flows passed; mobile390×844 screenshot visually inspected without clipping or horizontal overflow. All app triggers enabled after validation. Final implementation SHA is recorded in IMPLEMENTATION_STATUS and CONTINUATION after the atomic M5.4 commit.

Final validated implementation SHA: `18405ae36663b98c8b38d688b2062a9fbab631f0`. Documentation-only closure follows; no additional code change after the final gates.
