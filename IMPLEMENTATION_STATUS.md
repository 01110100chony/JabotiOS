# IMPLEMENTATION STATUS — jabotiOS

## CLOUD-20261118 — IN_PROGRESS

- Autorização: pedido do usuário nesta conversa e texto anexado em 2026-11-18; homologação Cloud sintética, correção dos erros A/B/C, testes, commits, push e PR. Corte de produção e recursos pagos exigem decisão específica.
- Plano de execução: `docs/implementation/CLOUD_STABILIZATION_PLAN.md` v1.0 (a registrar nesta branch); plano principal `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, SHA-256 LF `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`. Freeze, contratos e `AMENDMENT_AI_PILOT_v1.md` prevalecem.
- Branch/worktree: `codex/cloud-stabilization`, `C:\Users\garot\.codex\worktrees\8f21\JabotiOS`; SHA inicial `42b287c3080a05da6be0b55348ac32386b99bbeb`, igual a `origin/main` após fetch em 2026-11-18. Árvore inicial limpa. `codex/vis-pilot` permanece separada.
- Contratos-alvo: Next.js App Router e PWA do Freeze; 03 tenancy/RLS, transação no mesmo handle, papéis runtime e Storage; M4 inbox/outbox; M5 arquivos/quotes; M17 gates de release. O hash LF do resumo pós-Freeze atual difere da identidade histórica no AGENTS.md porque incorporou `AMENDMENT_AI_PILOT_v1.md`; contagens normativas não mudaram.
- Passo ativo: CLOUD-00 preflight, plano detalhado, ambiente local e disponibilidade de Supabase/Vercel. Nenhuma migration, deploy ou dado de produção alterado.

## INT-20261117 — IN_PROGRESS

- Integração autorizada no PR #1, branch `codex/worktree-d515-snapshot`, base
  `d713c1996a173c614b8d902877d61299df370633`, contra `main` `5004b86`.
- Autoridade: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
  SHA-256 LF `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`;
  `docs/audits/HARDENING_EXECUTION_PLAN.md` v1.0 para SEC. Freeze e contratos
  pós-Freeze prevalecem. Objetivo: revisar SEC e VIS, integrar somente o que
  preserve fluxos e invariantes atuais, testar e atualizar o PR.
- Superfícies: SEC em autenticação, financeiro, arquivos, CI, dependências e
  testes; VIS em revisão de compatibilidade. Sem migração, novo objeto de banco,
  mudança normativa, novo milestone ou substituição de fluxos atuais.
- Conclusão: revisão adversarial, conflito resolvido, gates pertinentes,
  diff limpo, SHA final e PR atualizado; exclusão VIS exige justificativa.

## Active authorization — SEC hardening (2026-10-28)

- Status: `COMPLETE_LOCAL`; the supplied audit and safe corrective work are
  complete. Hosted/production readiness and a new remote CI run remain unverified.
- Final implementation SHA: `233a7c8b6dc53d2419cb01af36586baa936e9521`;
  browser/build application checkpoint `dda14fcf41ed44926eeec5d3c302b0a2923a6fd7`,
  Auth recovery `a41d41d`. The final YAML-only change scopes CI result variables;
  actionlint passes. No application/DB change follows the tested checkpoint.
- Final selected tests:627 distinct PASS; unit106,DB67,RLS128,golden106,
  concurrency174,actual Storage11,production-browser35. Browser zero retries,
  flaky or skips. All52FG/44MC mapped;63 migrations/50 tables and actual three
  non-owner/non-superuser/non-BYPASSRLS runtime roles verified. Strict
  format/lint/typecheck/build and git diff --check PASS, without relaxed limits.
- Fourteen findings corrected locally, including local provider cookie collision,
  malformed-session login recovery and the demonstrated EXP/CI missing-workdir
  plus20-minute aggregate-budget failures. Mandatory foundation still requires
  all three CI jobs; no remote PASS is claimed. Prior failed attempts retained.
- Changed surfaces: exact Node/Next/test dependency patches; auth Actions/login,
  shared cookie policy/SSR/proxy/limiter; pool idle errors; PDF inspection;
  financial withdrawal/inbox guards; focused unit/concurrency/browser tests;
  CI preparation/workflow. Full file/case/command identities are recorded in
  `docs/audits/evidence/security-integrity-20261028.json`.
- Deliverables: `docs/audits/SECURITY_INTEGRITY_AUDIT.md` and
  `docs/audits/REMEDIATION_BACKLOG.md`;627-case evidence, residual priorities,
  seven-category0–10 rubric and no commercial-pilot approval. No normative/schema
  change or new milestone.95 historical PNG hashes verified;47 generated
  replacements archived and originals restored. Existing3260 preview untouched.
- Own disposable providers stopped; own PostgreSQL stopped with volume retained;
  original resources/worktrees preserved. Raw synthetic logs remain in ignored
  test-results and the task TEMP archive. No push/merge/deploy/production/realPSP.

### SEC execution trail (historical checkpoints; final status above)

- Bounded plan: `docs/audits/HARDENING_EXECUTION_PLAN.md` v1.0; underlying approved
  implementation plan v1.1-final canonical LF SHA256
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Starting SHA: `ae9e0a740ed616cbde8772007ddbc6fd0dced4ce`; clean local M14/EXP-07
  base. Exclusive managed worktree `jabotios-security-hardening/JabotiOS`, branch
  `codex/jabotios-security-hardening`. All normative identities and plan copies
  verified with LF canonicalization; 50 tables/63 migrations, 52 FG/44 MC baseline.
- SEC-00 preflight complete; SEC-A/B/C read-only specialist reviews under §17;
  coordinator alone writes and runs mutating tests. Prior EXP execution rules
  describe that completed task and confer no push authorization here.
- Allowed: confirmed safe P0/P1 and narrowly related small P2 corrections within
  existing contracts, regression tests, synthetic isolated validation, audit and
  remediation documents, local atomic commits. No new product milestone.
- Reserved disposable PostgreSQL namespace `jabotios-security-20261028` port54481;
  independent E2E64721/64722/app3271 and Storage64821/64822. Inherited resources
  preserved; verify each destination before any reset or migration.
- Scheduled duplicate `jabotios-security-integrity-hardening` is PAUSED because
  the user moved this execution to now. No push/merge/deploy/production/real PSP.
- Completion requires actual gates, recorded limitations, independent review,
  both requested deliverables and clean diff. No current PASS claimed.
- SEC-D core commits: `fd55b6f` patches the Node/Next/test dependency graph;
  `bf2ce8b` corrects logout, bounded login memory, idle pool errors and nested PDF
  inspection. Original regressions fail, corrected focused10/fullunit75 and
  format/lint/typecheck/production build PASS; registry advisories zero.
- SEC-B/C evidence: DB67,RLS128,golden106 PASS. Original concurrency168/170 PASS;
  the two new scaling regressions fail at20/202 debt reads for10/101 origins.
  The101-origin reversal took52.785s; balances were correct. Minimal2U scoped
  transaction-local audit calculation plus actual final DB comparison is now
  being validated; no L-FIN lock/policy/schema/invariant change.
- SEC-B identity: real PostgreSQL/fake-provider regression proved a different
  already-applied reversal resource could incorrectly complete a new inbox row.
  Stable reversal/restoration resource identity is now checked before applying;
  no production PSP adapter/endpoint is enabled. Final regression remains pending.
- Initial final Storage9PASS/1FAIL/1SKIP and browser32PASS/2FAIL are retained.
  Auth504 transport responses were observed; no speculative root cause or PASS
  is claimed. Repeat separately with unchanged limits after financial validation.
- 2026-10-29 continuation: user explicitly requested all impactful security
  problems be treated. Financial correction `3b917e4` passed all7 focused real-PG
  regressions; original identity negatives fail2/2. Cookie/availability correction
  `c35db8b` passed16 focused cases (actual SDK server/route/refresh/PKCE, outage and
  logout); original cookie6/6 and retryable-login3/6 failed. Three SSR writers now
  use HttpOnly/production Secure; no persistent browser Auth client is introduced.
- Integrated current-source lint/typecheck/unit88/build PASS. Full current
  financial DB/RLS/golden/concurrency and isolated Storage/browser repeats remain
  in progress. All normative LF hashes and three plan identities reconfirmed;
  final registry audit has zero known advisories. No release approval is implied.

## FOREST-6–9 — PASS (2026-10-30)

- Pedido direto: contraste localizado, calendário por datas, gráficos e posterior
  enquadramento do estado vazio. Plano v1.0 em
  `docs/implementation/FOREST_CALENDAR_CHARTS_PLAN.md`.
- Base limpa `3c98431869a97d1729d8b5b4303d8c610ab4d625`; mesma branch. Plano
  principal v1.1-final/hash LF preservado. FOREST-6–9 implementados e validados;
  enquadramento também corrigido. Código/planos/testes em14 arquivos:
  `a3d55badf1ab65a33ced798b63efa05cd7c4774a`. Fechamento seguinte documental.
- Query nova limitada à leitura de tabelas existentes sob USER/RLS; nenhuma
  mutation/migration/policy/métrica ou dependência autorizada.
- Unit104/104 + repetição final4/4; SQL/RLS5/5 em banco exclusivo54425/schema63;
  browser8/8; format/lint/typecheck/build/diff PASS. Revisão independente PASS.
- 12 capturas e limites em `docs/implementation/evidence/FOREST-6-9/validation.md`.
  Preview3300 preservado; sem IA paga, mutações no preview ou deploy.
- Banco descartável exclusivo encerrado e volumes removidos após as provas.

## FOREST — VISUAL_SCOPE_PASS (2026-10-30)

- Autorização visual direta do usuário; plano v1.0 em
  `docs/implementation/FOREST_INTELLIGENCE_PLAN.md`; base limpa
  `40b085079acf379ffcd9d9f01e2653d69bcad6c3`, branch `codex/forest-intelligence`.
- Plano principal v1.1-final, SHA LF
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- FOREST-0–5 concluídos no escopo visual: temas, shell/ícones, ASCII, home,
  copiloto, módulos, revisão e evidências. Código/testes/script/plano:17 arquivos,
  commit `64bc01a75c346d0b6e52fcd0abd75791e5fe4847`; fechamento seguinte é documental.
- Unit100/100 (um worker); browser6/6 em leitura de domínio; format/lint/typecheck
  PASS. Build final PASS. Contraste26/26;32 screenshots.
- Revisão independente PASS após contraste de controles e seletor da home
  corrigidos. Evidência: `docs/implementation/evidence/FOREST/validation.md`.
- Somente apresentação, testes/harness e evidências; nenhum src/server,
  migration, dependência, fórmula ou tool alterado. Provider exclusivo falhou
  por Storage unhealthy; mutações/Storage e inferência paga não revalidados.
- Preview3300 persistente, provider sintético EXP preservado. COP e milestones
  anteriores mantêm suas classificações; nenhum push/merge/deploy.

## COP — PART 1 DELIVERED / PART 2 OPEN (2026-10-29)

- Part1 code/test/evidence SHA:248a96d3edc642b42cb7afcfcbd22461e104b11e.
  COP-0 amendment/assessment/plan commit:f9df19b. Following closure is documentation
  only.43 changed/new files scanned against configured secrets:0 matches; ignored
  .env.local confirmed. Final working tree clean before this closure.

- COP-0 PASS; COP-1 core PASS. COP-2/COP-3 implementation + backend verification
  delivered; authenticated UI acceptance remains open. COP-4 PARTIAL, not a release.
- User explicitly authorized segmentation. Exact continuation, failures and commands:
  docs/implementation/evidence/COP/validation.md. No milestone marked fully complete
  without browser/relevant remaining evidence.
- New server AI module, authenticated actions, dedicated copilot page, home/sidebar
  entry, read-only tools and signed expiring customer proposal. Existing CreateCustomer
  remains the sole writer. Decisions is a separate typed read selector, not a chat LLM.
- 35 focused mock/action tests PASS;7 real runtime/RLS tests PASS;10 selected inherited
  CRM/attention tests PASS. Typecheck/lint/format/build/diff checks PASS. Broad unit
  run99/100 with inherited file-parser timeout; full goldens not approved (see evidence).
- Real API evidence: Luna inference/fixture/CRM; Claude fixture; Decision-1 selecting
  an actual JabotiOS read. Gemini stopped per user; Jev/direct OpenAI not tested.
- Dedicated UI provider failed Storage health before browser tests. No authenticated
  screenshot or usable preview claimed. Visual API report explicitly identified as
  a report, with raw trace JSON retained; no simulated UI success.
- No new migrations/tables/entities/dependencies;63 existing migrations reproduced
  in exclusive test PostgreSQL. Independent read-only review findings fixed.
- Local .env.local contains server-only AI credentials, ignored by Git. DB/Auth for
  usable preview remain part2. No other sessions' previews reset or changed.

- Pedido direto autoriza análise, implementação experimental, env local e smoke pago
  pequeno. Sem merge/push/deploy. Plano AI_COPILOT_PLAN.md v1.0.
- Base ae9e0a740ed616cbde8772007ddbc6fd0dced4ce, limpa; codex/operational-copilot.
- Plano principal v1.1-final SHA LF
  6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d;
  oito identidades conferidas; três cópias do plano idênticas.
- COP-0 auditoria concluída; AMENDMENT-AI-001 ativa piloto sem novas entidades.
  Contratos/arquivos/testes/aceite/não objetivos extraídos no plano experimental.
- Coordenador único escritor, scout read-only. Chaves não entram em evidências.
- Remoto inicial indisponível pelo proxy; SHA local coincide com referência recebida.
  Setup da skill Foundry não instalou extensão azd; HTTP direto não depende dela.

## Active authorization — EXP v1.0 (2026-10-26)

- Status: `IN_PROGRESS`; explicit user approval in the current chat on 2026-10-26.
- Approved plan: `docs/implementation/PILOT_EXPERIENCE_PLAN.md`, v1.0,
  canonical LF SHA256 `84cb53ac4d8c00aa41382f16aa6543c2147f532fda5a92045d0fff9cbfa64b7e`.
- Starting SHA: `2cf71c0743c6b1ac0828780f8381759493cb7b1a`, clean
  `codex/m14-pilot-analytics`, worktree `b3e3/JabotiOS`; no branch switch/reset.
- Main implementation plan v1.1-final and eight normative identities unchanged.
- Scope: EXP-00–07; operational attention, accessible prerequisites and lineage,
  exact Textile quantity composition, authorized customer context, Field JOB_PDF
  v2 preserving v1/history. Textile closure uses existing records; no new PDF use.
- Contracts: Freeze sections 5–8/11/13/14; 02 E04–E23/E34–E41;
  03 QUOTE-01/FIELD-01/TEXTILE-01/REC-01/FIN-11/ACCESS-01/STORAGE-01;
  MC-029/031/036–042 semantics, with all 44 MC and 52 FG preserved.
- Execution: direct coordinator; no new subagents. Preserve user/other-session
  work and existing previews/providers. New disposable test namespaces only.
- Authorization includes local tests, Supabase tooling, atomic commits and push;
  no force push, merge, tag, deploy, real PSP activation or production mutation.
- EXP-00: PASS; approval, plan identity and normative preflight recorded before application edits.
- EXP-01: PASS; implementation `c775df269c6e8f86f723c53ca204b49b4b163ce6`. FIELD-01/ACCESS-01/STORAGE-01. Evidence `docs/implementation/evidence/EXP/EXP-01-validation.md` and gates manifest; unit60, newRLS4, FieldRLS7, concurrency1, production browser1 and static/build PASS.
- EXP-02: PASS; implementation `2eb1e295bd6a98f039e5ec857c83ac99d714f6fc`. RuntimeRLS10 and production browser2 PASS; static/build/visual/plans PASS. Evidence `docs/implementation/evidence/EXP/EXP-02-validation.md`.
- EXP-03: PASS; implementation `c113684ba4a1c701ff7f6cc914d6a0768328e6a4`. RuntimeRLS4, unit61, final production-browser1 and static/build/visual PASS. Canonical obligations, focused history and contextual return; minimal list-link adjustment recorded as PLAN_DEVIATION-EXP-003-01. Evidence `docs/implementation/evidence/EXP/EXP-03-validation.md`.
- EXP-04: PASS; implementation `4955ed67db96e26fdfc1696f56d6bbd426ea2517`. RuntimeRLS10, concurrency19, unit61, MANAGER browser1 and supporting OWNER/WORKER browser1; static/build/visual/query plans PASS. Item/unit composition, corrections and closure; no Textile PDF. Evidence `docs/implementation/evidence/EXP/EXP-04-validation.md`.
- EXP-05: PASS; implementation `707e83e6e090ac065349d1d08206a51d78c14235`. RuntimeRLS6, unit61, final customer browser1 and inherited CRM/intake browser1; static/build/visual/query plans PASS. Context before registration, exact last/next and bounded history; WORKER rejected before broad reads. Evidence `docs/implementation/evidence/EXP/EXP-05-validation.md`.
- EXP-06: PASS; implementation `cefc141455666a04d87ea43958ac44b35a2b05f5`. Unit65, schema67/empty63, focused concurrency11 and actual production/Storage browser1 PASS; V1 bytes preserved,14 fixture pages +2 live pages inspected. Explicit Field model2, private versioned documents; one narrow helper migration63. Evidence `docs/implementation/evidence/EXP/EXP-06-validation.md`.
- EXP-06 physical dependency: PLAN_BLOCKER/PLAN_DEVIATION-EXP-006-01; existing SYSTEM helper explicitly admits only job-v1. Forward migration `202610260001_exp_job_pdf_v2.sql` admits job-v1/job-v2 with all other claim/tenant/private-object guards and grants preserved. Local migration count becomes63; evidence `EXP-06-deviation.md`.
- EXP-07: PASS; aplicação final `cefc141455666a04d87ea43958ac44b35a2b05f5`; validação integrada 578 casos distintos PASS (unit65/DB67/RLS128/concorrência167/golden106/Storage11/browser34),52 FG/44 MC mapeados,63 migrations/50 tabelas, static/build/diff e visual PASS. Plano EXP-00–07 concluído. Seletores herdados corrigidos sem mudança de aplicação; tentativas e seleção final registradas em `docs/implementation/evidence/EXP/EXP-07-validation.md`. Push autorizado, sem merge/deploy/tag/produção. Limites local/pooler/release preservados.
- Existing M14 evidence is local only; hosted pooler/release/production remain
  outside this task. No milestone M15/M16/M17 reclassification.

## Local test support — LAN-001 (2026-10-20)

- Status: `LOCAL_PASS`; phone certificate/network acceptance pending user. See `docs/implementation/LAN-001-validation.md`. Firewall modification was blocked by automatic review; no OS trust was installed.
- Starting SHA: `a179bdbdee3104930b216620d97eb2aa1cf02aa9`, branch
  `codex/m14-pilot-analytics`. Pre-existing user changes are E2E screenshot PNGs;
  preserve them exactly and never stage them in this support commit.
- Plan: `docs/implementation/LOCAL_LAN_TEST_PLAN.md`; local execution support
  for the approved v1.1-final plan's M14.3 build artifact. The canonical plan
  hash remains `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Boundary: Freeze sections 5/6/Storage, AGENTS sections 4/8; retain BFF
  authority, runtime roles and independent Storage JWT policies. A temporary
  local TLS gateway is test tooling, not another product service/deployment.
- Allowed: local scripts/docs and support evidence. No application source,
  domain writer, migration, dependency, role, RLS, retention or metric change.
- Exit: trusted TLS test, fixed upstreams/route allowlists, loopback backend,
  preserved Host/Origin/session headers and byte streams, live login/assigned
  denial/download checks where existing test data permits; scoped firewall
  instructions and phone CA installation. Phone acceptance requires the user.
- No reset or synthetic reseeding of the user's current local test database;
  no router forwarding, internet publishing or production operation.

## Active authorization — M14 (2026-10-20)

- Status: `PASS`; M14.1–M14.3 complete with an explicitly lean pilot UI.
- Starting SHA: `13da01defe5fe3b897899b76b61af597197e8f90`, clean
  `codex/m13-recurrence`, shared worktree `b3e3/JabotiOS`. M13 and its schema/
  finance gates are PASS. All eight normative identities and three identical
  plan copies reverified using canonical LF bytes before editing.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
  SHA256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- M14.1: MC-001–008/025–030; exact financial facts, historical T/K, civil P/Z,
  preaggregation, fee coverage and read-only REPEATABLE READ on one handle.
- M14.2: MC-009–024/031–044; series grain, distinct workload assignments,
  proven recurrence lineage and item/unit/last-operation Textile balances.
- M14.3: typed authenticated BFF, small O/M pilot overview, assigned-only W
  operational cards, on-demand details and labeled parameter-preserving CSV.
- Allowed: `src/server/analytics`, required app transport/navigation/UI, focused
  tests/evidence, forward SQL only if required by existing contracts. Existing
  migrations, domain commands, dependencies and normative documents are read-only.
- Acceptance: 44 addressable contracts with literal goldens; real PostgreSQL
  A/B/role/context/pool and N:N/timezone/half-open/correction checks; repository
  static/build/browser gates; clean diff and recorded evidence before PASS.
- IMPLEMENTATION_DECISION-ANA-001: retain the 44 frozen calculation contracts;
  keep the pilot overview to a small actionable subset and load further groups
  only on demand. No metric catalog expansion, warehouse, aggregate cache,
  event store, custom dashboard builder, PSP activation or production actions.
- Coordinator owns code/status; one independent read-only contract reviewer
  operates under AGENTS.md §17. No push, merge, deploy or normative amendment.
- Active branch: `codex/m14-pilot-analytics`. Final implementation/test SHA
  `8ac6ad451ad60fce0ba9461cf7525401c779050e`; production application source
  `45733bb5dd8e17881d47650193d2999ef8a0acd4` is unchanged by the later browser
  focus synchronization. Static/build, unit 60/DB 67/golden 106/RLS 99/browser 29
  pass. Final complete concurrency 162 also passes on the isolated clean
  PostgreSQL 18.6 instance; earlier timeouts are retained with their evidence.
- No schema migration, new table, dependency, cache or background metric process
  was needed. All 44 MC IDs have literal passing golden assertions. Evidence is
  in `docs/implementation/evidence/M14/`; no production capacity claim.

### M14 final closure — PASS (2026-10-20)

- Final implementation/test SHA: `8ac6ad451ad60fce0ba9461cf7525401c779050e`.
  Production source remains identical to `45733bb5dd8e17881d47650193d2999ef8a0acd4`;
  the intervening change synchronizes the browser test with native route focus.
  Closure changes evidence/status only.
- MC-001–044 addressable and tested; 52 independent financial IDs remain covered.
  Unit 60/DB 67/golden 106/RLS 99/concurrency 162/browser 29 = 523 distinct PASS,
  including 64 new M14 cases. Final suites have zero failure/skip. Format/lint/
  strict typecheck/build/catalog/diff gates PASS. All norms/hashes unchanged.
- Pilot: six O/M cards, three assigned-only W cards, groups loaded on request,
  exact labeled CSV with its own authorization and no-store. No polling, metric
  background process, schema migration, table, dependency, cache or infrastructure
  added to the application. Database remains 50 tables/62 migrations.
- Evidence: `docs/implementation/evidence/M14/` contains MC/FG coverage, all
  sanitized case results, catalog/runtime identities, timeout history, completion,
  changed files and six real PNGs. Four widths and finance/Worker captures were
  visually inspected without overflow. Exact image bytes were also sent in chat;
  remote rendering is unconfirmed and no hosted image URL is claimed.
- Three earlier inherited large-origin test timeouts remain recorded. Fresh
  namespace `jabotios-m14-concurrency-b3e3`, port 54361, replayed 62 migrations,
  verified runtime/catalog and passed the complete 162-case command without a
  source/constraint/timeout change. Its container is stopped, volume retained.
  Own M14 browser provider/preview stopped; historical PNGs restored; inherited
  namespace 54351 and pre-existing previews preserved.
- DEFERRED_FINDING-M14-PERF-001 records accumulated-database financial timing for
  release preparation; root cause is not declared fixed. No active M14 contract
  blocker, Freeze conflict, skipped invariant or plan deviation remains.
- Local build/integration evidence only. Hosted-pooler, inherited M5-SEC-001,
  retention and production release evidence remain later work. M15/M16/M17 are
  not authorized. No push, merge, tag, deploy, real PSP or production mutation.

## Previous authorization — M13 (2026-10-19)

- Status: `PASS`; M13.1–M13.3 complete. User explicitly authorized M13 and
  all necessary local executions.
- Starting SHA: `2eef208b6d6c35c682778766e9390def3aa5f958`;
  branch `codex/m12-provider-neutral`, clean shared worktree `b3e3/JabotiOS`.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
  canonical LF SHA256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
  All eight normative identities and three plan copies reverified with LF
  canonicalization; prerequisite M12.1–M12.4 and Finance Gate PASS.
- M13.1: 02 E34/E35, 03 T34/T35/SALES and T07/T09/T13/T19/T23 recurrence
  references, composite FKs/partial uniques, immutable lineage, invoker view.
- M13.2: CreateRecurrenceRule, EditFutureRecurrenceRule, DisableRecurrenceRule,
  GenerateOccurrences, SnoozeOccurrence, ConvertOccurrence, DismissOccurrence;
  RecurrenceRules, UpcomingNominalDates, DueRecurrences, OccurrenceLineage.
- Allowed: forward migrations, internal recurrence module, required lineage
  propagation in existing conversion/receivable commands, authenticated scoped
  Oficina transport/UI, final catalog checker, focused tests and evidence.
- Tests/exit: empty and populated upgrades; exact final 50-table catalog with
  columns/FKs/checks/indexes/grants/FORCE RLS/helpers/views; no extra domain table;
  month-end clamp without drift, civil WEEK, prospective edits, preserved pending
  occurrences, parallel generation, exclusive conversion/retry, tenant/context/
  role/rollback/pool negatives; full regression including all 52 financial goldens,
  static/build/browser and diff checks. `SCHEMA_GATE=PASS` only after evidence.
- Non-goals: M14 metric/dashboard implementation, full RRULE/subscriptions,
  automatic financial obligations, PSP activation, dependency changes,
  normative edits, production operations, push/merge/deploy.
- Coordinator is sole writer; independent read-only catalog review delegated
  under AGENTS.md §17. Existing previews and user changes are preserved.
- Active implementation branch: `codex/m13-recurrence`, created locally from
  the starting M12 branch after preflight.

### M13 final closure — PASS (2026-10-20)

- Final implementation/test SHA: `cec43544f902313add7b8abbbed3b9200815565d`.
  Application source is identical to the production build at `dd4f2af`; later
  commits strengthen test evidence only. Closure changes documentation/evidence.
- M13.1: T34/T35 and all five typed recurrence references/FKs, immutable nominal
  identity and customer lineage, initially deferred conversion cycles, private
  invoker lineage/opportunity views. Eleven forward migrations `202610190010`–
  `020`; final catalog 50/50 tables, 62 migrations, zero extra domain table.
- M13.2: all seven commands/four queries, civil DAY/WEEK/MONTH without clamp
  drift, future edits preserving persisted snapshots, disable preserving pending,
  exact snooze identity, exclusive REQUEST/FIELD/TEXTILE conversion and retry,
  proof of work before recurring quote debt. Daily 90-day outbox generation is
  current-claim scoped; facts/audit/receipt/successor/DONE commit atomically.
  Oficina supports management planning, revisions, generation, snooze/dismissal
  and demand conversion; WORKER is denied. Errors preserve payload/operation key.
- M13.3: `SCHEMA_GATE=PASS` against the frozen catalog plus Errata tests;
  `FINANCE_GATE=PASS`, 52 unique FG IDs, zero failed/skipped. Unit57, DB67,
  RLS95, golden51, concurrency162 and production browser27 =459 distinct PASS.
  Repeated focused runs are not extra cases. Empty replay and populated upgrade
  preserve all previous rows/columns; actual runtime roles and pool reuse tested.
- Formatter/lint/strict typecheck/build/diff PASS. Four actual captures at
  320/390/768/1440 visually inspected; narrow heading and chronological order
  corrected. Historical images restored; only the disposable M13 browser provider
  was stopped. Existing previews and inherited standalone test database retained.
- Evidence: `docs/implementation/evidence/M13/` contains gate manifests, complete
  catalog, normative identities, screenshots, validation and changed-file record.
  Raw reports/logs also retained under `TEMP/jabotios-m13-evidence-b3e3`.
  Decisions REC-001–004 recorded. Independent read-only SYSTEM review corrections
  validated; catalog-review limits explicitly documented; no active M13 finding,
  TODO, skipped invariant, Freeze conflict or plan deviation remains.
- Scope limits: local validation; hosted transaction-pooler, adopted retention,
  inherited M5-SEC-001 and production release evidence remain later milestones.
  M14 not started. No production operation, real PSP activation, push/merge/tag
  or deploy performed. Dependencies, normative text and old migrations unchanged.

## Previous authorization — M12 (2026-10-19)

- Status: `PASS`; M12.1–M12.4 complete from the frontend integrated through M11.
- Base: `codex/oficina-m11-integration`, `c144dbb`; clean starting checkout.
  Active branch `codex/m12-provider-neutral`, worktree
  `C:/Users/garot/.codex/worktrees/b3e3/JabotiOS`. Original detached M3 checkout
  was advanced to the explicitly requested integrated segment; no user changes.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
  canonical LF SHA256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
  All eight normative identities and three identical plan copies verified.
- Prerequisites: M11 and M4 PASS; Oficina integration PASS at `c144dbb`.
- M12.1: E/T24,32,33,44,46,47; nullable payment attempt FK; account and typed
  external identity, observation chains, FIN/ASYNC/INTEGRATION RLS, claim helpers.
- M12.2: test-only fake PaymentProvider; authenticated durable inbox, bounded
  claims/retry/replay/raw purge, canonical confirmation and observations;
  FG008–010/020/029/032–034/044/048; atomic facts plus PROCESSED.
- M12.3: evidence-backed reconciliation/link/distinct/reject and canonical queries;
  FG011–013. Heuristic similarity creates only PENDING, never another receipt.
- M12.4: literal FG001–052 at one integrated implementation SHA against real
  PostgreSQL/runtime roles/transactions, including concurrent connections;
  `FINANCE_GATE=PASS` requires 52 unique IDs passed, zero failed/skipped.
- Allowed: new forward SQL migration, finance/platform services, same-handle
  context extension, scoped authorized queries/BFF/Oficina UI when needed,
  focused schema/RLS/concurrency/golden/browser tests, evidence and continuation.
- Acceptance: canonical economic identity independent of event identity,
  fail-closed account/claim scope, append-only observations and current-head
  supersession, manual payments without fake attempts/accounts, exact amounts,
  rollback/stale-claim safety, clean/populated upgrades, all repository gates.
- Non-goals: real PSP/production webhook endpoint, M15 connection/attempt commands,
  recurrence/analytics, dependency changes, normative edits, production operations,
  push/merge/deploy. Existing Oficina UI and user previews must be preserved.

### M12 final closure — PASS

- Final implementation/test SHA: `9b1cef01a97cbd8461bba20bba4dbadc23be1ecc`.
  Finance Gate SHA: `bc9e0744fb0f6eb891efa07125f1f79b1bee6289`,
  `FINANCE_GATE=PASS`: all 52 unique FG IDs, zero failed/skipped; complete
  golden suite 51/51 and concurrency suite 150/150. The only later test change
  scopes the browser success locator; application source, SQL, financial tests,
  runner and configuration are identical to the Finance Gate commit.
- Unit 54, DB 63, RLS 88 PASS; clean and populated M11 upgrades, 48 tables and
  51 migrations. Real PostgreSQL 18.6, non-superuser/non-BYPASSRLS runtime roles,
  transaction-local context and pooled connection reuse. DB_CHECK PASS.
- Browser: all 25 inherited scenarios passed the complete production regression;
  the corrected M12 scenario passed its focused repeat, for 26 distinct cases.
  Four real PNGs at 320/390/768/1440 were visually inspected, without overflow.
  Total 432 distinct applicable cases passed; repeated runs are not extra cases.
- Format/lint/typecheck/build/diff PASS. Independent finance/RLS/operations
  review and scoped action/test corrections reviewed; no remaining active-M12
  finding, TODO, skipped invariant or Freeze conflict.
- Changed: nine forward migrations; finance provider port, canonical identity,
  observations/reconciliation/queries; inbox/processor; transaction context and
  same-handle financial writers; scoped Oficina actions/forms/pages/navigation;
  schema/upgrade/RLS/golden/concurrency/browser tests and prefix assertions;
  Finance Gate runner and evidence. Dependencies, normative texts and old
  migrations unchanged. Decisions FIN-011–015 recorded in validation evidence.
- Evidence: `docs/implementation/evidence/M12/validation.md`,
  `finance-gate.json`, `normative-identities.json`, `screenshots/`.
  Full reports/logs are retained locally and backed up under
  `TEMP/jabotios-m12-evidence-b3e3` to survive Playwright output cleanup.
- No real PSP adapter/endpoint, M13 recurrence, M14 analytics or M16 policy
  adoption/release is claimed. Inherited M5-SEC-001/hosted-pooler requirements
  remain later gates. Existing previews preserved; no push/merge/tag/deploy.

## Active authorization — M11 (2026-10-18)

- Status: `PASS`. User authorized M11 if feasible; M10 and M11 fully passed.
- Starting/M10 final SHA: `aff5d694b45d42374103964ee3b4a053c64163b1`, clean
  worktree, branch `codex/m11-reversals`. Approved plan
  `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical LF SHA256
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d` unchanged;
  all normative sources retain their verified canonical identities.
- M11.1:02 E27/E28/E29;03 T27/T29/T28 final cause XOR, reinforced payment/currency
  FKs, FIN RLS/append-only/locking and reversal/restoration-aware balance views.
- M11.2: ReversePayment/RecordEffectiveReversal; FIN-03/04, explicit withdrawals
  and max(0,r-U)<=x<=min(r,A); FG-014–019/035/037–039/045.
- M11.3: RestorePayment and explicit reuse of AllocatePayment; FIN-05;
  FG-021/022/036/049; proof, per-origin limit, history/mobile BFF.
- Allowed: forward migration, finance effects/queries, scoped forms/actions/page,
  relevant DB/RLS/concurrency/golden/browser tests, evidence and continuation.
- Acceptance: two immutable tables and final T28 shape, actual runtime isolation,
  per-origin limits/exact balances, atomic audit/receipts, rollback/retry/races,
  empty/populated upgrades, complete applicable regression and independent review.
- Non-goals: PSP network/refund dispatch, dispute observations, M12 canonical
  external identity/inbox/reconciliation, recurrence/analytics, dependencies,
  normative changes or production/remote push/merge/deploy.

### M11 final closure — PASS

- M11.1/M11.2/M11.3 complete; forward migration006,42 app tables/42 migrations.
- Unit54; DB55; RLS82; concurrency132; goldens38; production browser20 PASS:
  381 distinct applicable cases, zero final failures/skips. Final scoped M11 RLS2/2
  also PASS with direct WORKER and empty/invalid context assertions on both tables.
  Empty/populated migration upgrades and DB_CHECK PASS.
- Exact reversal bounds, specific-origin restoration, explicit new allocation,
  atomic audit/receipts and current/T/K balances preserve every original fact.
  Effective chronology and bounded pre-effect transaction restart prevent
  consuming later financial facts at earlier effective/registration cutoffs.
- Format/lint/typecheck/production build/diff PASS; mobile390x844 visually
  inspected and full20 browser scenarios passed. Independent read-only finance
  review PASS. Decisions FIN-009/010 and the resolved browser transport transient
  are recorded in `docs/implementation/evidence/M11/validation.md`.
- Changed: forward schema, finance effects/history/shared transaction/withdrawal
  helpers, authenticated actions/forms/payment page, scoped tests and previous
  prefix assertions, evidence/status/continuation. No dependency/normative change.
- M12 and its52-golden Finance Gate remain next, outside this authorization.
  Inherited M5-SEC-001/hosted pooler/release limitations remain. No production,
  PSP, push/merge/deploy action. Final implementation SHA:
  `2c314ab5c3dcb6c2f53a46b19063a3b26868af12`.

## Active authorization — M10, conditional M11 (2026-10-18)

- User authorized continuing M10 and M11 if feasible. Status: `PASS` M10.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final,
  canonical LF SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Starting SHA: `7c680e0fcc2deae2f4023d552913efe41672ad14` (M9 PASS), branch
  `codex/m10-corrections`, worktree `C:/Users/garot/.codex/worktrees/82d4/JabotiOS`.
  Original clean detached checkout `5004b86`; no user changes overwritten.
- Prerequisites: M9 and all prior dependencies PASS on this local base.
- M10.1: T30/T31/T28 correction prefix, T26 correction FK, FIN/RLS/locking,
  exact preaggregated financial views and canonical correction resolution.
- M10.2: typed AdjustReceivable variants, debit/credit/cancel/write-off/reversal;
  FIN-06 and literal FG-023/024/025/040/043.
- M10.3: allocation release/reallocation and duplicate correction; FIN-08 and
  literal FG-026/027/028/052, preserved original facts and no refund outbox.
- Allowed surface: forward migrations, finance services/queries, scoped BFF/UI,
  contract/DB/RLS/concurrency/golden/browser tests, evidence and continuation.
- Acceptance: tenant/currency/cause FKs, append-only facts, L-FIN and exact bounds,
  atomic audits/receipts, retries and real races, clean/populated upgrades, runtime
  isolation, historical cutoff, full static/build/regression and independent review.
- Non-goals: M12 provider/inbox/reconciliation, recurrence/analytics, dependencies,
  production changes, push/merge/deploy. M11 is eligible after this M10 closure.

### M10 final closure — PASS

- M10.1/M10.2/M10.3 complete; two forward migrations004/005,40 tables/41 migrations.
- Unit54; DB51 full plus final schema3 (52 distinct cases)/populated upgrade1;
  RLS80; concurrency124; goldens24; full production browser19 PASS, zero final skip/failure.
- Format/lint/typecheck/build/diff PASS. Independent finance/RLS/UI review PASS.
- Changed: finance corrections/adjustments/queries, narrow read-only transaction mode,
  authenticated actions/forms/detail pages, forward schema, scoped tests and historical
  prefix assertions. Exact details/commands/decisions: evidence/M10/validation.md.
- No dependency/normative change or remote operation. Prior security/hosted pooler
  release limitations remain. Final code SHA recorded at M11 preflight after commit.

## Active authorization — M9 (2026-10-18)

- User authorization: continue M8 and M9 if feasible; stop if urgent user input is
  required. M8 completed at `a57ebfe61469379db6b733bc3945314d2f1380b8`; no missing input.
- M9 starting SHA: `a57ebfe61469379db6b733bc3945314d2f1380b8`, clean worktree,
  branch `codex/m9-manual-finance`, same worktree. Approved plan v1.1-final/hash
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d` unchanged.
- Status: `PASS`, M9.1/M9.2/M9.3 complete. Prerequisites M8 and M5.2 PASS.
- Contracts:02 E25/E26/E42;03 T25/T26/T42, FIN/OBJECT/LINK, L-FIN, exact views and
  independent Storage policies;04 FG-001–007/030/031/041/042/046/047/050.
- Scope: three forward-migrated tables, manual payments/explicit N:N allocations,
  composite registration/allocation command, deterministic locks and exact balances,
  MANAGEMENT-only financial receipt attachments and authenticated mobile BFF/UI.
- Allowed files: finance/files modules, forward SQL migrations, scoped actions/pages,
  DB/RLS/concurrency/golden/Storage/browser tests, evidence/status/continuation.
- Acceptance:14 literal goldens, real two-connection allocation races and rollback,
  payment/receivable FK/currency/isolation/append-only, exact transport, third-party
  reason/evidence, private receipts, unallocated→partial→paid browser and full gates.
- Non-goals: PSP/attempts/inbox/reconciliation, reversal/restoration/correction/
  adjustment facts, recurrence/analytics, automatic allocation or debt, bank account
  setup, production or remote actions. One writer; existing previews preserved.

| Step | Result                                                                                         | Evidence                                        |
| ---- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| M9.1 | PASS: T25/T26/T42, tenant/currency FKs, append-only FIN/RLS, exact views and locks             | `docs/implementation/evidence/M9/validation.md` |
| M9.2 | PASS: manual/composite registration, explicit N:N allocation,14 literal goldens and real races | same evidence                                   |
| M9.3 | PASS: canonical queries, private receipts, mobile BFF/UI and interrupted-upload recovery       | same evidence                                   |

- Final coverage: unit54/DB48/RLS78/concurrency120/goldens16/real Storage11/
  browser17 =344 applicable cases, no remaining failures/skips. The integrated
  browser run passed16 prior scenarios; the final M9 scenario1/1 PASS after fixing
  native form reset, camera ICC encoding and test synchronization with actual errors.
- Clean39-migration replay/37 app tables and populated M8 upgrade PASS. Runtime
  roles, real concurrent connections, private Storage JWT checks and exact balances
  covered. Format/lint/typecheck/production build/diff PASS. Mobile390x844 inspected.
- Decisions FIN-003/004/005/006 are recorded in M9 evidence. Independent read-only
  finance review found no remaining blocker. Eight normative hashes unchanged;
  no dependencies added, no bank/PSP setup or urgent user input required.
- Changed surface: two forward migrations; finance payments/queries/files and
  existing receipt/audit helper; payment actions/forms/upload/pages/download route;
  receivable balances/navigation; scoped schema/RLS/concurrency/golden/Storage/
  browser tests and historical prefix assertions; status/evidence/continuation.
- Stop at M9. M10+ is not authorized by this turn. Complete52-golden Finance Gate
  remains M12; inherited M5-SEC-001 and hosted pooler/release evidence remain later
  gates. Final implementation SHA: `a897c38d0dc1754e4e2211d7fd2cf39b120c1b6b`
  (`M9.1-M9.3: record manual payments, exact allocations and private receipts`).

## Active authorization — M8, conditional M9 (2026-10-18)

- User authorized M8 and M9 if feasible; stop implementation and notify the user
  if an urgent dependency requires their input.
- Plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical LF
  SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Starting SHA: `6d6cbd9` (M7 closure, M4–M7 PASS). Clean original checkout
  `5004b86`; branch `codex/m8-receivables` starts from completed local M7.
- Worktree: `C:/Users/garot/.codex/worktrees/4d6f/JabotiOS`.
- Status: `PASS`, M8.1/M8.2/M8.3 complete at `a57ebfe`; M9 closure is recorded above.
- Contracts: Freeze §§8–10;02 E23/FIN-11;03 T23, FIN, common fact conventions,
  origin discriminators and L-FIN;04 FG-051 and financial audit/idempotency.
- Prerequisites: M6.3/M7.3 and M5.2 closure/evidence present on the starting SHA.
- Allowed surface: forward SQL migrations, finance commands/queries, authenticated
  receivable BFF/UI/navigation, relevant DB/RLS/concurrency/browser tests/evidence.
- Acceptance: immutable BRL obligations; canonical accepted-quote origin; literal
  FG-051, alias/retry/race/mismatch/atomicity; runtime O/M access and W/P/S denial;
  exact string money transport; explicit issue only; clean and populated upgrades;
  repository static/build gates and integrated regression.
- Non-goals: automatic debt, due-date edits, interest, PSP, M10+ facts or commands,
  analytics, industrial capabilities, dependency upgrades or remote operations.
- Existing preview providers 55321/56321 and unrelated containers are preserved.
  Only disposable test environments may be reset. No push/merge/deploy authorized.

| Step | Result                                                          | Evidence                                        |
| ---- | --------------------------------------------------------------- | ----------------------------------------------- |
| M8.1 | PASS: T23, FIN/RLS, prefix views and narrow L-FIN locks         | `docs/implementation/evidence/M8/validation.md` |
| M8.2 | PASS: canonical origin, atomic issue, literal FG-051/retry/race | same evidence                                   |
| M8.3 | PASS: exact queries, explicit BFF/UI, mobile and recovery       | same evidence                                   |

- Final evidence: unit54/DB45/RLS75/concurrency115/FG-051 variants2/Storage9/
  browser16 =316 applicable cases covered, no remaining failures/skips. Historical
  no-table assertion corrected and affected Field suite7/7 rerun PASS; final M8
  browser1/1 rerun proves retry identity also survives customer search. Clean
  replay37 migrations/34 app tables; populated M7 upgrade and static/build gates PASS.
- Independent read-only finance review has no remaining blocker. Normative hashes
  unchanged8/8; no dependency additions or production/remote action. Implementation
  commit is `a57ebfe61469379db6b733bc3945314d2f1380b8`; continuation is updated with M9.

## Active authorization — M7 (2026-10-17)

- User authorized the complete M7 Textile milestone, in dependency order M7.1 → M7.2 → M7.3.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final;
  canonical LF SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Starting SHA: `357d97e` (M6 closure, M4/M5/M6 PASS); branch `codex/m7-textile-operation`;
  worktree `C:/Users/garot/.codex/worktrees/9b8b/JabotiOS`. Original clean detached checkout
  was `5004b86`; the new branch starts directly from the completed local M6 branch.
- All seven normative canonical hashes and all three identical plan copies reverified.
- Status: `PASS`, M7.1/M7.2/M7.3 complete. Contracts: Freeze §§7/14;02 E19–22/E40–41,
  TEXTILE-01;03 T19–22/T40–41, TEXTILE/QEVENT/OBJECT/LINK, T07/T12 conversion XOR;
  applicable MC Textile semantics inform balances, without implementing M14 analytics.
- M7.1: order/items/linear operations/append-only event foundation, attachments,
  TEXTILE conversions, tenant-safe FKs, assigned WORKER access. Acceptance: real
  PostgreSQL schema/RLS, conversion race/replay, private Storage scope and quota.
- M7.2: named order/operation lifecycle, exact quantity/rework commands and balances;
  acceptance: conservation, no partial transfer, no units from REWORK_PASS or skip.
- M7.3: compensations/final loss/scope reduction/partial delivery and mobile BFF/UI;
  acceptance: final applicable output, downstream preservation, delivery equality,
  concurrent corrections, authenticated end-to-end flow and integrated regression.
- Allowed surface: forward SQL migrations, execution Textile modules, existing
  conversion and file authorization adapters, authenticated actions/pages/navigation,
  focused DB/RLS/concurrency/Storage/unit/E2E tests and evidence. One migration writer.
- Non-goals: finance/automatic debt, PCP/MRP/BOM/WMS, inventory, capacity, lots,
  graph routing, dependency upgrades, production/remote operations.
- Required gates: clean and populated upgrade, actual runtime roles and connections,
  format/lint/typecheck/build, relevant suites, independent review, diff check;
  evidence under `docs/implementation/evidence/M7.1`, `M7.2`, `M7.3`, `M7`.
- Existing previews/providers belonging to M6 are preserved; use only disposable test
  environments. Inherited release finding M5-SEC-001 remains outside M7.

### M7.2 — PASS

- M7.1 prerequisite/code SHA `aa9ff90`; approved plan/hash unchanged.
- Scope: Start/HoldProductionOrder; Start/Complete/SkipOperation; RecordQuantity
  and GOOD/LOSS/REWORK_OPEN/PASS/RESOLVE named commands; exact operational balances
  and security_invoker production_item_balances. No delivery/correction/UI yet.
- Contracts:02 E19–22/TEXTILE-01;03 T19–22/TEXTILE/QEVENT, sequential terminal
  prerequisite, positive immutable facts, configured scale and authorized worker.
- Changed surface: one forward migration for scoped balance helper/view and strict
  operation version guards; execution lifecycle/quantity/read modules; targeted
  real PostgreSQL concurrency/RLS/state/golden tests and evidence.
- Acceptance: all-item g+l+p≤I; completion g+l=I,p=0; no unit from PASS/skip;
  no partial transfer; active assigned responsible; hold blocks ordinary quantity;
  stale/replay/hash/rollback and A/B/W/P/S isolation. Standard static/build gates.
- IMPLEMENTATION_DECISION-TEXTILE-004: worker operation balance helper returns only
  own item balances and derived predecessor availability/terminal boolean; it does
  not expose sibling operation rows. The final-item view is management-only under
  security_invoker RLS. Events advance the affected operation optimistic version.
- Final focused concurrency9/9, RLS5/5, DB4/4, unit54/54, build/typecheck/lint/format/
  diff-check PASS;35 migrations/33 tables. Independent static specialist found no
  blocking M7.2 defect. Evidence `docs/implementation/evidence/M7.2/validation.md`.

### M7.3 — PASS

- M7.2 prerequisite/code SHA `1fa71c9`; approved plan/hash and M7 authorization unchanged.
- Scope: CompensateQuantity, RecordFinalLoss, ReduceProductionScope/ReduceScope,
  RecordDelivery, MarkReadyForDelivery, DeliverOrder, CancelProductionOrder;
  mobile-first authenticated Textile pages/actions, conversions and private files.
- Contracts:02 conservation/frozen initial input/downstream guards and no reopening;
  03 T19–22/T40–41/TEXTILE/QEVENT/OBJECT/LINK; final applicable output and exact
  agreed/delivered equality. No finance/automatic receivable or industrial scope.
- Allowed: new forward migration, Textile correction/delivery services, bounded
  BFF/UI and existing conversion/file navigation, focused transactions/concurrency/
  RLS/real Storage/browser tests, final full sequential regression and evidence.
- IMPLEMENTATION_DECISION-TEXTILE-005: scope events attach to the first sequence
  operation (even skipped), purely as the mandatory FK; they produce no output.
  Their timestamps are command-controlled after locking. Initial input freezes
  reductions and their compensations known before StartProductionOrder; later
  scope facts/compensations affect current agreed only.
- IMPLEMENTATION_DECISION-TEXTILE-006: CompensateQuantity supports an explicit
  bounded batch of referenced compensations and replacement facts under one order
  lock, with expected versions for every affected operation. RecordFinalLoss may
  include an explicitly selected scope reduction in the same transaction. Neither
  silently reduces scope nor reopens a terminal state.

- Completion evidence: unit54/DB44/RLS70/concurrency110/real Storage9/browser15
  =302/302 PASS; zero final failures/skips. Empty replay and populated M6 upgrade,
  actual runtime roles, isolated providers, format/lint/typecheck/build/diff PASS.
- Changed files: migration021; server/execution textile-delivery and textile-queries;
  app/actions/textile; components textile-controls/textile-corrections/textile-upload;
  orders board/detail/private download route; org navigation, quote/intake conversion
  pages and scoped global CSS; M7.3 concurrency and M7 mobile E2E; Playwright port
  configuration and existing auth-callback test; M7/M7.3 evidence/screenshots/ledger.
- Required commands/results and versions are recorded in
  `docs/implementation/evidence/M7/integrated-validation.md` and
  `docs/implementation/evidence/M7.3/validation.md`. Independent read-only review
  has no remaining blocking finding. M7.3 validated code SHA `4994e454001ff06076393fdfdcf10795daed2140`.
- IMPLEMENTATION_DECISION-TEXTILE-007: explicit-ID correction batches retain
  selection across pages and allow an explicit scope reduction in the same atomic
  terminal correction. Unknown/duplicate origins fail; new delivery requires an
  evidenced delivery origin and is forbidden on cancelled orders.
- IMPLEMENTATION_DECISION-TEXTILE-008: isolated browser3200/provider59321/59322;
  legacy callback expectations follow configured port/protocol while retaining the
  same local-host allowlist. User preview3100/providers55321/56321 preserved.
- M7.1 code `aa9ff90`; M7.2 code `1fa71c9`. M7.3 code `4994e45`; documentation closure follows. No new dependency, normative amendment, later milestone, finance/automatic
  receivable, industrial scope, production action, push, merge or deployment.

## Execution authority

- Authorized scope: on 2026-10-16 the user authorized autonomous implementation in independent branches/worktrees, then explicitly extended it through completion of the implementation plan: finish M4, compact continuity and proceed with M5. No new milestone confirmation is required. Release/deployment/production/LIVE actions remain separately controlled.
- M4 starting Git SHA: `5004b86dec2ed98e5f4e320189c95d6d5ae65e43` (clean, matches remote main).
- M4 branch/worktree: `codex/m4-transactional-outbox`, `C:/Users/garot/.codex/worktrees/cd3d/JabotiOS`.
- M1 authorization received: 2026-09-15 in the current Codex session.
- M2 authorization received: 2026-09-16 in the current Codex session.
- M3 authorization received: 2026-09-17 in the current Antigravity session (AGYTASK.txt).
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, version `1.1-final`.
- Approved plan SHA-256 (canonical LF bytes): `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- M1 starting Git SHA: `80a2b3eeab4973b004814e22386c7e8eba0234f1`.
- M2 starting Git SHA: `a321ed985144407eff01cfe607e6fe5052b53c9b`.
- M3 starting Git SHA: `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442`.
- M3 branch at start: `01110100chony/m3-agy-orch`.
- M3 worktree at start: `C:\Users\garot\orca\workspaces\JabotiOS\m3-agy-orch`.
- Authority mode / database role: local implementation session; M1 migrations
  use the isolated test administrator only to create the contract roles, then
  execute owned DDL as `app_migrator`. Runtime gates connect as the actual
  `app_user_runtime`, `app_public_runtime`, and `app_system_runtime` roles.

## Normative document identity

Hashes below are SHA-256 after CRLF-to-LF normalization, matching the adopted canonical bytes. The checkout's raw CRLF hashes are retained in the M0.1 evidence.

| Source                                                         | Canonical SHA-256                                                  | Status for M0                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------- |
| `AGENTS.md`                                                    | `e2ae9034bb92ab3e308f25f81b7f361897c4735cccf93084702f263bdc7a6993` | governing execution method                          |
| `docs/architecture/ARCHITECTURE_FREEZE_v1.md`                  | `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3` | relevant physical boundaries confirmed              |
| `docs/schema_contracts/02_DOMAIN_DATA_MODEL_DETAILED.md`       | `f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e` | identity verified; domain scope not activated by M0 |
| `docs/schema_contracts/03_DATABASE_SCHEMA_AND_RLS.md`          | `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b` | identity verified; domain scope not activated by M0 |
| `docs/schema_contracts/04_FINANCIAL_INVARIANTS_AND_GOLDENS.md` | `b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4` | identity verified; domain scope not activated by M0 |
| `docs/schema_contracts/05_ANALYTICS_METRICS_CONTRACT.md`       | `74b5cc212a768a8936bed9b9e95ee70e2a99c3e0408b3071c62ab192fc6300a4` | identity verified; domain scope not activated by M0 |
| `docs/schema_contracts/CONTRACT_ERRATA_03_04_v1.md`            | `4d01c11639985d66f031bd1a72721314c601c0c220aedae1e5eac549595dacd7` | adopted; no M0 implementation surface               |
| `docs/schema_contracts/POST_FREEZE_CONTRACT_VALIDATION.md`     | `1ea6c39c49c07381301a96f7bdd9e49ecb3b6e0e7a0b75bb283a834b7787baf2` | confirms zero blockers after the errata             |

## Initial repository inventory

At the starting SHA the repository contains `AGENTS.md`, `README.md`, the canonical documentation hierarchy, three byte-identical tracked copies of the final implementation plan, the adopted errata, and the final plan audit. It contains no `package.json`, lockfile, Next.js application, source tree, SQL migration, test harness, PostgreSQL test environment, Supabase local configuration, or CI workflow. The worktree was clean and `git diff --check` passed before the first edit.

## Initial ledger snapshot

| Step range | Initial status | Reason                                     |
| ---------- | -------------- | ------------------------------------------ |
| M0.1       | `NOT_STARTED`  | eligible only after explicit authorization |
| M0.2–M14   | `NOT_STARTED`  | prerequisites not implemented              |
| M15        | `NOT_STARTED`  | release mode not selected                  |
| M16–M17    | `NOT_STARTED`  | prerequisites not implemented              |

## Previous execution (M6 and earlier)

### M6 execution — PASS (2026-10-17)

- User explicitly authorized autonomous implementation, review and delivery of M6
  and related necessary work in this chat, including local prerequisite integration.
- Plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md` v1.1-final, canonical
  SHA-256 `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Initial checkout: detached HEAD `5004b86dec2ed98e5f4e320189c95d6d5ae65e43`, clean;
  fast-forwarded to completed M4/M5 `ef84b3a` without changing another checkout.
- Active workspace: `C:/Users/garot/.codex/worktrees/1b55/JabotiOS`.
- M6.1 starts at `ef84b3a`: T13–T18/T38/T39, converted-job FKs,
  FIELD/ASSIGN/LINK, job preparation/assignment/checklist/scheduling commands and
  named queries. M5.3 prerequisite PASS at `96be956`; integrated M5 PASS `18405ae`.
- Sequence: M6.1 schema/authorization/commands and tests, M6.2 conversion and visit
  lifecycle/agenda, M6.3 materials/checklist/completion/return/evidence/JOB_PDF.
- Allowed surfaces: forward migrations; execution commands/queries; narrow CRM,
  conversion, object and independent Storage selectors; authenticated Field BFF/UI;
  applicable tests and implementation evidence. Shared interfaces have one writer.
- Contracts: Freeze Field/Storage; 02 E07/E12–E18/E36/E38/E39; 03 corresponding
  tables and FIELD/ASSIGN/OBJECT/LINK, tenant-safe parents, write-once conversion,
  FIRST uniqueness, worker job-vs-visit scope, minimum DTO, C-DB/AUTH/TX/TEST.
- Evidence required: fresh and populated upgrade, actual runtime RLS/context/pool,
  assignment revocation/rollback, stale/idempotency/concurrent conversion and
  transitions, completion negatives/READY evidence, actual Storage operations,
  mobile authenticated E2E, static/build/full regression and clean diff.
- Non-goals: Textile/M7, finance/receivables, recurrence schema, production release,
  remote push/merge/deployment or unrelated dependency upgrades. Completion
  requires all three steps and integrated evidence, never code alone.

- Milestone: `M6`
- Active step: none; `M6.1`–`M6.3` complete.
- Milestone status: `PASS`
- Contracts, allowed surface, non-goals and acceptance: M6 preflight above.
- Prerequisites: M5.3 PASS; integrated M5 retained with actual Storage evidence.
- M0 prerequisite: `PASS` at closure SHA `80a2b3eeab4973b004814e22386c7e8eba0234f1`.
- M1 prerequisite: `PASS` at closure SHA `a321ed985144407eff01cfe607e6fe5052b53c9b`.
- M2 prerequisite: `PASS` at closure SHA `1044313b2d1ca6f131a4b9015c71aeb9f280a5e8` (merged in `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442`).
- M3 integrated implementation SHA: `22e26db82920eee5e179fe53d55fb0bed6fa7401`.

| Step | Status | Objective / contracts                                                                                         | Evidence                                                   |
| ---- | ------ | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| M0.1 | `PASS` | Confirm adopted plan and errata; create ledger; record hashes, Git/worktree and inventory; `git diff --check` | `docs/implementation/evidence/M0.1/preflight.md`           |
| M0.2 | `PASS` | Minimal pinned pnpm/Next.js/strict TypeScript toolchain and server-only boundary                              | `docs/implementation/evidence/M0.2/validation.md`          |
| M0.3 | `PASS` | Reproducible PostgreSQL, real test wrappers/harness, CI, isolated fixtures and opt-in Supabase path           | `docs/implementation/evidence/M0.3/validation.md`          |
| M1.1 | `PASS` | Schemas/roles/default privileges; T01/T02/T43/T49/T50; first-stage fail-closed RLS and integrity              | `docs/implementation/evidence/M1.1/validation.md`          |
| M1.2 | `PASS` | Context/authz/bootstrap/row-lock helpers and same-handle transaction wrapper                                  | `docs/implementation/evidence/M1.2/validation.md`          |
| M1.3 | `PASS` | Organization commands, queries, retention bootstrap, audit/receipt and idempotency                            | `docs/implementation/evidence/M1.3/validation.md`          |
| M2.1 | `PASS` | T03; invitation/team commands and queries; INV RLS; last-owner and acceptance concurrency                     | `docs/implementation/evidence/M2.1/validation.md`          |
| M2.2 | `PASS` | Authenticated transport, explicit tenant selection, shell/settings and session cleanup                        | `docs/implementation/evidence/M2.2/validation.md`          |
| M3.1 | `PASS` | T04–T06; CRM commands/queries, tenant-safe FKs, optimistic concurrency, RLS CRM                               | `docs/implementation/evidence/M3.1/validation.md`          |
| M3.2 | `PASS` | T07/T08 prefix; Intake and Catalog commands/queries; MONEY-001                                                | `docs/implementation/evidence/M3.2/validation.md`          |
| M3.3 | `PASS` | BFF/UI for CRM, Intake, Catalog; E2E customer -> service request -> qualified                                 | `docs/implementation/evidence/M3.3/validation.md`          |
| M3   | `PASS` | Integrated M3 regression: clean DB, forward-only migrations, full test matrix, production build               | `docs/implementation/evidence/M3/integrated-validation.md` |

## Change and evidence ledger

### M0.1 — PASS

- Migrations / database objects: none.
- Files changed so far: `IMPLEMENTATION_STATUS.md`, `docs/implementation/evidence/M0.1/preflight.md`.
- Relevant local versions observed: Node `v24.14.1`, npm `11.11.0`, Corepack `0.34.6`, pnpm `11.19.0`, Docker `29.7.2`, Docker Compose `v5.5.1`, Git `2.49.0.windows.1`; host `psql` and Supabase CLI are not installed.
- Commands and results: see the M0.1 evidence file. No command result from a future step is claimed here.
- Test status: pre-edit and post-ledger `git diff --check` both `PASS` (exit 0, no output).
- Role / mode: no database role; read-only repository and document inspection plus ledger-only write.

### M0.2 — PASS

- Prerequisite: M0.1 `PASS`.
- Migrations / database objects: none.
- Files: root pnpm/toolchain configuration, `src/app/*`, `src/server/application-runtime.ts`, `.env.example`, lockfile and M0.2 evidence.
- Versions: Node `24.14.1`; pnpm `11.19.0`; Next.js `16.3.5`; React/React DOM `19.3.0`; TypeScript `6.0.3`; ESLint `10.10.0`; Prettier `3.9.6`.
- Final checks: frozen offline install `PASS`; peers `PASS`; format `PASS`; lint `PASS`; typecheck `PASS`; build `PASS`; `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M0.2/validation.md`.

### M0.3 — PASS

- Prerequisite: M0.2 `PASS`.
- Target surface: pinned PostgreSQL test container, empty forward-only migration harness, isolated fixtures, Vitest/Playwright harnesses, all plan-defined wrappers, CI and opt-in local Supabase Auth/Storage path.
- Explicit non-goals: any T01+ table or E01+ entity, domain RLS, functional auth, provider integration, business flow or deployment.
- Versions: PostgreSQL `18.6` on `postgres:18.6-alpine3.23`; Vitest `5.0.0`;
  Playwright `1.63.0`; Supabase CLI `2.117.0`; Docker client/server `29.7.2`.
- Database result: two independent volume reset + empty migration + check cycles
  `PASS`; database role `jabotios_test`; zero public relations.
- Tests: unit 5/5 `PASS`; DB 2/2 `PASS`; E2E 2/2 `PASS`; controlled
  negative returned exit 1 and subsequent unit run `PASS`.
- Wrappers: RLS, concurrency and golden suites explicitly
  `NOT_APPLICABLE` for M0; none claim PASS for a nonexistent suite.
- CI: `.github/workflows/ci.yml` runs the real command sequence and exposes the
  controlled negative only through an explicit `workflow_dispatch` input.
- Supabase: project-local CLI/config provides an opt-in Auth/Storage path; it is
  excluded from the default CI and implements no product auth.
- Final repository gates: frozen offline install, peer check, format, lint,
  typecheck, unit, DB, build, E2E and staged `git diff --check` all `PASS` on
  the integrated M0 surface.
- Evidence: `docs/implementation/evidence/M0.3/validation.md`.

### M1.1 — PASS

- Prerequisite: M0.3 `PASS`; M0 closure verified at SHA
  `80a2b3eeab4973b004814e22386c7e8eba0234f1`.
- Migration: `202609150001_m1_1_tenancy_kernel.sql`.
- Database: 5 contract tables, 3 runtime roles, separate migrator, three schemas,
  default privileges, tenant-safe FKs, triggers and 5 first-stage RLS families.
- Tests: real PostgreSQL reset/migrate/check `PASS`; DB 8/8 `PASS`; unit 5/5
  `PASS`; format/lint/typecheck/build and `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M1.1/validation.md`.

### M1.2 — PASS

- Prerequisite: M1.1 `PASS` at SHA
  `8b3972a289d0c4a9b1f193104cd4738e42d270e5`.
- Migration: `202609150002_m1_2_context_and_rls.sql`.
- Database/application: context parsers/validator, active membership and
  operational-access helpers, three restricted helper roles, final M1 runtime
  policies, `lock_organization()` and the same-client transaction wrapper.
- Tests: real PostgreSQL DB 8/8 and RLS 8/8 `PASS`; missing/invalid context,
  A/B, pool reuse, rollback/savepoint, suspension, PUBLIC denial and forbidden
  `SET ROLE` covered; format/lint/typecheck/unit/build/whitespace `PASS`.
- Evidence: `docs/implementation/evidence/M1.2/validation.md`.

### M1.3 — PASS

- Prerequisite: M1.2 `PASS` at SHA
  `57ef6cc6f1e945b5d8d370dd17d13a9710f3b4c3`.
- Migration: `202609150003_m1_3_organization_commands.sql`.
- Application/database: named organization commands, all M1 query vocabulary,
  canonical request hashing, narrow bootstrap/list helpers, internal audit and
  receipt helpers, and eight DRAFT retention policies inserted before the
  bootstrap audit.
- Exit tests: two real concurrent runtime connections converge on exactly one
  organization and one active OWNER; divergent request hash fails; SYSTEM is
  restricted to `PLATFORM_ACCESS` / `SetAdministrativeAccess`; forced outer
  rollback leaves zero organization, membership, policy, audit or receipt rows.
- Integrated M1 gates: clean PostgreSQL reset and 3/3 migration chain `PASS`;
  DB 8/8, RLS 8/8, concurrency 4/4, unit 7/7 and E2E 2/2 `PASS`;
  frozen offline install, format, lint, typecheck, build and
  `git diff --check` `PASS`; financial/analytics goldens remain explicitly
  `NOT_APPLICABLE` to M1.
- Evidence: `docs/implementation/evidence/M1.3/validation.md`.

### M2.1 — PASS

- Prerequisite: M1.3 `PASS` at SHA
  `a321ed985144407eff01cfe607e6fe5052b53c9b`.
- Migration: `202609160001_m2_1_invitations_and_team.sql`.
- Application/database: T03 invitation persistence and INV RLS; named
  invitation/team commands; team and pending-invitation queries; single-use
  SHA-256 token verification; atomic membership, audit and receipt effects.
- Exit tests: invitation recipient/email/expiry/revocation, forbidden OWNER
  invitation/role mutation, concurrent double acceptance, last-owner races,
  ownership transfer, command idempotency and plaintext-token absence `PASS`.
- Integrated gates: clean PostgreSQL reset and 4/4 migration chain `PASS`;
  DB 12/12, RLS 13/13, concurrency 8/8 (plus two repeated 8/8 runs), unit 7/7
  and Playwright 2/2 `PASS`; format, lint, typecheck, build, DB check and
  `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M2.1/validation.md`.

### M2.2 — PASS

- Prerequisite: M2.1 `PASS` at SHA
  `a7d57a50e4801982042104d1e1e16dfa33fe8585`.
- Application: server-only Supabase cookie-session adapter; verified session
  and same-origin guards; explicit active-membership organization choice and
  switch; minimal shell; owner-only settings; safe callback redirect; logout
  and client-scope cleanup.
- Tests: real PostgreSQL reset/migrate/check `PASS` (4 migrations); DB 12/12,
  RLS 13/13, concurrency 8/8, unit 10/10 and Playwright 9/9 `PASS`; format,
  lint, typecheck and production build `PASS`.
- Evidence: `docs/implementation/evidence/M2.2/validation.md`.

### M2 integrated regression — PASS

- M2.1 and M2.2 are both `PASS`; no M3 surface was activated.
- Clean migration chain: 4/4 `PASS`; DB 12/12, RLS 13/13, concurrency 8/8
  repeated 8/8, unit 10/10 and authenticated Playwright 9/9 `PASS`.
- Format, lint, typecheck, production build and whitespace check `PASS`.
- Evidence: `docs/implementation/evidence/M2/integrated-validation.md`.

### M3.1 — PASS

- Prerequisite: M2 integrated regression `PASS` at SHA
  `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442`.
- Migration: `202609170001_m3_1_crm_foundation.sql`.
- Application/database: T04 (`customers`), T05 (`contacts`), T06 (`service_locations`);
  named commands (`CreateCustomer`, `UpdateCustomer`, `ArchiveCustomer`, `AddContact`,
  `UpdateContact`, `ArchiveContact`, `AddServiceLocation`, `UpdateServiceLocation`,
  `ArchiveServiceLocation`); queries (`CustomerSearch`, `CustomerHistory`,
  `CustomerContacts`, `CustomerLocations`, `AssignedCustomerContext`,
  `AssignedOperationalContacts`, `AssignedLocation`); tenant-safe composite FKs;
  RLS CRM; optimistic concurrency; immutability triggers; atomic audit/receipts.
- Tests: clean PostgreSQL reset and 5/5 migration chain `PASS`; DB check (9 app tables)
  `PASS`; DB 17/17, RLS 19/19, concurrency 12/12, unit 10/10 `PASS`; format, lint,
  typecheck and `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M3.1/validation.md`.

### M3.2 — PASS

- Prerequisite: M3.1 `PASS` at commit `48e10bb526a635848bb4ee6db0ef6ea2f861ba4f`.
- Migration: `202609170002_m3_2_intake_and_catalog.sql`.
- Application/database: T07 (`service_requests`) permitted prefix and T08 (`catalog_items`);
  named commands (`CreateServiceRequest`, `QualifyRequest`, `CloseRequest`, `CreateCatalogItem`,
  `UpdateCatalogItem`, `ArchiveCatalogItem`); queries (`OpenIntake`, `ServiceRequestById`,
  `ActiveCatalog`, `CatalogItemById`, `CatalogTemplate`); library `MONEY-001` with BRL currency
  invariant, 9e15 ceiling, exact lexical decimal validation, scale bounds 0..6, standard unit
  defaults, single HALF_UP line subtotal rounding, discount deduction validation, and
  Hamilton-Hare deterministic rate distribution with position and UUID tie-breaking; RLS SALES;
  optimistic concurrency; immutability triggers; atomic audit and receipts.
- Tests: clean PostgreSQL reset and 6/6 migration chain `PASS`; DB check (11 app tables)
  `PASS`; DB 23/23, RLS 32/32, concurrency 16/16, unit 26/26 `PASS`; format, lint,
  typecheck, build, and `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M3.2/validation.md`.

### M3.3 — PASS

- Prerequisite: M3.2 `PASS` at commit `495ef30e527f3747d7c17d23d86f79024f22ae1e`.
- Migration: None (UI and BFF server actions over existing T04–T08 schema).
- Application/BFF: Server actions for CRM (`createCustomerAction`, `updateCustomerAction`, `archiveCustomerAction`, `addContactAction`, `archiveContactAction`, `addServiceLocationAction`, `archiveServiceLocationAction`), Intake (`createServiceRequestAction`, `qualifyRequestAction`, `closeRequestAction`), and Catalog (`createCatalogItemAction`, `updateCatalogItemAction`, `archiveCatalogItemAction`); pages for `/o/[slug]/customers`, `/o/[slug]/customers/[customerId]`, `/o/[slug]/intake`, and `/o/[slug]/catalog`; strict tenant context and OWNER/MANAGER authorization on every action and page; WORKER broad CRM/intake access denied; responsive mobile-first UI with no future milestone features.
- Tests: unit 26/26, DB 23/23, RLS 32/32, concurrency 16/16, Playwright E2E 10/10 `PASS` (including `m3-3-flow.spec.ts` proving full customer -> contact/location -> catalog -> request -> qualified lifecycle, direct database state assertion, tenant B isolation, altered slug rejection, and WORKER access denial); format, lint, typecheck, production build, and `git diff --check` `PASS`.
- Evidence: `docs/implementation/evidence/M3.3/validation.md`.

### M3 Integrated Regression — PASS

- Prerequisite: M3.1, M3.2, and M3.3 `PASS`.
- Starting SHA: `90fe3e4d94b0d02462ad6aeb95ec37996c5aa442` (Merge M2).
- M3 Commits: `48e10bb` (M3.1), `495ef30` (M3.2), `fff35eb` (M3.3).
- Clean database reset and 7 forward-only migrations applied without warning; schema verification passed with 11 app tables, 0 public relations.
- Suites executed:
  - `pnpm format:check` (Prettier): `PASS`
  - `pnpm lint` (ESLint): `PASS` (0 warnings, 0 errors)
  - `pnpm typecheck` (TypeScript strict): `PASS`
  - `pnpm test:unit`: 5 files, 26 tests `PASS`
  - `pnpm test:db`: 5 files, 23 tests `PASS`
  - `pnpm test:rls`: 4 files, 32 tests `PASS`
  - `pnpm test:concurrency`: 4 files, 16 tests `PASS`
  - `pnpm test:e2e`: 3 files, 10 tests `PASS` (Playwright chromium)
  - `pnpm build`: Next.js 16 production build `PASS`
  - `git diff --check`: `PASS`
- Main gate proven: `customer -> service request -> qualified request` verified end-to-end in database, RLS, and UI.
- Strict scope boundary verified: no quotes, quote revisions, convert request, jobs, visits, orders, payments, anonymization, or automated dedupe.
- Evidence: `docs/implementation/evidence/M3/integrated-validation.md`.

## Decisions, deviations and findings

- Implementation decisions:
  - `IMPLEMENTATION_DECISION-M0-001` permits the lifecycle build only for transitive `unrs-resolver`, required by the pinned Next.js ESLint resolver; pnpm blocks all unlisted dependency builds.
  - `IMPLEMENTATION_DECISION-M0-002` pins pnpm's global virtual store off so local and CI dependency-state checks use the same isolated `node_modules` layout.
  - `IMPLEMENTATION_DECISION-M0-003` pins TypeScript `6.0.3`, the current stable API-compatible line required by `typescript-eslint@8.70.0`; TypeScript 7.0.2 has no programmatic API and failed the lint gate.
  - `IMPLEMENTATION_DECISION-M0-004` uses ESLint `10.10.0` with the current direct `@next/eslint-plugin-next` and `typescript-eslint` plugins. The aggregate `eslint-config-next` transitively selected plugins whose declared peer ranges exclude ESLint 10, while the direct minimal set passes strict peers and preserves Next.js plus TypeScript linting.
  - `IMPLEMENTATION_DECISION-M0-005` permits the lifecycle build for the pinned Supabase CLI package so its project-local binary can support the explicitly opt-in Auth/Storage test path; the default M0 CI does not start Supabase.
  - `IMPLEMENTATION_DECISION-M0-006` uses the exact official PostgreSQL image `postgres:18.6-alpine3.23` under a test-only Compose project. PostgreSQL 18 requires the named volume at `/var/lib/postgresql`; the harness follows that versioned layout and deletes only its own volume during reset.
  - `IMPLEMENTATION_DECISION-M1-001` uses explicit deny-only policies in M1.1,
    replaced by M1.2 only after the context/authz helpers exist.
  - `IMPLEMENTATION_DECISION-M1-002` isolates the M1 PostgreSQL harness as
    Compose project `jabotios-m1-test` on loopback port `54331`.
  - `IMPLEMENTATION_DECISION-M1-003` uses Prettier `endOfLine: "auto"` for
    equivalent CRLF Windows and LF CI formatting gates.
  - `IMPLEMENTATION_DECISION-M1-004` pins `pg@8.23.0` and `@types/pg@8.23.1`
    for a concrete same-client transaction boundary.
  - `IMPLEMENTATION_DECISION-M1-005` sets synthetic runtime passwords only in
    the isolated test migration runner, never in production migrations.
  - `IMPLEMENTATION_DECISION-M1-006` uses a bounded Docker readiness retry for
    the observed Windows shutdown/start race.
  - `IMPLEMENTATION_DECISION-M1-007` serializes bootstrap retries with a
    transaction-scoped advisory lock keyed only by the verified user and client
    operation ID, because no organization row exists to lock before bootstrap.
    The command rechecks the receipt after acquiring the lock.
  - `IMPLEMENTATION_DECISION-M1-008` keeps bootstrap administrative defaults
    server-controlled (`MANUAL`, `ENABLED`, member limit 5 and 1 GiB object
    quota); none is accepted from the client.
  - `IMPLEMENTATION_DECISION-M1-009` writes the close audit and receipt before
    the terminal status update inside the same transaction, so closing access
    cannot suppress its own evidence and any later failure still rolls all rows
    back atomically.
  - `IMPLEMENTATION_DECISION-M2-001` demotes the previous active owner to
    `MANAGER` when `TransferOwnership` atomically promotes the target member,
    preserving exactly one active owner without inventing a fourth role.
  - `IMPLEMENTATION_DECISION-M2-002` keeps Supabase Auth session handling in
    server-only `@supabase/ssr` adapters and exposes neither a browser
    Supabase client nor a product database credential, preserving the BFF/RLS
    boundary.
  - `IMPLEMENTATION_DECISION-M2-003` uses the active-organization cookie only
    as an HTTP-only remembered preference. Every request re-derives access from
    the verified Auth identity and active membership; organization ID and slug
    are never authority.
  - `IMPLEMENTATION_DECISION-M2-004` bounds login attempts in-process to ten
    per address/email over five minutes. This is the smallest V1 control that
    respects the Freeze prohibition on Redis or a separate rate-limit service;
    it does not claim distributed enforcement.
  - `IMPLEMENTATION_DECISION-M2-005` disables only the local Supabase Auth
    stack's automatic migration executor because its provisioning role cannot
    reproduce the repository's separate migration-role DDL. The isolated real
    PostgreSQL migration harness remains the migration source of truth.
- Plan deviations: none.
- Deferred findings: none.
- Plan blockers: none.
- Freeze conflicts: none.
- Residual limitations: this worktree is on detached `HEAD`; this is recorded state, not a blocker, and the user prohibited branch changes.

### M3 review corrections — PASS

- Starting SHA: `b73b4c8db292e3720134cf3a000528c29bdbdd85`; baseline `main`:
  `90fe3e49e30a18326d483e1de51d9acc3a23df94`.
- Scope: E2E SQL JSON result, catalog zero/null money handling and exact formatting,
  client operation keys across M3 Server Actions, list pagination, and only the
  confirmed M3 text/unit/template-config validation divergences.
- Database: forward-only migration `202609210001_m3_review_contract_corrections.sql`.
- Evidence completed on the integrated worktree: build `PASS`; unit 27/27; DB 24/24;
  RLS 32/32; concurrency 17/17; E2E 10/10. Format, format check, lint, typecheck,
  DB reset/migrate/check and `git diff --check` were also run; final post-format
  gate and closure SHA are recorded with the review commit.
- Remote CI: not claimed; no remote execution was inspected for this review commit.
- Implementation closure SHA: `91c1c05a4565f67cb4c21e18889f8003dc6f17f0`.

### M3 targeted idempotency/intake correction — PASS

- Authorization: user-requested minimal corrective work on M3 only.
- Approved plan: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, version
  `1.1-final`, canonical LF SHA-256
  `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
- Starting branch/SHA: `01110100chony/m3-agy-orch` at
  `c026a14af0b4f97ff57de53922b55ea0a6162d67` with a clean worktree.
- Targeted contracts: universal command idempotency; E04/T04 customers;
  E07/T07 service requests; E08/T08 catalog; M3.1-M3.3 acceptance evidence.
- Objective: prove same-operation concurrent replay with two real PostgreSQL
  connections; correct only affected M3 command ordering if reproduced; exclude
  archived customers from intake creation/qualification selectors by reusing the
  active-customer query; rerun applicable M3 gates.
- Defect result: reproduced before the fix. Two controlled runtime connections both
  observed the receipt as absent before the organization lock; the second transaction
  later failed at `command_receipts_operation_uk` instead of returning replay.
- Root cause: the 15 M3 CRM/intake/catalog commands checked the receipt only before
  acquiring the organization lock. They serialized mutations but did not recheck the
  receipt after the winning transaction committed.
- Correction: all 15 affected commands now recheck the same receipt/hash immediately
  after `lock_organization()` and before aggregate reads or mutations. The existing
  initial lookup remains a replay fast path. No lock/helper/schema change was added.
- Intake correction: the shared customer query used by both creation and qualification
  selectors now passes the existing `status: "ACTIVE"` filter. Server-side active-state
  validation remains unchanged.
- Database objects/migrations: none.
- Explicit non-goals: global idempotency refactor, new lock mechanism, autocomplete,
  new pagination, new UI components, or any post-M3 capability.
- Reproduction evidence before correction: targeted M3.1 concurrency run failed 1/5
  with duplicate key `command_receipts_operation_uk` from `recordResult`.
- Local validation on implementation SHA
  `22e26db82920eee5e179fe53d55fb0bed6fa7401`: clean DB reset `PASS`; migrations
  7/7 `PASS`; DB check `PASS` (PostgreSQL 18.6, 11 app tables, 0 public relations);
  format, lint, typecheck and build `PASS`; unit 27/27, DB 24/24, RLS 32/32,
  concurrency 18/18 and Playwright 10/10 `PASS`; `git diff --check` `PASS` before
  the implementation commit.
- Remote CI: not run or inspected; no remote approval is claimed.
- Residual limitations: the concurrent regression exercises `CreateCustomer` as the
  representative M3 command while static review verifies the identical post-lock
  recheck in all 15 affected commands. No provider/production validation was in scope.
- Evidence: `docs/implementation/evidence/M3/integrated-validation.md`.
- Implementation closure SHA: `22e26db82920eee5e179fe53d55fb0bed6fa7401`.

### M4.1 — PASS

- Starting SHA `5004b86dec2ed98e5f4e320189c95d6d5ae65e43`; plan/hash above.
- Migration `202610160001_m4_1_transactional_outbox.sql`: T45 and restricted claim/context/evidence helpers.
- Gates: fresh migrate 8/8; catalog 1/1, RLS 4/4, concurrency 7/7, unit 28/28; formatting/lint/typecheck/build/whitespace PASS.
- Evidence: `docs/implementation/evidence/M4.1/validation.md`.
- M4.2 starts only after these gates. Final integrated SHA/counts recorded at milestone closure.

### M4.2 and integrated M4 — PASS

- Prerequisite M4.1 PASS at `d4128fa300c6b357c98513b7ab07840d95b14053`.
- Migration `202610160002_m4_2_invitation_delivery.sql`; transactional encrypted invitation enqueue, claim-scoped eligibility, awaited cron route, SMTP adapter and separate SYSTEM pool.
- Changed surface: server/platform + invitation command; db pool/context; internal route and exact proxy bypass; environment/cron config; unit/DB/RLS/concurrency/E2E evidence and isolated-workdir E2E harness. No normative or lockfile changes.
- Full integrated gates: unit 37/37; DB 25/25; RLS 36/36; concurrency 31/31; E2E 11/11. Total 140, zero fail/skip and no unhandled errors. Format/lint/typecheck/build/whitespace PASS.
- Fresh chain 9/9, 12 app tables, zero public relations. Upgrade drill from committed M3 prefix 7/7 to 9/9 preserved one customer and one QUALIFIED request with timestamp intact; `M4_UPGRADE_PRESERVATION=PASS`.
- Versions: Node 24.14.1, pnpm 11.19.0, PostgreSQL 18.6, Docker 29.7.2, Next.js 16.3.5, Vitest 5.0.0, Playwright 1.63.0, Supabase CLI 2.117.0.
- Evidence: `docs/implementation/evidence/M4/integrated-validation.md`, M4.1/M4.2 validations and M4.2 operations.
- Decisions ASYNC-001..004; deviation M4-001 for isolated E2E Supabase workdir; deferred finding M4-001 for invitation UI. No Freeze conflict.
- Limits: SMTP protocol/simulated retries verified; no external deliverability, hosted cron, production pooler, production deployment or remote Git mutation claimed. Key erasure/retention operational proof remains M16.
- Financial/analytics goldens NOT_APPLICABLE to M4 (not a financial PASS).
- Final code SHA is recorded immediately after the atomic M4.2 commit; the subsequent closure is documentation-only.
- Continuity summary: `docs/implementation/CONTINUATION.md`; user explicitly authorized proceeding to M5.

- M4 final integrated code SHA: `8ff32742f85892fe53e633d2bd9ad749b544d30d`; M4.1/M4.2 and milestone gates PASS. This closure commit changes documentation only.

### M5.1 — PASS

- Starting SHA: `d362860e0b602c57b8b9b272133c86a8df94d7ce` (M4 documentation closure), clean worktree.
- Branch: `codex/m5-commercial-quotes`; same isolated workspace. Approved plan v1.1-final and canonical hash above.
- Prerequisites M3.2/M4.1 PASS, M4.2 delivery available for later M5.3.
- Contracts: Freeze quotes/capabilities; 02 E09–E12/E48; 03 T09–T12/T48, T07/T43 extensions, SALES/QUOTE/ACCEPT/CAP, reinforced same-series links and minimum revisions; Errata03-001 revocation coordination.
- Allowed changes: one new forward migration; quote/capability command/query files in customers-sales; narrow organization-lock and audit/receipt/context helpers; intake conversion DTO/guard integration; exact math reuse; tests/evidence.
- Commands: CreateQuoteSeries, CreateQuoteRevision, EditDraftQuote, AddQuoteItem, EditQuoteItem, RemoveDraftQuoteItem, IssueQuoteCapability, RevokeCapability, ConvertRequest target SERIES.
- Public behavior: domain foundation only; O/M authorization, immutable lineage, draft-only changes, optimistic version/idempotency and atomic audit/receipt. No M5 UI until real later commands.
- Non-goals: Send/Accept/PDF/Storage/public resolver until their M5.2–M5.4 owners; Field/Textile/recurrence destinations; broad SALES access for public or SYSTEM; provider/finance.
- Acceptance: 1..N revisions at deferred commit, same-series supersedes, one SENT index, exact positive scaled quantities/BRL totals, tenant FKs, serialized conversion returns one series on retry, 256-bit tokens/hash-only, revocation coordinated on series; runtime RLS/context/pool and stale/hash/rollback/concurrency negatives.
- IMPLEMENTATION_DECISION-NUM-001: ORC-UTCyear-first16UUIDhex display label, tenant-unique, nonsequential; UUID is authority; no counter table.

- M5.1 gates PASS: fresh chain10/10; populated9→10 upgrade preserves request/customer;17 app tables; unit37, DB30, RLS43, concurrency40; format/lint/typecheck/build/whitespace.
- Evidence `docs/implementation/evidence/M5.1/validation.md`; no UI/Send/public/Storage gate claimed; no Freeze conflict. Final implementation SHA recorded after atomic commit.

### M5.1 final code / M5.2 start

- M5.1 final implementation SHA: `de1eac10901ea402ecb11bfce22b102ff6b411c3`; PASS.
- M5.2 starting SHA: `de1eac10901ea402ecb11bfce22b102ff6b411c3`; branch `codex/m5-commercial-quotes`; user authorization continues through the plan.
- M5.2 status: `IN_PROGRESS`.
- Objective/contracts: plan M5.2; Freeze Storage/quote snapshot;02 E36/E37;03 T36/T37,OBJECT/LINK,independent Storage policies,exact object lock/quota/lifecycle and bounded type validation; common C-DB/AUTH/TX/EVIDENCE.
- Prerequisite M5.1 PASS, M4 durable queue available. Allowed surface: one forward schema/Storage policy chain, storage/PDF adapters and named file commands/queries, narrow SYSTEM claim/context/evidence extensions, private provider config, isolated real Storage test harness, justified pinned processing dependencies and evidence.
- Acceptance: exact19-table prefix; tenant-safe metadata/link and single attachment; reservation+link before bytes; atomic quota; uploader/visibility/key immutability; READY sealed; real authenticated Storage INSERT/SELECT/UPDATE/DELETE cases; deterministic PDF snapshot/hash; decode/type/size/time bounds; no network inside long transactions; RLS/claims and rollback.
- Non-goals: future attachment tables, public upload, broad service_role proxy, quote Send/Accept UI before M5.3/.4, active preview/sanitization claims, retention purge before M16, PSP or production activation.

### M5.2 — PASS

- Final prefix:12 migrations,19 application tables,0 public relations. Fresh replay and populated10→12 preservation PASS.
- Gates: unit44, DB33, RLS48, concurrency45, real Supabase Storage4, E2E11;185 applicable cases PASS,0 failures/skips. Last DB addition proves actual cross-tenant uploader/replacement/retention foreign-key failures. Format/lint/typecheck/build/diff-check PASS.
- T36/T37, lifecycle/quota/immutable bytes, exact quote links, JWT-independent provider policies, bounded file inspection and deterministic controlled PDF. No SYSTEM file writer/public upload yet; generated-PDF outbox integration is M5.3.
- Dependencies: @cantoo/pdf-lib2.11.1, @cantoo/fontkit2.0.12, sharp0.35.5 (patched; deduplicated through Next too); controlled digest-verified NotoSans2.015 with SIL OFL1.1.
- Decisions FILE-001/002 and PDF-001; inherited Next/source-map security advisories recorded as DEFERRED_FINDING-M5-SEC-001 for mandatory release remediation. This is not a commercial/security release PASS.
- Evidence: docs/implementation/evidence/M5.2/validation.md and reproducible upgrade fixture. No Freeze conflict or remote/production mutation. Final code SHA recorded after atomic commit.
- User steering: explicitly requested completion of all M5; continue M5.3 then M5.4 without fresh scope confirmation.

### M5.3 — IN_PROGRESS

- Starting SHA / M5.2 final implementation SHA: `5742cb84d83b11ee17674e455b2fd617aeb54251`; branch codex/m5-commercial-quotes, clean after M5.2 commit.
- Plan v1.1-final/hash above; prerequisite M5.1/M5.2 and M4 PASS; user explicitly requests finish M5.
- Objective: SendQuote, RejectQuote, CancelQuote, AcceptQuote MANUAL; management UI from sealed presentation; transactional PDF reservation/link/queue with generation/storage outside locks, current durable SYSTEM claim and atomic local finalization.
- Normative: Freeze quotes/Storage/async;02E09–E12/E36/E37/E45;03T09–T12/T36/T37/T43/T45/T49,QUOTE/ACCEPT/OBJECT/LINK and SYSTEM scoped origin, lock/evidence/receipts.
- Allowed: forward migration for guards/grants/policies/helpers (no new tables); quote command/query and UI/actions; exact PDF claim processor and existing outbox finalizer/runner; provider wrapper/config; DB/RLS/concurrency/Storage/E2E evidence. Shared schema/interfaces single writer root.
- Public behavior: O/M can draft/revise/issue/present immutable quote, await exact PDF and record manual acceptance; new sent revision supersedes prior eligible revision; one compatible acceptance per series; no rewrite of historical content. UI invokes named commands after own auth/org/role checks.
- Tests: send-vs-accept and concurrent revision, stale/version/hash/idempotency, expiry/supersede, sealed snapshots/PDF hash, no acceptance without issued PDF, atomic reservation/queue/audit/receipt rollback, current/stale claim and storage retry, role/tenant/context boundaries, manual flow E2E. Standard/static/build/upgrade gates.
- Non-goals: PUBLIC_CAPABILITY Accept until M5.4; jobs/orders/conversion destinations; financial facts; arbitrary SYSTEM IDs/service-role proxy; automatic provider email promises; production push/deploy.
- Completion: immutable snapshot/PDF and manual state graph proven with actual roles/connections, UI/E2E and evidence PASS; then M5.4.

### M5.3 — PASS

- Start5742cb84d83b11ee17674e455b2fd617aeb54251; lifecycle migrations006/007, no new tables. Send/Reject/Cancel/Accept MANUAL, sealed presentation/private PDF, current-claim delivery and management UI complete.
- Final gates: unit46, DB33, RLS51, concurrency53, real Storage5, E2E12 =200 PASS, zero failure/skip. Empty14 migrations/19 tables/0 public relations and populated12→14 preservation PASS. Format/lint/typecheck/build/font tracing/diff-check PASS.
- Evidence docs/implementation/evidence/M5.3/validation.md and upgrade-fixture.mjs; independent static reviewer found no blocking issue.
- Decision PDF-002: claimed processor reserves explicit PDF/link before bytes, then READY/audit/final receipts/outbox DONE commit atomically. Generated storage is separate from ordinary JWT uploads.
- Limit: inherited release security finding M5-SEC-001 remains; local gateway timeout after denied large upload remains bounded/retriable, not a permissive fallback. No production/remote mutation or automatic quote email claimed.
- Final code SHA recorded at next M5.4 start after atomic commit.

### M5.4 — IN_PROGRESS

- Starting SHA / M5.3 final SHA96be95624e40b022d638af1db0beb33a64e3a806; branch codex/m5-commercial-quotes. Approved plan v1.1-final/hash unchanged and reverified; prerequisite M5.3 PASS.
- Objective: ResolvePresentedQuoteCapability, internal ConsumeAcceptanceCapability and AcceptQuote PUBLIC_LINK, public presented page/PDF and management issue/revoke controls.
- Contracts:02E09–E12/E48/E49;03T09–T12/T43/T48/T49,QUOTE/ACCEPT/CAP/AUDIT/RECEIPT/OBJECT/LINK; exact ERRATA-03-001. Allowed files: one forward public authorization migration; separate public pool/context/service; quote public/management UI/actions; scoped header/logging config; required tests/evidence. No new tables.
- Authority derives only from a256-bit token hash bootstrap on the same transaction/connection, then exact capability context. No client tenant/quote/series authority, Auth impersonation, broad SALES/series grant or public upload. Narrow row_locker helper locks own organization before series; public consumes only with immutable acceptance+snapshot+audit+receipt in the same commit.
- Acceptance: actual app_public_runtime/FORCE RLS/context/pool/savepoint/A-B/VIEW/action/expiry/revocation/consumption/hash negatives; exact snapshot/PDF scope; double submit/revision/manual/revoke races; receipt mismatch/replay; rollback and row_locker real-update denial; anonymous browser E2E, full static/build/migration/upgrade/regression gates.
- Non-goals: portal/customer account, public finance/receipts, external messaging, M6 onward or release/deploy.

### M5.4 and integrated M5 — PASS

- Starting/M5.3 SHA96be95624e40b022d638af1db0beb33a64e3a806; forward migration202610160008_m5_4_public_quote_acceptance.sql.15 migrations/19 app tables/0 public relations. No normative changes.
- Completed hash-only public resolution, exact ERRATA-03-001 lock helper, dedicated PUBLIC pool/context and column-scoped FORCE RLS; immutable PUBLIC_LINK acceptance/own receipt/audit/consumption in one commit. Management encrypted-closure issue/revoke controls and anonymous sealed presentation/private PDF complete.
- Integrated final gates: unit46, DB36, RLS58, concurrency62, actual Supabase Storage5, production-server E2E13 =220 PASS; zero final failures/skips. Final RLS7 extra assertions PASS. Full clean replay and populated14→15 preservation of every row/column in all19 tables (including real command-created MANUAL acceptance/READY PDF) PASS; disabled app triggers0.
- Format/lint/typecheck/build/public-font trace/diff-check PASS. Anonymous390×844 flow has no horizontal overflow; screenshot visually inspected. Exact bytes, revocation, consumed denial and receipt reload tested.
- Decisions CAP-001 (public bootstrap/column grants/own receipt) and TEST-002 (compiled E2E server after dev-manifest corruption). Initial broad grant proposal was auto-review rejected before writes; narrowed version approved and validated. User explicitly reaffirmed migration authorization. Browser test refinements respect at-least-once retry and Next streamed notFound semantics; no permissive fallback.
- Evidence docs/implementation/evidence/M5.4/validation.md, upgrade scripts and docs/implementation/evidence/M5/integrated-validation.md. Independent read-only specialist found no confirmed blocking issue.
- Limits: inherited dependency advisory M5-SEC-001 remains mandatory before release; hosted pooler/deployment/retention/provider operational evidence remains M16. No financial/analytics milestone, M6 execution, production migration/deploy, automatic quote email, remote push/merge/CI PASS claimed.
- Final implementation SHA recorded in documentation closure after atomic M5.4 commit.

M5 final integrated implementation SHA: `18405ae36663b98c8b38d688b2062a9fbab631f0`. M5.1–M5.4 PASS;220 applicable cases. Subsequent closure changes documentation only.

### M6.1 — PASS

- Start `ef84b3aa3070275bcfa1e3c299fea471f383b961`, detached HEAD; user authorized
  M6 autonomous implementation/review/delivery. Canonical plan and normative
  hashes reverified; no normative changes or new dependencies.
- Six forward migrations `202610170001`–`006`;21 migrations/27 tables/0 public
  relations. T13–18/T38–39, conversion prefix FKs/unique, FIELD/ASSIGN/LINK and
  independent JWT Storage selectors, strict visit-only scope/minimum DTOs.
- Foundation commands, fifteen Field query entrypoints and field object lifecycle
  implemented. No job/visit lifecycle/conversion/UI completion claimed yet.
- Final gates: unit46/DB40/RLS64/concurrency68/actual Storage7 =225 PASS,0 final
  failure/skip. Clean replay, populated15→21 preservation of every old column in
  all19 prior tables, exact same-tenant wrong-job FK, static/build/diff-check PASS.
- Independent read-only review findings corrected and tested; decisions FIELD-001
  through003. Evidence `docs/implementation/evidence/M6.1/validation.md`.
- Inherited dependency advisory M5-SEC-001 remains before release. Production
  pooler, deployment, provider operations and finance/analytics gates not claimed.
- Final implementation SHA is recorded at M6.2 start after this atomic commit.

### M6.2 — IN_PROGRESS

- M6.1 final/start SHA `891c4d217b27305fe03b7dd40ea2f8ffb32d3dea`, clean detached
  worktree; approved plan/hash unchanged. User authorization continues.
- Scope: ConvertAcceptedQuote/ConvertRequest FIELD, StartJob/HoldJob,
  RescheduleVisit/StartVisit/CompleteVisit/MarkNoShow/CancelVisit; agenda and BFF.
- Contracts: 02 E07/E12–E16;03 conversion XOR/write-once, FIELD/ASSIGN, job/visit
  graph, FIRST/RETURN and start prerequisites; C-DB/AUTH/TX/TEST/EVIDENCE.
- Allowed: one forward guard migration, execution lifecycle service, narrow legacy
  conversion DTO/query integration, authenticated Field actions/pages/navigation,
  tests/evidence. No materials/checklist completion/job completion before M6.3.
- Acceptance: one execution destination under races/new-key retries; preserve sealed
  acceptance/PDF; same-customer source lineage; manual SERIES receipt compatibility;
  worker assignment/auth per action, no auto StartJob, correct NO_SHOW/replacement,
  stale/state failures and mobile agenda E2E. No finance, Textile or deployment.

### M6.2 — PASS

- Start891c4d217b27305fe03b7dd40ea2f8ffb32d3dea; three forward migrations007–009,
  24 migrations/27 app tables. Conversion, named job/visit lifecycle and responsive
  services/agenda pages complete; accepted history and legacy receipts preserved.
- Unit50/DB40/RLS65/concurrency75/E2E14 PASS; affected mobile flow rerun PASS after
  final pending-upload ownership policy. Prior real Storage7 remains M6.1 evidence.
  Static checks/build/upgrade/diff-check PASS. Independent contract/security review
  integrated; no source conflict or normative edit. Evidence M6.2/validation.md.
- FIELD-004 bounded accepted operational description and M6-E2E-001 colocated
  real provider fixture recorded. Preview3100 uses isolated synthetic accounts.
- Inherited M5-SEC-001 remains before release; no production/remote mutation.
  Final code SHA is recorded at M6.3 start after this atomic commit.

### M6.3 — IN_PROGRESS

- Start/M6.2 final SHA `1b31189bcf76515ca7f54aac22ad2b6302409b98`, clean detached
  worktree. Plan v1.1-final/hash unchanged; M6.1/M6.2 PASS and user authorization.
- Contracts:02 E13–18/E36/E38–39, completion rules1069;03 T13–18/T36/T38–39,
  FIELD/OBJECT/LINK, PDF current-claim allowlist; Freeze versioned PDF/async.
- Commands: Complete/UndoChecklistItem, Record/VoidMaterialUsage, CompleteJob,
  CancelJob, CreateReturnJob; operational evidence UI and on-demand JOB_PDF.
- Allowed: forward authorization/guard migration, Field services/actions/pages,
  bounded generated-PDF adapter/processor and existing outbox runner, focused
  unit/DB/RLS/concurrency/real Storage/mobile tests and evidence. Root sole writer.
- Acceptance: exact material quantity/no worker cost, append-only correction;
  delivery ack+completed visit or audited exception+all visits terminal+required
  checklist+READY evidence, no reopen, return fresh/no debt. PDF uses captured
  versioned operational snapshot, current durable claim, explicit private job link,
  quota/max50, exact bytes and atomic finalization. No network/render under locks.
- Decision FIELD-005: CancelJob rejects running visits until explicitly completed
  with actual outcome, then cancels all SCHEDULED visits atomically. On-demand PDF
  does not block operational completion on file quota and never counts as evidence.
- Gates: meaningful state/assignment/tenant negatives, true concurrent connections,
  rollback/idempotency, Storage seal/revoke, stale PDF claims/retry, full regression,
  clean+populated migration, build/static/diff-check and independent read-only review.
- Non-goals: Textile, finance/automatic debt, inventory/AP, offline sync, production
  mutation, remote push/deploy or inherited dependency upgrade.

- Resumed2026-10-17 on the same starting SHA, preserving all root-owned M6.3
  changes and ignored local Auth configuration. User explicitly requested M6.3
  completion. Final standalone gates run on54331 and real Storage on56321/56322;
  authenticated preview3100/provider55321/55322 remains active and is not reset.
  Independent static reviewer rechecked all prior findings and the actual NFT
  dependency closure: PASS, no remaining concrete defect.

### M6.3 and integrated M6 — PASS

- Starting/M6.2 SHA `1b31189bcf76515ca7f54aac22ad2b6302409b98`. Five forward
  migrations010–014;29 migrations/27 app tables/0 public relations. No normative
  changes, dependency additions, finance/automatic debt or Textile implementation.
- Completed named checklist/material commands, evidence upload/download and repair,
  acknowledged job completion, atomic cancellation, fresh linked technical return,
  private captured JOB_PDF and current-claim delivery with quota/parent locks.
- Final unit52/DB40/RLS65/concurrency84/actual Storage8/production browser14 =263
  applicable cases PASS, zero final failures/skips. DB40 includes empty replay and
  populated upgrade preservation. Static/lint/typecheck/format/build/NFT dependency
  closure/diff-check PASS. Browser14 evidence retained from the same compiled
  application; current run repeated all standalone and actual-provider gates.
- Independent static specialist PASS; all findings corrected. Evidence:
  `docs/implementation/evidence/M6.3/validation.md` and integrated M6 evidence.
  TEST-004 selects isolated Storage57321/57322 after port collision with another
  preview. Neither shared preview was reset; ignored `.env.local` preserved.
- Preview3100 remains active; real Auth/SSR HTTP access was verified during the
  prior authentication repair. No production migration, push, merge or deploy.
  Inherited M5-SEC-001 and hosted pooler/release evidence remain later gates.
- Final implementation SHA is recorded in the documentation closure immediately
  after the atomic M6.3 commit. Work is retained on `codex/m6-field-complete`.

M6.3 final implementation SHA: `49a951c4ea87f142de4a74cbd820af727391426d`.
M6.1–M6.3 PASS;263 applicable cases. The following closure changes documentation
only and records this code revision for reproducibility.

### M7 final closure — PASS (2026-10-17)

- Validated M7.3 code SHA `4994e454001ff06076393fdfdcf10795daed2140`.
- M7.1/M7.2/M7.3 PASS,302/302 applicable tests; final integrated browser15/15.
- Final format/lint/typecheck/build/diff PASS. All disposable Storage/E2E providers
  stopped; user preview providers55321/56321 remain running and untouched.
- Changed closure files: IMPLEMENTATION_STATUS.md, docs/implementation/CONTINUATION.md,
  evidence/M7.3/validation.md and evidence/M7/integrated-validation.md. Documentation
  only; no additional code or test changes after the validated implementation.
- M8 was not started. Inherited M5-SEC-001 and hosted release evidence remain outside
  M7. No unresolved M7 invariant, silent fallback or skipped acceptance criterion.

### UI-M11 — PASS (2026-10-18)

- User authorized visual integration between M11 and M12, including local commits.
- Starting SHA a9344c42abffdc9dbdeb9dcfe873a460826f4993; branch codex/oficina-m11-integration.
- Main plan docs/implementation/06_IMPLEMENTATION_PLAN.md v1.1-final, canonical LF
  SHA256 6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d.
- Bounded plan: docs/implementation/UI_M11_INTEGRATION_PLAN.md. All eight normative
  hashes verified. Source worktrees clean; refs match the user-provided SHAs.
- Integrate UI-01 on the functional M11 base; preserve commands, queries, L-FIN,
  chronology, role/tenant restrictions, pagination and financial form recovery.
- Allowed surface src/app, UI tests, local harness and implementation evidence.
  No server/schema semantics, normative documents, dependencies or M12+ changes.
- Coordinator owns ledger/integration; read-only scout reviews route coverage.
- UI-M11.1 PASS: route/action/form/query inventory and coverage matrix, selective
  port of the approved visual direction without replacing M11 or its ledger.
- UI-M11.2 PASS: common shell, role-scoped navigation, Textile and finance through
  M11, complete forms/history/pagination and exact retry/success recovery.
- UI-M11.3 PASS: unit54/DB55/RLS82/concurrency132/goldens38/browser25 =386 distinct
  applicable cases. Production browser repeats11/11,2/2,reflow1/1 PASS; formatter,
  lint,typecheck,build,diff-check and independent read-only review PASS.
- Evidence: docs/implementation/evidence/UI-M11/{coverage.md,validation.md,
  screenshots/README.md};25 real PNGs,320/390/768/1440, focus/keyboard/Escape,
  reduced-motion, no overflow, private receipts and O/M/W/tenant restrictions.
- No src/server, migration, dependency or normative changes. Historical evidence
  images restored; generated local change observed in82d4 preserved untouched.
- UI-M11.4 PASS: local implementation commit eccd78fa43178d707f1aa6c479612bb35916c4f7;
  closure updates documentation only. Plan commit395c826; no application changes
  after the validated implementation. Changed modules/files are listed by this
  commit: src/app, local harness/scripts, UI tests and implementation evidence.
  Synthetic preview3221/provider62321 remains persistent and isolated from tests.
  M12, Finance52/52, analytics44/44 and release remain outside this integration.

## LAN-001 CI formatting follow-up

- IN_PROGRESS; base df99f2a; plan docs/implementation/LOCAL_LAN_TEST_PLAN.md.
- Scope: format .local/lan-live.mjs only; preserve gateway behavior and domain contracts.
- Checks: repository formatting, lint, typecheck and diff check.
- PASS: Prettier repository check, ESLint --max-warnings=0, tsc --noEmit and git diff --check.
- Validation used pinned local tool entrypoints after frozen dependency restoration; initial sandbox registry access failed, restored successfully outside sandbox.
- Outcome: formatting-only helper correction; no runtime/domain changes. Final SHA is the LAN-001 follow-up commit containing this entry.
