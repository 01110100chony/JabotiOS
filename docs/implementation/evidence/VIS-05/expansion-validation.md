# VIS-03B / VIS-04 / VIS-05 — visual expansion validation

## Authority and scope

- User approval on 2026-09-25: proceed with the approved pilot direction and remove the small magenta corner mark. Both corner pseudo-elements were removed; magenta remains on active navigation, focus and primary actions.
- Start: `codex/vis-pilot` at `7bbfe7a1581370bafff62a4b57512eb88b201186`, clean worktree. Visual plan: `FRONTEND_VISUAL_DIRECTION_PLAN.md`, SHA-256 `9ff24bd2515bf105df194c2674063e879c9a5174947456b13aa88c3fe2884760`, sections I, L and M.
- No new command, Action, query, table, migration, package, client component or authorization path. Customer Detail, Intake and Catalog remain server-rendered pages. Existing form field names, operation IDs, expected versions, URLs, filters, pagination and role checks are preserved.

## Captures

All fixtures are synthetic in isolated `jabotios_test` / local Supabase Auth. Chromium captured full pages unless stated otherwise. `tests/e2e/vis-expansion.spec.ts` writes these files when `VIS_EXPANDED_CAPTURE=1`.

| Capture                                                                        | Viewport | State                                                              |
| ------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------ |
| [Customer Detail](screenshots/01-customer-detail-desktop.png)                  | 1440×900 | Active business customer and cadastral facts                       |
| [Customer Detail populated](screenshots/02-customer-detail-filled-desktop.png) | 1440×900 | Contact and service location added                                 |
| [Customer Detail mobile](screenshots/03-customer-detail-mobile.png)            | 390×844  | Facts, contact, location and archive actions                       |
| [Contact form mobile](screenshots/04-customer-detail-form-mobile.png)          | 390×844  | Disclosure open                                                    |
| [Catalog](screenshots/05-catalog-desktop.png)                                  | 1440×900 | Two rows: exact `R$ 1.234.567,89`, no fixed price, UN and M scales |
| [Catalog editor](screenshots/05b-catalog-editor-desktop.png)                   | 1440×900 | Versioned edit and secondary archive disclosure                    |
| [Catalog mobile](screenshots/06-catalog-mobile.png)                            | 390×844  | Stacked comparisons without horizontal overflow                    |
| [Catalog long form and error](screenshots/06b-catalog-form-error-mobile.png)   | 390×844  | Open creation form and supported error-query presentation          |
| [Intake](screenshots/07-intake-desktop.png)                                    | 1440×900 | New unassociated request and operational list                      |
| [Intake mobile actions](screenshots/08-intake-mobile.png)                      | 390×844  | Association, qualification and close reason/action visible         |
| [Intake qualified mobile](screenshots/09-intake-qualified-mobile.png)          | 390×844  | Qualified request with associated customer                         |

The status labels say “Nova” and “Qualificada”; filters have a separate selected state. The Catalog table exposes code/name, type, unit/scale, price and edit action without opening individual rows. The BRL formatter uses the existing exact minor-unit string and string grouping, without `Number` conversion.

## Functional and accessibility checks

- M3 end-to-end customer → contact/location → catalog → request → qualification, tenant isolation and WORKER denial remained asserted. The expansion test also asserts versioned catalog editing, exact displayed price, no-price item, customer association at qualification, `aria-current`, keyboard Enter on the disclosure and no page-level horizontal overflow at 390px and 320px.
- Shared shell retains skip link, main landmark, one page heading, active navigation and mobile drawer. Repeated edit controls have item-specific labels. Error presentation uses `role=alert`. Native details/summary controls work with keyboard. Textareas were included in the visible-focus selector; reduced-motion behavior remains in the shell.
- Desktop and mobile screenshots were reviewed. Physical browser zoom at 200%/400% and native screen-reader speech were not run on this host; 320px reflow is the automated narrow-width proxy. These remain manual acceptance checks.
- Catalog's existing 50-customer selector limit in Intake, centavo-based price entry, JSON checklist input, and domain-error transport remain outside this visual scope. The form now states standard unit scales (`UN` 0, `M`/`KG` 3, `H` 2), avoiding an invalid M/0 test fixture.

## Gates and reproducibility

| Gate                                               | Result                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | PASS                                                                      |
| `pnpm build`                                       | PASS, Next.js 16.3.5 production build; all M3 routes dynamic server pages |
| `pnpm test:unit`                                   | PASS, 27/27                                                               |
| `pnpm test:db`                                     | PASS, 24/24 on repeat                                                     |
| `pnpm test:rls`                                    | PASS, 32/32                                                               |
| `pnpm test:concurrency`                            | PASS, 18/18                                                               |
| `VIS_EXPANDED_CAPTURE=1 pnpm test:e2e`             | PASS, 13 passed; one opt-in M3 baseline capture skipped                   |
| `pnpm db:check`                                    | PASS, PostgreSQL 18.6, 11 app tables, 7/7 migrations, no public relations |
| `git diff --check`                                 | PASS at closure                                                           |

The E2E wrapper recreated its explicitly isolated test database, applied all seven forward-only migrations and used the actual local Auth fixture. DB/RLS/concurrency gates used the existing `jabotios_test` test database and runtime roles from the M3 harness. The first DB gate after restarting local Supabase timed out in one catalog schema test; an unchanged repeat passed 24/24. A separate expanded E2E attempt used the invalid fixture `M` with scale `0`; the required contract scale is `3`. Correcting that fixture and rerunning passed 13/13 active tests. No application command or schema was changed for either test failure.

One later E2E capture run overlapped format/lint/type checks and hit browser/navigation timeouts under local load. The same final source reran with E2E alone and passed all 13 active tests. The last capture set and `client-js.json` came from that passing isolated run.

Fresh-context Next dev JavaScript on `/o/equipe-beta/customers`: [VIS-03A pilot](../VIS-03A/screenshots/final/client-js.json) 14 chunks / 786,629 encoded bytes; [VIS-05 expansion](client-js.json) 14 chunks / 786,629 encoded bytes. This is a coarse dev transfer measurement for the shared pilot route. No new Client Component was introduced by VIS-03B/VIS-04; it does not substitute for a production bundle comparison.

Closure: atomic implementation commit on `codex/vis-pilot`; `git rev-parse HEAD` gives its full SHA after commit. Tailwind + shadcn/ui is to be reassessed before M5 visual implementation, as specified in section K of the visual plan.
