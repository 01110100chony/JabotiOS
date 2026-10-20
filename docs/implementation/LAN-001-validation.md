# LAN-001 validation — 2026-10-20

Source: a179bdbdee3104930b216620d97eb2aa1cf02aa9. Support tooling only;
M14 application build and disposable database preserved.

- Node 24.14.1; OpenSSL 3.6.1; Next 16.3.5.
- `node --test scripts/dev/lan-preview.test.mjs`: 5 PASS. Sandbox process
  restriction required an approved execution outside the process restriction.
- `pnpm lint`, `pnpm typecheck`: PASS.
- Strict TCP HTTPS with the generated CA: HTTP 200, authorized TLS, presented
  certificate matches generated leaf. Avast interception had previously
  substituted the certificate; check passed after user disabled Avast.
- Live form login OWNER and report access: PASS. Live WORKER login and finance/all
  exports forbidden (403): PASS. Default WORKER operational export remains allowed.
- Internal outbox, PostgREST and Auth admin paths: 403.
- Real socket tests cover trusted/untrusted TLS, streamed bytes, secure cookies,
  Origin and forwarded-header handling, public CA download and private-key denial.
- Existing signed PDF download was not checked live. No fixtures were added.
- No Windows certificate trust, router or antivirus configuration changed by agent.
- Firewall rule creation was rejected by automatic review; no rule was created.
  Phone network access and iPhone certificate trust await user verification.

Preview: https://192.168.100.15:3253/login
Public CA: https://192.168.100.15:3253/__lan/ca.cer
CA SHA256: D6:F8:B4:82:94:5B:63:C9:EB:96:CC:7C:DB:59:21:39:AA:21:0E:90:C8:E6:48:22:4D:59:17:5E:43:B2:20:1D

## Reproduce

From this checkout in PowerShell:

```powershell
$env:DOCKER_CONTEXT='default'
$env:JABOTIOS_TEST_SUPABASE_WORKDIR=Join-Path $env:TEMP 'jabotios-m14-e2e-b3e3'
node scripts/dev/lan-preview.mjs --host 192.168.100.15
```

Requires the existing build and running disposable provider. Ctrl+C stops this
preview. Private certificates stay in the user's temporary directory outside Git.

If needed, user runs PowerShell as Administrator to allow only this LAN:

```powershell
New-NetFirewallRule -DisplayName 'jabotiOS LAN 3253' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3253 -LocalAddress 192.168.100.15 -RemoteAddress 192.168.100.0/24 -Profile Any -InterfaceAlias 'Ethernet 2'
```

Remove afterwards: `Remove-NetFirewallRule -DisplayName 'jabotiOS LAN 3253'`.

On iPhone, install the public CA profile and enable its full trust in Settings >
General > About > Certificate Trust Settings. Apple instructions:
https://support.apple.com/en-gb/102390 . The phone must use the same local network.
