# M7.3 — Corrections, partial delivery and mobile execution

Status: PASS, including final integrated production browser15/15. Starting/M7.2 code
`1fa71c9`, branch `codex/m7-textile-operation`. Approved implementation plan
v1.1-final canonical LF SHA-256
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.

Contracts:02 E19–22/TEXTILE-01;03 T19–22/T40–41, TEXTILE/QEVENT/OBJECT/LINK;
Freeze linear Textile execution and no industrial scope. No normative changes.

Migration021 preserves ready-at history on cancellation, freezes initial input
using only pre-start scope facts and pre-start compensations, and permits only
authorized version advances for correction/final commands on closed operations.
It changes no applied migration. Current schema:36 migrations/33 app tables.

Named services implement CompensateQuantity, RecordFinalLoss, ReduceProductionScope,
ReduceScope, RecordDelivery, MarkReadyForDelivery, DeliverOrder and
CancelProductionOrder. Every protected effect and audit/receipt commit atomically
under organization/order locks. Exact quantities use six-place decimal transport
and bigint arithmetic; configured scale is checked without rounding.

Final quantities select the last applicable operation. Completed equations,
downstream input, final losses, ready≥0 and delivered≤agreed are revalidated for
every correction. Partial delivery does not close the order. Closing requires
all operations terminal and delivered=agreed for every item. Terminal correction
must preserve those equations and never reopens the order. Delivery compensation
requires recording-error evidence; replacement delivery must correct an existing
delivery at the same grain and cannot create delivery on a cancelled order.

Authenticated actions derive tenant from verified membership and authorize each
request. Mobile order/operation pages expose workers' assigned scope and minimum
customer context. Management can convert qualified requests/accepted quotes,
prepare orders, assign, pause, correct, reduce agreed scope and deliver. Private
uploads use the actual user's JWT directly against independent Storage policies;
finalization inspects exact bytes. Downloads reauthorize tenant/order/object and
return short-lived private links. No browser database/domain credentials.

IMPLEMENTATION_DECISION-TEXTILE-007: the correction UI selects at most100 explicit
original event IDs per transaction, retaining selection across100-row candidate
pages. The BFF resolves every ID against the authorized order and rejects missing,
duplicate or compensatory origins. Optional scope reduction is explicitly entered
in the same correction, with first-operation version and reason. Candidate
snapshots remount after new facts/version changes; failed requests retain inputs
and the same idempotency key. Customer selection has prefix search and pagination.
These are transport/UI bounds; no cap on persistent order items/operations.

Focused real PostgreSQL M7.3:10/10 PASS. Cases include partial delivery/open state,
exact final equality/no reopening, both sides of pre-start compensation versus
frozen input, explicit final-loss/scope atomicity, completed upstream/downstream
batch preservation, delivery-versus-loss race, evidence/replay/overcompensation,
cancellation history, worker management rejection, terminal recording correction
and forbidden replacement delivery. Prior focused M7.1/M7.2 cases also pass in the
full sequential regression.

Integrated gates already observed: unit54/DB44/RLS70/concurrency110/real Storage9
PASS. Empty replay and populated M6→M7 upgrade preserve prior rows and columns.
Format/lint/strict TypeScript/build/whitespace PASS before final browser closure.
Independent read-only review identified and closed explicit-ID pagination,
terminal scope correction, replacement delivery and stale candidate snapshot gaps.

Focused browser PASS exercises all five processing kinds through the assigned
worker UI, private evidence upload/download, sequential completion, partial
delivery/open state, exact closure, a correction batch across100-row pages,
two consecutive terminal corrections without reload, and cross-tenant rejection.
Extra historical effort-only rows are administrative pagination fixtures; they
are not used as authorization/conservation proof. Screenshots `m7-mobile.png` and
`m7-mobile-full.png` were inspected at390×844 with no horizontal overflow.

Resolved validation failures: the first browser attempt used the wrong legacy
CRM label; the first long pagination fixture exceeded its execution budget;
subsequent state assertions required waiting for committed server responses.
Mutations now explicitly revalidate board/detail before redirect. This matches
the bundled Next16.3.5 `revalidatePath` Server Functions contract in
`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/revalidatePath.md`.
Browser expectations use the same15s response window as the existing Field flow.

IMPLEMENTATION_DECISION-TEXTILE-008: Playwright supports an explicit validated
test port to preserve user preview3100. The inherited auth-callback test now
asserts the configured protocol/port rather than hardcoding3100 and preserves
the inherited localhost/127.0.0.1 loopback allowlist. External redirect rejection
remains enforced. No application Auth behavior was changed.

Environment: Node24.14.1, pnpm11.19.0, Next16.3.5, TS6.0.3, Vitest5.0.0,
Playwright1.63.0, SupabaseCLI2.117.0. Standalone PG18.6 on54331, actual
app_user_runtime/app_public_runtime/app_system_runtime. Real Storage uses exclusive
58321/58322; production browser uses exclusive59321/59322 and web3200. Existing
providers55321/56321 and preview3100 remain untouched.

No new dependency, production mutation, push, merge or deployment. No automatic
receivable, finance/analytics milestone, PCP/MRP/BOM/WMS/inventory/capacity/lots.
Inherited release finding M5-SEC-001 remains outside this milestone.

Final closure: unit54/DB44/RLS70/concurrency110/real Storage9/production browser15
=302 applicable tests PASS, zero final failures/skips. The integrated browser run
passes the corrected callback test and all prior milestone scenarios. Its earlier
hardcoded-port and over-strict loopback-origin expectations were test harness
failures; final application Auth behavior is unchanged. Formatting, lint, strict
TypeScript, production build and git diff --check PASS. No unresolved M7 finding.

Validated M7.3 code commit: `4994e454001ff06076393fdfdcf10795daed2140`.
The following closure changes documentation only. Exact changed paths are recorded
by `git show --stat 4994e454001ff06076393fdfdcf10795daed2140`.
