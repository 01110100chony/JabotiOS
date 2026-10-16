# M4.2 — protected invitation delivery validation

Plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final / SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Prerequisite: M4.1 PASS at `d4128fa300c6b357c98513b7ab07840d95b14053`.

Scope: authenticated awaited internal runner; implicit TLS SMTP invitation adapter; versioned encrypted invitation payload; exact-authority delivery eligibility; transactional invitation/outbox commit. References: Freeze §12, 02 E03/E45, 03 T03/T45/ASYNC and closed defaults; M4.2 plan gate.

## Changes and decisions

- `CreateInvitation` now atomically inserts its encrypted outbox row along with the invitation, root audit and receipt. Duplicate root operation returns the same invitation and message. Key/config failure rolls all four tables back.
- `IMPLEMENTATION_DECISION-ASYNC-003`: AES-256-GCM with random 96-bit IV and authenticated tenant/invitation/expiry/key ID. Recipient and token are encrypted; T03 remains hash-only. A versioned server key ring defines finite decryptUntil cutoffs. No empty secret table, dependency or generic purge was added.
- `IMPLEMENTATION_DECISION-ASYNC-004`: SMTP uses native Node TLS/socket APIs with implicit TLS >=1.2 and certificate checks; paired optional AUTH PLAIN; UTF-8 base64 text; stable Message-ID from persisted idempotency identity. Tests inject only a loopback socket. External provider deliverability has not been claimed.
- Shared processing deadlines reserve time: sends stop at30s, transaction work by40s, up to5s checkout/cleanup within45s. Individual SMTP calls abort at10s. PostgreSQL transaction/statement timeouts cap each transaction at5s and the remaining global window. Fatal connection termination destroys the client; no context-bearing connection returns to the pool.
- The runner awaits all deliveries/finalizations with allSettled, even if one finalization fails. Only aggregate counters or a sanitized 503 are exposed. Missing/wrong cron secret returns401 before DB/SMTP configuration. The exact internal route bypasses user-session refresh and authenticates itself.
- The restricted SQL helper resolves SEND/SUPPRESS/RETRY/STALE from the actual claim and invitation state. Suspended organization retries; revoked/accepted/expired invitation suppresses. SYSTEM receives no direct invitation SELECT grant.
- `PLAN_DEVIATION-M4-001`: a separate unrelated local Supabase project occupied54321/54322. Added optional `JABOTIOS_TEST_SUPABASE_WORKDIR` to the E2E wrapper and global setup so start/status/stop all address one isolated test project. Used a temporary config `jabotios-m4-e2e-cd3d` with ports55320/55321/55322; left the unrelated containers running. Default/CI behavior remains unchanged. No product/schema contract changed.

## Verification

- M4.2 migration applies over the populated M4.1 prefix; full9-migration fresh chain also passed,12 application tables and zero public relations.
- Unit coverage includes AES-GCM/AAD tamper, key retirement, expiry, header injection, real loopback SMTP dialogue, permanent rejection, live abort/timeout, route401, awaited success/503 and awaiting every in-flight effect despite another failure.
- Real runtime integration covers creation/retry/idempotency, encrypted persistence, no external call inside DB transaction, complete rollback, expired/revoked suppression, independent poison message handling, permanent failure, sealed payload, no direct SYSTEM invitation read, suspension/reactivation, real PostgreSQL deadline cancellation and connection cleanup.
- Integrated counts, complete regression, production build and final SHA are recorded at M4 closure.

Operational instructions, key/retention boundaries and provider limitations: [operations.md](operations.md).
