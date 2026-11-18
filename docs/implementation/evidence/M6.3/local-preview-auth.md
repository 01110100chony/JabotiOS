# Local preview authentication — 2026-10-17

The preview must run from
`C:/Users/garot/.codex/worktrees/1b55/JabotiOS` on `127.0.0.1:3100`.
The existing local Supabase project is `jabotios-m6-e2e-1b55`, API55321 and
PostgreSQL55322. It already contains six synthetic Auth users and matching tenant
memberships; no new hosted Supabase project, account or seed was required.

Root cause: `src/server/auth/supabase.ts` requires `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` in the Next server process. Only `.env.example` existed.
Prior test/preview wrappers injected their environment transiently; an ordinary
`next dev` launch did not inherit it. Inspection found that unconfigured checkout
running on3000, while3100 had no listener. This is a local launcher/environment
problem; `AUTH_CONFIGURATION_MISSING` remains unchanged.

Fix: create ignored `.env.local` in the project root using the existing local
Supabase CLI status. It sets the two required Auth variables, the three separate
USER/SYSTEM/PUBLIC runtime database URLs for that same provider database, the
server-only Storage inspection key and a random local cron secret. Values are
not in this document, source code or Git. `.gitignore` already covers `.env.local`;
`git check-ignore .env.local` passed. No `NEXT_PUBLIC_` administrative key exists.

Stopped only this checkout's unconfigured Next process. Started the real compiled
server with `pnpm start --hostname 127.0.0.1 --port 3100` from the project root,
letting Next load `.env.local`. The pinned Next16.3.5 local environment-variable
guide confirms root `.env*` loading and process-environment precedence.

Verification used the real Supabase Auth password endpoint and SSR cookie
adapter with the publishable key only, not a mock or administrative client:

- `one@example.test` authenticated with the already supplied synthetic password;
  `auth.getUser()` verified the identity against the same local Auth instance.
- The matching database membership is ACTIVE OWNER in `equipe-unica`.
- Authenticated GET `/o/equipe-unica/jobs`:200, no redirect.
- Authenticated GET `/o/equipe-unica/calendar`:200, no redirect.
- Authenticated protected file route with a nonexistent object:404 rather than
  401/500, proving the actual server Auth configuration and cookie verification.
- Anonymous GET jobs:307 to the login boundary. Authentication remains enforced.
- The server was left listening on3100. No provider reset or re-seed was performed.

Browser-tab control was rejected by the browser URL security policy. No alternate
browser/CDP workaround was attempted; the checks above are actual HTTP/Auth
integration tests, not a claim of visually operating the user's browser tab.
Existing M6 browser-test artifacts and implementation were preserved.

To restart locally, keep Docker and this Supabase project running, then run the
same start command in this checkout. Build first if application code changed.
Do not point these synthetic credentials at a hosted or production project.
