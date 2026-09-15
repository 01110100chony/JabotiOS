# Opt-in Supabase test path

M0 keeps the default CI gate on the pinned standalone PostgreSQL container. The
local Supabase stack is an explicit opt-in path for later Auth and Storage
contract tests; it does not implement product authentication or storage policy.

Start the minimal local services with `pnpm supabase:test:start` and stop them
with `pnpm supabase:test:stop`. Both scripts invoke the project-pinned CLI via
`npx --no-install`; no globally installed Supabase CLI is required.

Realtime, Studio, local SMTP, S3 compatibility, vector storage, Edge Functions,
analytics, OAuth-server behavior and experimental schema tooling are disabled.
