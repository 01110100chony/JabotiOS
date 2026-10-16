# M4 — Outbox operation and protected invitation delivery

The implementation remains a single Next.js deployment with PostgreSQL as its durable queue. No production deployment or external email account was activated by M4.

## Server configuration

- `DATABASE_URL` connects as `app_user_runtime`; `SYSTEM_DATABASE_URL` connects separately as `app_system_runtime`. Neither is an owner, helper role, superuser or BYPASSRLS credential. Migration credentials remain separate.
- `CRON_SECRET` is a random server secret of at least 32 characters. `GET /api/internal/outbox` compares `Authorization: Bearer <secret>` in constant time and returns 401 otherwise. It does not accept a tenant, claim, token or aggregate ID from HTTP. It is excluded from user-session refresh and authenticates itself.
- `vercel.json` describes the recommended minute wake-up. The provider's automatic header uses `CRON_SECRET`: [Vercel authentication documentation](https://vercel.com/docs/cron-jobs/manage-cron-jobs#securing-cron-jobs). [Configuration](https://vercel.com/docs/cron-jobs/quickstart) is versioned; hosting/plan validation and actual scheduling remain deployment gates. Cron only wakes durable work; it does not supply delivery guarantees.
- `SMTP_HOST`, `SMTP_PORT` (default 465), `SMTP_FROM` and optional paired `SMTP_USERNAME`/`SMTP_PASSWORD` configure implicit TLS SMTP with certificate validation (TLS >=1.2). A STARTTLS-only account needs an authorized adapter change; there is no plaintext production fallback. The socket injection is used only by the loopback protocol test.
- `INVITATION_DELIVERY_KEY_ID` chooses a key from `INVITATION_DELIVERY_KEYS`, a server-only JSON object mapping key IDs to `{key: <base64 32-byte random key>, decryptUntil: <finite ISO cutoff>}`. Use a secret manager, never source control. Invitation expiry must fit the chosen key's delivery window. Missing/retired keys fail closed; creation rolls back instead of silently omitting delivery.

## Invocation and failure behavior

The route awaits all claimed messages and their finalizations, including failures. Up to 20 are claimed in a short transaction with tenant/type ranking and SKIP LOCKED. Root KEY SHARE is acquired before queue row locks, and busy tenants are skipped. External SMTP runs after commit. No promise is left running as durability.

The invocation budget is 45 seconds: stop dispatch at 30 seconds, abort each SMTP call at 10 seconds or the dispatch cutoff, finish transaction work by 40 seconds and reserve up to 5 seconds for pool acquisition/cleanup. Database transactions carry the shared deadline, capped at 5 seconds with PostgreSQL transaction/statement timeouts; pool acquisition is bounded at 5 seconds. Hosting hard termination or process crashes leave durable claims to expire after 90 seconds. No lease renewal is used. Finite deadlines cannot promise scheduling under an unavailable host; the next wake-up safely resumes expired work.

Each invitation handler reads only its current claim, authenticates/decrypts the versioned envelope, and checks the exact pending invitation hash, recipient and expiry through a restricted helper. Revoked/accepted/expired work is suppressed. Temporary organization suspension retries. Unknown schema is TERMINAL and does not block independent messages. Generic exception details and SMTP replies are never logged. The route logs aggregate counts and stable failure markers only.

Transient failures retry at 15/30/60/120/240/480/900 seconds plus uniform 0–20% jitter, persisted in available_at. Eight attempts exhaust to TERMINAL. OWNER-only `ReplayOutbox` requires reason/version/operation ID; it retains identity, key, payload, cumulative attempts and generation, adding eight attempts. Inspect through `ReadyOutbox`, `OldestReady` and `OutboxFailures` DTOs, which omit payload, token, key and recipient. MANAGER may inspect, WORKER/PUBLIC may not. A successful SMTP DATA acknowledgement marks DONE; timeout after remote acceptance can cause a residual duplicate with the same Message-ID. Email is at-least-once, as allowed by Freeze §12. Financial effects are not enabled by this runner.

## Key lifecycle and retention boundary

The invitation token exists only as a SHA-256 hash in T03 and AES-256-GCM ciphertext in T45. Envelope AAD binds tenant, invitation, expiry and key ID. Recipient is encrypted too. No token appears in audit/receipts/status DTOs/logs/evidence.

Delivery/decryption stops at invitation expiry or key decryptUntil. T45 payload and dedupe identity are immutable; M4 does not delete ciphertext or claim that expiry cryptographically erases bytes. Retire old key IDs after every invitation using them expires and the approved backup/retention horizon allows key destruction. Do not remove a live key while invitations still need delivery. Validate rotation/destruction, retention basis and backup secret recovery at M16 before commercial use. No generic payload purge or extra secret table is introduced.

## Local evidence and limits

Tests use synthetic keys, isolated PostgreSQL runtime roles, a loopback SMTP server and injected delivery failures. Real provider authentication, deliverability, production pooler configuration and hosted cron scheduling have not been asserted. These require environment configuration and their later operational gates; they do not block the simulated M4 implementation gate.

`DEFERRED_FINDING-M4-001`: M2 exposes invitation domain commands but currently has no invitation creation/acceptance screen. M4 email deliberately contains the invitation code and expiry without inventing a nonexistent acceptance URL. A future authorized UI slice should expose the existing commands with verified-session and recipient checks; SMTP delivery does not imply that UI is implemented.
