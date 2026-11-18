# LAN-001 — local phone testing

Authorized by the user's request to make the current local jabotiOS accessible
from a phone on the same network. This is a bounded physical test harness for
the already approved v1.1-final plan's M14.3 build artifact, not M15/M16 activation
or an amendment to product architecture. Start SHA: `a179bdb`.

## Scope

- LAN-001.1: generate short-lived local CA/server certificates using the installed
  OpenSSL; keep private material outside Git under the user's temporary folder.
- LAN-001.2: one temporary Node HTTPS gateway bound to an explicit private IPv4
  assigned to this PC. Next stays on loopback. Use fixed loopback upstreams;
  forward only required Auth and Storage object routes plus application routes.
  Never expose PostgREST, database, provider admin or a generic proxy endpoint.
- LAN-001.3: launch the existing production build with the real local runtime
  SQL roles, the gateway HTTPS origin as SUPABASE_URL and a process-local trusted
  CA. Cookies and browser Storage URLs then use the same phone-reachable origin.
  Preserve JWT/RLS, Host/Origin checks, private response headers and byte streams.
- LAN-001.4: verify TLS/negative routes/streaming with real local sockets, then
  smoke-test login and current report access against the existing disposable
  provider without resetting or reseeding it. Give Android/iPhone certificate
  trust and narrowly scoped Windows firewall commands, with a removal command.

## Non-goals and preservation

No application/domain change, migration, dependency, cache, extra product
deployment, broad certificate validation bypass, router forwarding or public
hosting. Do not install OS/phone trust silently. M14 remains complete and its
523 tests are not re-counted as new evidence. Pre-existing user E2E screenshot
changes stay untouched and unstaged. Existing local preview processes survive.

## Acceptance

Use Node24/Next16.3.5 and installed OpenSSL. Run the helper's focused socket tests,
repository formatting/lint and strict typecheck. No application build/schema
change requires a database reset or full domain suite repetition. Record actual
commands, source SHA, live checks, certificate fingerprint and phone-validation
limits in `docs/implementation/evidence/LAN-001/validation.md`; exclude keys,
tokens, private payloads and unstable signed URLs. Commit only support files.
