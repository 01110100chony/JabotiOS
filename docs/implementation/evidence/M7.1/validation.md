# M7.1 — Textile foundation validation

Status: PASS.

Authority: user authorized all M7 on 2026-10-17 and reaffirmed continuation.
Plan `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical LF
SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Starting revision `357d97e` (M6 closure), branch `codex/m7-textile-operation`.
The original clean detached M3 checkout was retained in Git; the M7 branch starts
directly from the completed local M6 branch. No merge, push or deployment.

## Scope and contracts

Freeze §§7/14;02 E19–22/E40–41 and TEXTILE conservation;03 T19–22/T40–41,
TEXTILE/QEVENT/OBJECT/LINK, T07/T12 final conversion XOR; common C-DB/AUTH/TX/TEST.
All normative hashes and three identical plan copies match the adopted baseline.

Four forward migrations015–018 add six tenant tables (33 total), close the
converted_order FKs/XOR and append-only facts/links, provide assignment-scoped RLS,
independent JWT Storage selectors, sealed draft definitions and active-file quota.
Named order/item/release/assignment and conversion commands write audit/receipt
atomically under organization→order/source locks. No ordinary Textile lifecycle,
quantity command, finance or UI is claimed in this step.

## Evidence already observed

- Targeted initial M7.1 transactions5/5 PASS; targeted RLS4/4 PASS.
- Actual isolated Supabase Storage9/9 PASS (all prior cases plus Textile): exact
  operation JWT authorization, byte upload/read, reassignment denial, READY sealing.
  Exclusive API58321/DB58322; harness stopped only its disposable project.
- M6/M7 upgrade tests2/2 PASS: all27 previous tables/columns preserved; empty
  replay,33 tables, no disabled application trigger.
- Unit52/52 PASS; strict typecheck, lint, format check, production build PASS.
  Build required an unsandboxed local subprocess after sandbox EPERM at TypeScript.
- Final new accepted-quote races/long snapshot and rejected-upload quota regression
  added after these initial runs; their final sequential result is recorded below.

The initial broad regression ran DB/RLS/concurrency simultaneously against the
shared disposable outbox and therefore had claim interference/timeouts. It also
exposed old prefix assertions expecting27 tables/no Textile columns. Prefix tests
now explicitly preserve their original object sets or assert the integrated33-table
schema. No constraint or authorization was weakened. Final suites run sequentially
after the repository's disposable54331 reset; these initial failures are not PASS.

## Decisions and review

- IMPLEMENTATION_DECISION-TEXTILE-001: human order number `OP-<full UUID>` follows
  the existing opaque-number strategy; tenant unique, no fiscal/sequential promise.
- IMPLEMENTATION_DECISION-TEXTILE-002: order row locks use the existing M6 pattern:
  runtime UPDATE policy permits only scoped named-command locks and WITH CHECK false
  forbids a real worker order write. No helper-role UPDATE grant was added.
- IMPLEMENTATION_DECISION-TEXTILE-003: provider functions are wrapped through their
  typed Textile attachment selector. Existing Storage policies are rebound explicitly
  because PostgreSQL policy expressions retain function OIDs after rename.
- Independent read-only specialist found snapshot-size compatibility, missing
  Textile customer/contact context, lock allowlist and historical-file-count issues;
  all corrected in services and forward migrations017/018 with regressions.

No Freeze conflict, deferred industrial feature or normative document edit.
Inherited M5-SEC-001 and hosted pooler/release evidence remain later gates.

## Final sequential result

Disposable reset and33 forward migrations PASS. DB44/44 and RLS69/69 PASS.
The full concurrency run passed89/91; the two new acceptance cases used an invalid
fixture template `v1` instead of the supported `quote-v1`. Correcting that fixture
gave M7.1 targeted7/7 PASS, covering all seven new cases; the prior84 cases passed
in the full run. No implementation failure remains. No skip is counted as PASS.
Actual Storage9/9, unit52/52, lint/typecheck/format/build/diff checks PASS as above.
The final broad integrated M7 regression will repeat these suites after M7.2/M7.3.
Migration018 fixes active attachment counting; the targeted regression proves a
rejected reservation leaves its historical link while its active count becomes0.
Final implementation SHA is recorded by the next step after the atomic commit.
