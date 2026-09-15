# 06_IMPLEMENTATION_PLAN — jabotiOS

**Versão:** `1.1-final`
**Data:** 14/09/2026
**Baseline Git:** `7e48d414ba35037456a9a1290fa80ad7d797866a`
**Status:** `READY_FOR_CODEX_EXECUTION` — iniciar M0 exige autorização explícita do usuário

## 1. Purpose

Este documento é o mapa final de realização do jabotiOS V1: dependências, milestones M0–M17, steps, objetos de banco, commands/queries, autorização, testes, evidência e gates. Ele substitui o rascunho v1.0 truncado e o candidato v1.1.

O plano não redefine arquitetura, domínio, invariants, RLS, goldens ou métricas. Código e testes serão evidência de realização; nunca autoridade sobre os contratos.

## 2. Autoridade normativa e identidade documental

Precedência:

1. `ARCHITECTURE_FREEZE_v1.md`;
2. `02_DOMAIN_DATA_MODEL_DETAILED.md`;
3. `03_DATABASE_SCHEMA_AND_RLS.md`, corrigido somente pela errata adotada `CONTRACT_ERRATA_03_04_v1.md` em `ERRATA-03-001`;
4. `04_FINANCIAL_INVARIANTS_AND_GOLDENS.md`, corrigido somente pela mesma errata adotada em `ERRATA-04-001`;
5. `05_ANALYTICS_METRICS_CONTRACT.md`;
6. `POST_FREEZE_CONTRACT_VALIDATION.md` e sua atualização de adoção;
7. `AGENTS.md` para método de execução;
8. este Implementation Plan apenas para ordem, escopo e aceite.

Candidate, Cross-Audit, Patch Log e tese são rationale subordinado. `01_ARCHITECTURE_DOMAIN_PRE_SKETCH.md` é histórico e não é fonte de implementação. `CONTRACT_COVERAGE_GAPS`, `IMPLEMENTATION_PLAN_AUDIT`, `M0_M7_RECOVERY_REPORT`, `M8_M17_CANDIDATE` e `OPEN_FINDINGS` foram usados apenas como pistas auxiliares; cada ponto incorporado foi reconfrontado com as fontes acima.

| Referência | Arquivo | SHA-256 dos bytes examinados/adotados |
|---|---|---|
| Freeze | `docs/architecture/ARCHITECTURE_FREEZE_v1.md` | `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3` |
| 02 | `docs/schema_contracts/02_DOMAIN_DATA_MODEL_DETAILED.md` | `f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e` |
| 03 | `docs/schema_contracts/03_DATABASE_SCHEMA_AND_RLS.md` | `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b` |
| Errata 03/04 adotada | `CONTRACT_ERRATA_03_04_v1.md` | `4d01c11639985d66f031bd1a72721314c601c0c220aedae1e5eac549595dacd7` |
| 04 | `docs/schema_contracts/04_FINANCIAL_INVARIANTS_AND_GOLDENS.md` | `b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4` |
| 05 | `docs/schema_contracts/05_ANALYTICS_METRICS_CONTRACT.md` | `74b5cc212a768a8936bed9b9e95ee70e2a99c3e0408b3071c62ab192fc6300a4` |
| Validation | `docs/schema_contracts/POST_FREEZE_CONTRACT_VALIDATION.md` | `84ff1827ad662448ac5791e3908536668d1dafeddd87c2e698790ad9474a77f3` |
| AGENTS | `AGENTS.md` | `c0b8476a73c23fe7fae9a3852167c025f0caa3896ff8b3a5ccc4a60968e04055` |

Os hashes de Validation e AGENTS nesta tabela identificam os bytes de entrada examinados. Suas versões consolidadas registram a identidade deste plano sem criar dependência circular de hash. Na integração ao repositório, verificar novamente os bytes efetivamente versionados sem alterar semântica.

Baseline contratual: 50 entidades, 50 tabelas, 20 famílias RLS, 52 goldens financeiros e 44 contratos de métricas.

## 3. Estado real do repositório

Inspeção read-only do GitHub `01110100chony/JabotiOS`, branch `main`, em 14/09/2026:

- `main` em `7e48d414ba35037456a9a1290fa80ad7d797866a` (`structure docs`);
- árvore `a48fb230d79855b6874ab9378f296590fe478209`;
- repositório privado, branch sem proteção na inspeção;
- documentação e `AGENTS.md` presentes;
- nenhum `package.json`, lockfile, aplicação Next.js, migration, teste ou CI;
- nenhum `06_IMPLEMENTATION_PLAN.md`, errata ou recovery report versionado em `main`.

Logo, o projeto continua greenfield de software. Não existe implementação parcial a preservar nem teste executado a alegar. A adoção deste plano e da errata deve ocorrer em commit documental próprio antes de M0.1.

## 4. Decisões físicas delimitadas

1. Uma aplicação Next.js App Router, TypeScript strict, um `package.json`, pnpm, Drizzle + SQL explícito, Supabase Auth/PostgreSQL/Storage e Vercel. Um deploy; sem workspace/monorepo interno.
2. Somente os schemas SQL contratuais `app`, `app_private` e `app_read`; nunca schema por tenant ou bounded context.
3. `src/app` para UI/transport; `src/server/access`, `customers-sales`, `execution`, `finance`, `platform`, `analytics` e `db`. Criar diretório apenas no step que o usa.
4. Commands/queries nomeados conforme 02. Helpers como append de audit/receipt não são endpoints ou commands genéricos expostos. Sem repository base, command bus, DI container ou unit-of-work framework.
5. Migrations SQL forward-only em `supabase/migrations`. Drizzle tipa acesso, mas não substitui SQL explícito de RLS, grants, locks, views e constraints.
6. `PaymentProvider` e `StorageProvider` são boundaries reais. PDF/email recebem entradas controladas. Não criar ports vazios de IA, WhatsApp ou messaging.
7. A estratégia de geração de número humano é `IMPLEMENTATION_DECISION-NUM-001` no primeiro step consumidor. O plano não prescreve UUID parcial/completo, contador ou tabela. Restrições: UUID permanece autoridade; `public_number` é único por tenant; não promete numeração fiscal/sequencial; qualquer configuração exposta deve caber no contrato vigente ou exigir amendment explícito.
8. Money usa bigint/string e minor units; quantidades usam decimal exato validado lexicalmente. Nenhum float ou status manual substitui facts.
9. Service worker cacheia somente app shell/assets públicos versionados. Respostas de domínio, PII, finance e URLs assinadas não entram no cache offline V1. Mutations são online-only e retentativa visível preserva `client_operation_id`.
10. Versões Node/Next/libs são resolvidas e pinadas em M0 usando versões estáveis suportadas naquele momento; não são antecipadas neste documento.
11. O ambiente de testes separa: PostgreSQL reproduzível para schema/RLS/locks; Supabase real e isolado para Auth/Storage; sandbox externo apenas nos gates próprios. Credencial owner/service-role não conta como prova de RLS.
12. M15 é um track de PSP. Ele não bloqueia Pilot nem First Paying Customer em perfil `MANUAL_ONLY`; bloqueia somente ativação do perfil `PSP_ENABLED`.

## 5. Definição do MVP e perfis de release

O MVP V1 permite: autenticar e escolher organization; gerir OWNER/MANAGER/WORKER; cadastrar CRM/intake/catálogo; enviar e aceitar orçamento; converter uma vez; executar Field e Textile; emitir receivable; registrar/alocar pagamento manual; corrigir/baixar/reverter/restaurar por facts; gerar recorrência; consultar as 44 métricas; operar arquivos/audit/outbox/inbox; e cumprir recovery/retention.

Fluxos obrigatórios:

```text
customer → request → quote → job → visit → completion → receivable → manual payment/allocation
customer → request → quote → production order → operations/events → delivery → receivable → manual payment/allocation
```

Aceite não converte automaticamente. Execução não emite dívida automaticamente. Registrar payment não aloca sem instrução explícita.

Perfis finais:

- `MANUAL_ONLY`: PSP desabilitado; M15 pode ficar `NOT_APPLICABLE_FOR_RELEASE_MODE`, com M12/Fake Provider e 52 FG ainda obrigatórios.
- `PSP_ENABLED`: M15 PASS em sandbox, validação comercial/KYC concluída e ativação LIVE separadamente autorizada; dinheiro real nunca é requisito para provar o adapter.

First Paying Customer significa cliente pagando pelo jabotiOS sob hosting comercial e controles do Freeze; não exige que um recebimento do tenant atravesse o PSP.

A condição de segurança do Freeze permanece: nenhum fluxo PSP operacional com dinheiro real pode ser ativado antes de M15 PASS e de autorização LIVE explícita.

## 6. Grafo de dependências

```mermaid
flowchart TD
    M0 --> M1 --> M2
    M2 --> M3
    M2 --> M4
    M3 --> M51["M5.1"]
    M4 --> M51
    M51 --> M52["M5.2"] --> M53["M5.3"]
    M53 --> M54["M5.4"]
    M53 --> M61["M6.1"]
    M61 --> M62["M6.2"] --> M63["M6.3"]
    M61 --> M71["M7.1"] --> M72["M7.2"] --> M73["M7.3"]
    M63 --> M8
    M73 --> M8
    M8 --> M9 --> M10 --> M11 --> M12
    M12 --> M13 --> M14 --> M16 --> M17
    M12 --> M15
    M15 -. PSP_ENABLED .-> M16
```

Regras:

- M5.4 está desbloqueado pela errata, mas M6/M7 dependem apenas de M5.3.
- A sequência canônica de schema é `M12 → M13 → M14`; M13 fecha 50/50 antes das métricas finais.
- M15 pode avançar após M12; integração com M14/M15 respeita single-writer em lockfile/shared types.
- M16 aceita `MANUAL_ONLY` sem M15 PASS; `PSP_ENABLED` exige M15 PASS.
- Paralelismo só ocorre entre arquivos/interfaces estabilizados e sem migration writer concorrente.

## 7. Incremental migrations

O catálogo final é exatamente T01–T50. Não criar 50 tabelas em M1. Em prefixos, criar apenas os objects usados e checks com o subconjunto válido; ampliar no step que cria o destino. Nunca deixar UUID sem FK, `NOT VALID` permanente, tabela placeholder ou command prometendo um destino ausente.

| Referência futura | Step de fechamento |
|---|---|
| T43.`capability_id` e actor PUBLIC | M5.1 com T48 |
| T07.`converted_series_id` | M5.1 com T09 |
| T07/T12.`converted_job_id` | M6.1 com T13 |
| T07/T12.`converted_order_id` e XOR final | M7.1 com T19 |
| T26.`correction_id` | M10.1 com T30 |
| T28.`payment_reversal_id` e causa XOR | M11.1 com T27 |
| T25.`attempt_id` | M12.1 com T24; permanece nullable para pagamentos manuais |
| referências T46 a payment/attempt/reversal/restoration | M12.1, todas com FK ativa |
| T07/T09/T13/T19/T23.`recurrence_occurrence_id` | M13.1 com T34/T35 |
| anexos T38/T39, T40/T41, T42 | M6.1, M7.1 e M9.1 |

Cada migration aplica em banco vazio e sobre o prefixo anterior. Views/helpers nunca referenciam tabela ausente. M13.3 compara o catálogo final completo.

## 8. Obrigações comuns

### C-DB

Para cada T: colunas/checks/uniques/FKs/índices de 03; PK e FK tenant-safe; RESTRICT; RLS ENABLE+FORCE; grants explícitos; triggers de identidade, imutabilidade e versão. Facts F não recebem UPDATE/DELETE ordinário. Somas cross-row ficam na transaction service, não em CHECK fictício.

### C-AUTH

OWNER/MANAGER/WORKER e USER/PUBLIC_CAPABILITY/SYSTEM exatamente como 03+Errata. Cada nova família/selector prova A/B, contexto ausente/vazio/inválido, membership suspensa, IDs alterados, cross-tenant parent, pool reuse, rollback/savepoint e escopo W/P/S aplicável. Cada Action/Handler reautoriza.

### C-TX

Validar boundary e principal; abrir transaction no mesmo handle; definir contexto por bind; adquirir locks; reler versão/estado; validar invariant; gravar domain + audit + receipt + outbox necessária; commit. Rede/PDF/email/PSP/file processing fora de transaction longa. Retry conserva operation key e payload hash.

### C-FIN

Todo writer financeiro usa L-FIN: organization; integration accounts; payments; receivables; ALLOCATION, REVERSAL, RESTORATION, CORRECTION, ADJUSTMENT; cada classe em UUID order. Recalcular G/R/A/U e O após locks. Claim de fila é curto; CAS final vem por último. Nenhum retry altera amount/x.

### C-TEST

Unit para matemática/validação; PostgreSQL real para schema/RLS/transactions; duas conexões e barreira para concorrência; oráculos literais independentes para FG/MC; transport para auth/DTO; Playwright apenas onde prova fluxo. TODO/skip não conta como PASS.

### C-EVIDENCE

`IMPLEMENTATION_STATUS.md` registra hash do plano aprovado, hashes normativos, branch/worktree, SHA inicial/corrente/final, milestone/step ativo, status, migrations, arquivos alterados, versões relevantes, comandos/testes e PASS/FAIL/SKIP, role/modo, evidence path, implementation decisions, deviations, blockers e limitações. Evidência fica em `docs/implementation/evidence/<step>/`, sem segredo, PII, token ou signed URL.

Estados exclusivos do ledger: `NOT_STARTED`, `IN_PROGRESS`, `PASS`, `PARTIAL`, `BLOCKED`, `NOT_APPLICABLE`.

### C-GATE

Step PASS exige todos os critérios aplicáveis no mesmo SHA integrado. Milestone PASS exige steps PASS, regressão conjunta e zero blocker impeditivo. PARTIAL/BLOCKED/NOT_APPLICABLE devem justificar exatamente. Nenhum dependente começa sem o prerequisite step PASS.

### C-SCOPE

Scope IN é somente a ficha ativa e suas obrigações comuns. Sem upgrades, refactors, abstractions ou DEFERRED/REJECTED oportunistas. UI só após command/query real. Finding alheio vira `DEFERRED_FINDING`.

Scripts definidos em M0: `format:check`, `lint`, `typecheck`, `test:unit`, `test:db`, `test:rls`, `test:concurrency`, `test:golden`, `test:e2e`, `db:reset:test`, `db:migrate:test`, `db:check`, `build`. Wrappers sem suite ainda existente retornam estado explícito; não simulam PASS.

## 9. Milestones M0–M17

### M0 — Toolchain and execution ledger

**Objetivo:** materializar um repositório executável sem antecipar domínio.
**Dependências:** nenhuma.
**Gate M0:** aplicação mínima compila; ambiente DB reproduzível; CI executa wrappers reais; ledger criado.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M0.1 | Confirmar plan+errata já adotados; criar `IMPLEMENTATION_STATUS.md`; registrar SHA/hashes, branch/worktree e inventory; nenhuma mudança de código | Hashes resolvidos, status inicial `NOT_STARTED`, `git diff --check` |
| M0.2 | `package.json`, lockfile, TS strict, Next App Router mínimo, lint/format/build, `.env.example`; pin de versões e server-only boundaries | install congelado, lint/typecheck/build PASS; nenhum secret client-side |
| M0.3 | Ambiente PostgreSQL testável, harness Vitest/Playwright, scripts, CI, fixtures isoladas e caminho Supabase Auth/Storage opt-in | reset+migration vazia reproduzíveis; workflow falha de verdade em teste negativo controlado e depois PASS |

**Não inclui:** tabela de negócio, PSP, IA, design system amplo, deploy.

### M1 — Tenancy kernel, audit and idempotency

**Objetivo:** criar o núcleo fail-closed sobre o qual todo slice depende.
**Dependências:** M0.3.
**E/T:** E01, E02, E43, E49, E50; T01, T02, T43, T49, T50.
**Gate M1:** bootstrap atômico e tenant isolation com roles reais.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M1.1 | Schemas, conventions comuns, 3 runtime roles + migrator, default privileges; T01/T02/T43/T49/T50; RLS ORG/MEM/AUDIT/RECEIPT/RETENTION; actor PUBLIC ainda ausente | migrations empty/upgrade; constraints, append-only e FORCE RLS PASS |
| M1.2 | context parsers/validator, active membership helper, `app_authz_reader`, `app_bootstrap`, `app_row_locker`, `lock_organization()` e transaction wrapper no mesmo handle | A/B, no-context, invalid mode, pool reuse, rollback/savepoint e forbidden SET ROLE PASS |
| M1.3 | `CreateOrganization`, `UpdateOrganization`, `CloseOrganization`, `SetAdministrativeAccess`, `MyOrganizations`, internal `AppendAudit`/`RecordCommandResult`; 8 retention policies DRAFT antes do audit; idempotency hash | concurrent bootstrap produz 1 organization/OWNER; SYSTEM PLATFORM_ACCESS delimitado; divergent hash falha; atomic rollback |

**Não inclui:** convite, billing automático, purge ou capability.

### M2 — Invitations, team and authenticated shell

**Dependências:** M1.3.
**E/T:** E03; T03, com E01/E02.
**Gate M2:** lifecycle de equipe e seleção explícita de tenant utilizáveis.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M2.1 | T03; `CreateInvitation`, `AcceptInvitation`, `RevokeInvitation`, `ChangeMemberRole`, `SuspendMember`, `RevokeMember`, `TransferOwnership`; token só em hash na T03 | last-owner race, double accept, recipient/email/expiry/revoke, role OWNER proibida, RLS INV PASS |
| M2.2 | Login/callback/logout, `MyOrganizations`, escolha/troca de tenant, shell/settings mínimos; Actions reautorizadas e CSRF/open redirect tratados | transport + Playwright: zero/um/vários tenants, suspended membership, slug spoof e logout cleanup |

Material secreto necessário ao email futuro não fica puro em T03/log/audit/evidence. O mecanismo durável de entrega é decidido em M4.2, com proteção at-rest e retenção delimitada.

### M3 — CRM, intake and catalog

**Dependências:** M2.2.
**E/T:** E04–E08; T04–T08. E11 permanece em M5.
**Gate M3:** cliente → demanda qualificada funciona sem conversão antecipada.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M3.1 | T04–T06; `CreateCustomer`, `UpdateCustomer`, `ArchiveCustomer`, `AddContact`, `UpdateContact`, `ArchiveContact`, `AddServiceLocation`, `UpdateServiceLocation`, `ArchiveServiceLocation`; prefix search; optimistic version | FKs tenant-safe, stale version, contact email-or-phone, no cascade e O/M-only PASS |
| M3.2 | T07/T08 no prefixo permitido; `CreateServiceRequest`, `QualifyRequest`, `CloseRequest`, `CreateCatalogItem`, `UpdateCatalogItem`, `ArchiveCatalogItem`; library MONEY-001 para uso futuro, com HALF_UP/rateio/lexical decimal | BRL, 9e15 limit, invalid scale/NaN, no CONVERTED branch e unit oracles PASS |
| M3.3 | BFF/UI paginados para CRM, intake e catálogo; sem botão para command ausente | E2E customer→request→qualified; A/B isolation em queries |

**Não inclui:** quote, execução, receivable, anonymization ou dedupe automático de customer.

### M4 — Transactional outbox and runner

**Dependências:** M1.3; M4.2 também M2.1/M2.2.
**E/T:** E45; T45.
**Gate M4:** enqueue atômico, claim/CAS/retry/replay e primeiro email transacional testado.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M4.1 | T45; `EnqueueEffect`, `ClaimOutbox`, `FinalizeOutbox`, `ReplayOutbox`; batch 20, budget 45s, timeout 10s, lease 90s, attempts 8 e backoff de 03 | SKIP LOCKED, stale claim, retry/terminal/replay/fairness básica e rollback atômico PASS |
| M4.2 | Route interna autenticada que aguarda lote; adapter SMTP mínimo para invitation; payload versionado e material de convite protegido at-rest | unauthorized route 401; no fire-and-forget; simulated delivery/retry; logs e evidence sem token |

**Não inclui:** broker, Redis, campanha, push ou task PLATFORM com tenant nulo.

### M5 — Quote, sealed PDF, capabilities and acceptance

**Dependências:** M3.2, M4.1; envio usa M4.2.
**E/T:** E09–E12, E36, E37, E48; T09–T12, T36, T37, T48; extensões T07/T43.
**Gate M5:** quote/revision/snapshot/PDF e aceite manual+público íntegros.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M5.1 | T09–T12/T48; T07.converted_series_id; T43.capability_id; `CreateQuoteSeries`, `CreateQuoteRevision`, `EditDraftQuote`, `AddQuoteItem`, `EditQuoteItem`, `RemoveDraftQuoteItem`, `IssueQuoteCapability`, `RevokeCapability`; `ConvertRequest` target SERIES; NUM-001 registrada | 1..N, one SENT, DRAFT-only edits, request→series idempotency/race, tenant FKs, token 256-bit/hash e prefix checks PASS |
| M5.2 | T36/T37, StorageProvider, `ReserveUpload`, `FinalizeUpload`, `RejectUpload`, `ReplaceObject`, `AttachReservedObject`, private bucket policies, `lock_stored_object`, deterministic quote PDF from sealed snapshot | Supabase Storage real: operation policies, quota race, READY seal, type/decode limits, exact PDF hash |
| M5.3 | `SendQuote`, `RejectQuote`, `CancelQuote`, `AcceptQuote` MANUAL; UI e presentation gerada de dados selados; outbox row no commit e PDF/email executados depois, sem transaction longa | send-vs-accept race, expiry, supersede, immutable snapshot, retry existing acceptance e E2E manual PASS |
| M5.4 | `ResolvePresentedQuoteCapability`, `ConsumeAcceptanceCapability`, `AcceptQuote` PUBLIC_LINK usando ERRATA-03-001 e rota `/q/[token]` | app_public_runtime real, lock da série, accept-vs-revoke, double submit/revision race, scope/token negatives e atomic consumption PASS |

**Proibido em M5.4:** broad SALES grant, ID do request como authority, USER/SYSTEM como ator público, consumo fora do commit ou portal de customer.

### M6 — Field execution

**Dependências:** M5.3.
**E/T:** E13–E18, E38, E39; T13–T18, T38, T39; extensões T07/T12.
**Gate M6:** aceite/request → job → visits → delivery/completion/return com WORKER restrito.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M6.1 | T13–T18/T38/T39; converted_job FKs; FIELD/ASSIGN/LINK selectors; `CreateJob`, `PrepareJob`, `AssignJob`, `RevokeJobAssignment`, `AssignVisit`, `RevokeVisitAssignment`, `InstantiateChecklist`, `ScheduleVisit` | FIRST unique, zero visits only preparation/exception, W job-vs-visit scope, no cost fields, attachment quota PASS |
| M6.2 | `ConvertAcceptedQuote`/`ConvertRequest` FIELD; `StartJob`, `HoldJob`, `RescheduleVisit`, `StartVisit`, `CompleteVisit`, `MarkNoShow`, `CancelVisit`; agenda/UI | conversion idempotency/race, StartVisit requires IN_PROGRESS, NO_SHOW no service, invalid transitions PASS |
| M6.3 | `CompleteChecklistItem`, `UndoChecklistItem`, `RecordMaterialUsage`, `VoidMaterialUsage`, `CompleteJob`, `CancelJob`, `CreateReturnJob`, JOB_PDF/evidence | T18 content immutable after record; only voided_at/void_reason set once; correction inserts new usage; no ordinary DELETE; all visits terminal, delivery ack, required checklist/READY evidence, no reopen, return is new job/no auto debt PASS |

**Não inclui:** estoque, route optimization, automatic receivable ou warranty billing.

### M7 — Textile linear execution

**Dependências:** M6.1 e M5.3.
**E/T:** E19–E22, E40, E41; T19–T22, T40, T41; extensões T07/T12 e XOR final.
**Gate M7:** order linear conserva quantidade até entrega.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M7.1 | T19–T22/T40/T41; converted_order FKs/XOR; `CreateProductionOrder`, `AddProductionItem`, `EditDraftProductionItem`, `ReleaseProductionOrder`, `AssignOperation`; `ConvertRequest`/`ConvertAcceptedQuote` target TEXTILE; attachments | 1..N items/ops, sequence unique, Field-vs-Textile conversion race/idempotency, W assigned scope PASS |
| M7.2 | `StartProductionOrder`, `HoldProductionOrder`, `StartOperation`, `RecordQuantity`, `CompleteOperation`, `SkipOperation`, `RecordGood`, `RecordLoss`, `OpenRework`, `RecordReworkPass`, `ResolveRework`; `production_item_balances` | g+l+p≤I, terminal g+l=I/p=0, REWORK_PASS creates no unit, prior op terminal, skip BYPASS_NO_OUTPUT PASS |
| M7.3 | `CompensateQuantity`, `RecordFinalLoss`, `ReduceProductionScope`, `ReduceScope`, `RecordDelivery`, `MarkReadyForDelivery`, `DeliverOrder`, `CancelProductionOrder`; UI | last applicable operation only, ready≥0, partial delivery open, delivered=agreed, compensation/downstream race PASS |

**Não inclui:** PCP/MRP/BOM/WMS, inventory, capacity, lots, graphs ou auto receivable.

### M8 — Receivables and canonical commercial origin

**Dependências:** M6.3, M7.3.
**E/T:** E23; T23.
**FG:** FG-051.
**Gate M8:** obrigação manual/quote/job/order imutável sem duplicate alias.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M8.1 | T23, FIN RLS, financial views prefix-safe e L-FIN roots necessários; recurrence FK ainda ausente | append-only, BRL/minor limits, origin shape/uniques, O/M allow/W/P deny PASS |
| M8.2 | `IssueReceivable` com typed sources; normalizar quote aceita quando cadeia existir; audit/receipt no mesmo commit | FG-051 literal, quote-vs-job race, identical retry returns same, mismatch fails |
| M8.3 | `ReceivableBalance`, `CustomerOutstanding`, `OverdueReceivables`; BFF/UI contas a receber | transport bigint string, tenant isolation, explicit issue after execution; no auto issue |

### M9 — Manual payments and allocations

**Dependências:** M8, M5.2.
**E/T:** E25, E26, E42; T25, T26, T42.
**FG:** 001–007, 030, 031, 041, 042, 046, 047, 050.
**Gate M9:** manual payment/allocation íntegro com duas conexões.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M9.1 | T25/T26/T42; `payment_balances`/`receivable_balances`; attempt/correction FKs ainda ausentes | composite tenant/currency FKs, append-only, financial attachment MANAGEMENT-only PASS |
| M9.2 | `RecordManualPayment`, `AllocatePayment`, typed composite command; L-FIN locks and exact balances | 14 FG listados PASS, incluindo allocation races, rollback/retry, third-party reason |
| M9.3 | canonical payment/allocation queries, receipt attachment, BFF/UI manual finance | E2E unallocated→partial→paid; no PSP required; W/P denied |

### M10 — Corrections and receivable adjustments

**Dependências:** M9.
**E/T:** E28 parcial, E30, E31; T28 parcial, T30, T31; T26.correction_id.
**FG:** 023–028, 040, 043, 052.
**Gate M10:** corrections/adjustments não inventam cash.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M10.1 | T30/T31 e T28 com correction cause; T26.correction_id; substituir financial balance views e criar `canonical_payment_facts` prefix-safe | shape/immutability, no reversal branch yet, 03 catalog prefix PASS |
| M10.2 | `AdjustReceivable`, `DebitAdjustment`, `CreditAdjustment`, `CancelReceivable`, `WriteOffReceivable`, `ReverseAdjustment` | FG-023–025/040/043; credit/writeoff≤O; adjustment dispatcher accepts only the typed closed variants |
| M10.3 | `CorrectAllocation`, `ReleaseAllocation`, `VoidDuplicatePayment`, `CorrectDuplicatePayment`, `CorrectPaymentRecord`; correction-linked withdrawals/new allocations | FG-026–028/052; REALLOCATE conservation; VOID requires R=0/full amount; no refund outbox |

### M11 — Effective reversal and restoration

**Dependências:** M10.
**E/T:** E27, E28 final, E29; T27, T28 final, T29.
**FG:** 014–019, 021, 022, 035–039, 045, 049.
**Gate M11:** reversal/deallocation/restoration mathematics and races PASS.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M11.1 | T27/T29; T28.payment_reversal_id + cause XOR; substituir financial views para reversal/restoration | FK/cause/append-only and final prefix catalog PASS |
| M11.2 | `ReversePayment`/`RecordEffectiveReversal` with explicit x and allocation reversals | FG-014–019/035/037–039/045; bound max(0,r-U)≤x≤min(r,A); atomicity |
| M11.3 | `RestorePayment`, seguido opcionalmente por reutilização explícita de `AllocatePayment` já pertencente a M9.2; UI/history | FG-021/022/036/049; sum restorations≤specific reversal; old allocation not revived |

### M12 — Provider-neutral inbox, identity, reconciliation and Finance Gate

**Dependências:** M11, M4.
**E/T:** E24, E32, E33, E44, E46, E47; T24, T32, T33, T44, T46, T47; T25.attempt_id.
**FG diretos:** 008–013, 020, 029, 032–034, 044, 048.
**Gate M12:** 52/52 FG contra transaction layer real; nenhuma API PSP real necessária.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M12.1 | T24/T32/T33/T44/T46/T47; nullable T25.attempt_id; all T46 FKs; claim helpers, RLS ASYNC/INTEGRATION/FIN; financial views final | schema/chain/identity/account/env/secret DTO negatives; manual payments remain attempt_id NULL |
| M12.2 | Fake `PaymentProvider` test adapter; `PersistVerifiedWebhook`, `ClaimInbox`, `ApplyWebhookFacts`, `ReplayInbox`, `PurgeRawPayload`, `ConfirmExternalPayment`, `ObserveSettlement`, `ObserveFee`, `ObserveDispute`, `AttachConfirmationEvidence`; no production endpoint enabled | FG-008–010/020/029/032–034/044/048; duplicate/out-of-order/stale claim and atomic PROCESSED |
| M12.3 | `ReconcilePayment`, `BindExternalIdentity`, `OpenReconciliationCase`, `LinkVerifiedPayment`, `ConfirmDistinctPayment`, `RejectInvalidEvidence`, canonical queries | FG-011–013; heuristic only opens PENDING; proof required to link/distinct |
| M12.4 | Run literal FG-001..052 on same integrated SHA with real PostgreSQL roles/pool/transactions | 52 pass, 0 fail, 0 skip; counts and concurrency logs retained; `FINANCE_GATE=PASS` |

### M13 — Recurrence and 50/50 schema closure

**Dependências:** M12; uses M3/M4/M6/M7/M8.
**E/T:** E34, E35; T34, T35; all deferred recurrence FKs.
**Gate M13:** exact final catalog, 50/50 tables and no deferred column.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M13.1 | T34/T35; add recurrence_occurrence_id/FKs/uniques to T07/T09/T13/T19/T23; `recurrence_lineage` | migrations empty/upgrade, 50 tables present, tenant-safe lineage PASS |
| M13.2 | `CreateRecurrenceRule`, `EditFutureRecurrenceRule`, `DisableRecurrenceRule`, `GenerateOccurrences`, `SnoozeOccurrence`, `ConvertOccurrence`, `DismissOccurrence` | month-end clamp no drift, WEEK civil, parallel generate, exclusive conversion/retry, disable preserves pending |
| M13.3 | Final `db:check` vs 03+Errata and full regression including 52 FG | 50/50 T, columns/FKs/checks/indexes/grants/RLS/helpers/views; zero extra domain table; `SCHEMA_GATE=PASS` |

### M14 — Analytics 44/44

**Dependências:** M13.
**MC:** 001–044.
**Gate M14:** every MC addressable and tested; dashboard is a build artifact, not a production claim.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M14.1 | Finance MC-001–008 + Customer MC-025–030; read-only REPEATABLE READ; P/T/K/Z parameters and preaggregation | literal MC goldens, fee coverage, restated/historical, boundary/timezone and N:N money tests PASS |
| M14.2 | Commercial 009–015 including `quote_opportunities`, Field 016–024, Recurrence 031–035, Textile 036–044 | one series opportunity, workload dedupe, assigned scope, item+unit+last-op quantities, N:N tests PASS |
| M14.3 | Typed BFF/read models, O/M dashboard, assigned-only W cards, CSV exports with parameters/labels | 44/44 pass, zero denominator NULL, W no tenant totals/finance; build + E2E PASS |

Não é obrigatório criar 44 funções ou 44 cards; cada contrato deve ser individualmente endereçável, rastreável e testável.

### M15 — Optional PSP sandbox track

**Dependências:** M12 e M4.2.
**Gate M15:** obrigatório apenas para release `PSP_ENABLED`; sandbox nunca habilita LIVE automaticamente.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M15.1 | Escolher um provider após spike comercial/técnico; implementar `PaymentProvider`, `CreatePaymentAttempt`, `CancelPaymentAttempt`, `ReconcileAttempt` e dispatch/get/reconcile via outbox | no provider enum in domain; idempotency, timeout/retry/unknown outcome; mock HTTP PASS |
| M15.2 | `ConnectIntegration`, `RotateIntegrationSecret`, `DisableIntegration`, verified webhook route over exact raw body, authenticated account→tenant, durable inbox before 2xx | invalid signature/account/env denied; valid persist under 2s target in representative test; no business apply in HTTP request |
| M15.3 | Opt-in sandbox Pix+Boleto path, duplicate/out-of-order/refund/reconciliation and hosted payment handling | sandbox evidence, revalidate FG-008/009/033/034; no PAN/CVV; `PSP_SANDBOX_GATE=PASS` |

Credencial/sandbox indisponível torna M15 `BLOCKED_EXTERNAL`, sem invalidar `MANUAL_ONLY`.

### M16 — Production readiness, retention and controlled pilot

**Dependências:** M14; M15 somente para perfil PSP_ENABLED.
**Gate M16:** controles do Freeze §17 comprovados para o perfil de release escolhido.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M16.1 | Runbooks de backup contínuo DB+objects, manifest, roles/secrets/config; restore conjunto com integrations suspended/reconciled; monitoring/rate limits/error logs | drill mede RPO≤24h/RTO≤8h, validates references/checksums and recovery; failure alert evidence |
| M16.2 | `ApproveRetentionPolicy`, `RetireRetentionPolicy`, `AnonymizeCustomer`, `RedactAuditPII`, `PurgeObject`; exercitar `PurgeRawPayload` já pertencente a M12.2 sob policy adotada; no generic purge command | approved policy/basis; `stored_objects.legal_hold` and the approved operational hold check block applicable actions; canonical finance/dedupe/snapshots preserved; audit PASS |
| M16.3 | Production isolation, commercial hosting, terms/DPA/subprocessors/processo de titular, admin MFA, incident runbook; assisted pilot and First Paying Customer | gate checklist with named owner/evidence; MANUAL_ONLY accepted or PSP_ENABLED only after M15+explicit LIVE authorization |

First Paying Customer is an operational event, so M16.3 may remain `BLOCKED_EXTERNAL` after code readiness. No agent may fabricate it.

### M17 — Final MVP release gate

**Dependências:** M16.
**Gate M17:** independent integrated evidence and explicit release profile.

| Step | Scope fechado | Evidência / exit |
|---|---|---|
| M17.1 | Catalog/security/drift audit: 50 E, 50 T, 20 RLS families, errata applied, 0 unapproved table/role/mode/deferred component | `db:check`, migration replay, grants/functions/storage/cache review PASS |
| M17.2 | Full format/lint/typecheck/build/unit/db/RLS/concurrency/52 FG/44 MC/e2e on release candidate SHA | 0 fail/0 skip in mandatory suites; exact counts/results logged |
| M17.3 | Release readiness report with MANUAL_ONLY or PSP_ENABLED, residual non-blockers, rollback/restore evidence and approval boundary | `MVP_RELEASE_READY`; tag/deploy/merge remain separately user-authorized actions |

## 10. Cobertura contratual

### 10.1 E01–E50 e T01–T50

| Milestone | Entidades | Tabelas | Observação |
|---|---|---|---|
| M1 | E01,E02,E43,E49,E50 | T01,T02,T43,T49,T50 | T43 capability column in M5 |
| M2 | E03 | T03 | — |
| M3 | E04–E08 | T04–T08 | conversion columns phased |
| M5 | E09–E12,E36,E37,E48 | T09–T12,T36,T37,T48 | public accept resolved by Errata |
| M6 | E13–E18,E38,E39 | T13–T18,T38,T39 | — |
| M7 | E19–E22,E40,E41 | T19–T22,T40,T41 | — |
| M8 | E23 | T23 | — |
| M9 | E25,E26,E42 | T25,T26,T42 | — |
| M10 | E28,E30,E31 | T28,T30,T31 | E/T28 partial until M11 |
| M11 | E27,E29 + E28 final | T27,T29 + T28 final | — |
| M12 | E24,E32,E33,E44,E46,E47 | T24,T32,T33,T44,T46,T47 | finance external-neutral |
| M13 | E34,E35 | T34,T35 | closes all deferred columns/FKs |

Union = E01–E50 and T01–T50 exactly; no unassigned ID.

### 10.2 RLS families 1–20

| Step | Families |
|---|---|
| M1.1 | ORG, MEM, AUDIT, RECEIPT, RETENTION |
| M2.1 | INV |
| M3.1/M3.2/M5.1/M13.1 | CRM, SALES |
| M5.1–M5.4 | QUOTE, ACCEPT, CAP |
| M6.1 | FIELD, ASSIGN |
| M7.1/M7.2 | TEXTILE, QEVENT |
| M5.2/M6.1/M7.1/M9.1 | OBJECT, LINK |
| M4.1/M12.1 | ASYNC |
| M8.1–M12.1 | FIN |
| M12.1 | INTEGRATION |

Union = 20/20. Auxiliary NOLOGIN policies are not product families.

### 10.3 FG-001–FG-052

| Owner step | Goldens |
|---|---|
| M8.2 | 051 |
| M9.2 | 001–007,030,031,041,042,046,047,050 |
| M10.2 | 023–025,040,043 |
| M10.3 | 026–028,052 |
| M11.2 | 014–019,035,037–039,045 |
| M11.3 | 021,022,036,049 |
| M12.2 | 008–010,020,029,032–034,044,048 |
| M12.3 | 011–013 |
| M12.4 | complete regression 001–052 |

Union direta = 52/52; M12.4 reexecuta todos. `ERRATA-04-001` fixa somente o cross-reference FIN-08→FG-052.

### 10.4 MC-001–MC-044

| Owner step | Contracts |
|---|---|
| M14.1 | 001–008,025–030 |
| M14.2 | 009–024,031–044 |
| M14.3 | transport/DTO/UI/export and complete 001–044 regression |

Union = 44/44; upstream milestones create facts but do not claim metric completion.

### 10.5 Query vocabulary from 02

Cada query abaixo é implementada no milestone que introduz seu último fato necessário. Nomes podem ser funções internas ou read-model entrypoints, mas a semântica e autorização de 02 são preservadas.

| Milestone | Queries atribuídas |
|---|---|
| M1 | `CurrentOrganization`; `MyOrganizations`; `OrganizationSettings`; `MyMemberships`; `AuditByAggregate`; `SecurityAudit`; `LookupCommandResult`; `RetentionByClass`; `PurgeEligibility` |
| M2 | `TeamRoster`; `PendingInvitations`; `InspectInvitationAfterTokenVerification` |
| M3 | `CustomerSearch`; `CustomerHistory`; `AssignedCustomerContext`; `CustomerContacts`; `AssignedOperationalContacts`; `CustomerLocations`; `AssignedLocation`; `OpenIntake`; `RequestConversion`; `ActiveCatalog`; `CatalogTemplate` |
| M4 | `ReadyOutbox`; `OldestReady`; `OutboxFailures` |
| M5 | `QuoteOpportunity`; `QuoteSeriesHistory`; `PresentedQuote`; `EligibleRevision`; `QuotePDF`; `QuoteLines`; `AcceptanceEvidence`; `AcceptedExecution`; `AuthorizedDownload`; `ObjectMetadata`; `OrphanReservations`; `AuthorizedAggregateAttachments`; `ResolvePresentedQuoteCapability` |
| M6 | `AssignedJobs`; `JobDetail`; `OpenJobs`; `JobHistory`; `Calendar`; `AssignedVisits`; `VisitHistory`; `JobTeam`; `MyJobAssignments`; `VisitTeam`; `MyVisitAssignments`; `JobChecklist`; `VisitChecklist`; `JobMaterials`; `AssignedMaterials` |
| M7 | `ProductionBoard`; `AssignedOperations`; `OrderProgress`; `ItemBalances`; `OperationQueue`; `OperationBalance`; `ExternalExecutionFollowup`; `ItemOperationBalances`; `ReadyByItem`; `DeliveryHistory` |
| M8 | `ReceivableBalance`; `CustomerOutstanding`; `OverdueReceivables` |
| M9 | `CanonicalPayments`; `PaymentBalance`; `UnallocatedPayments`; `PaymentAllocations`; `ReceivableAllocations` |
| M10 | `CorrectionHistory`; `CanonicalPaymentResolution`; `CommercialAdjustmentHistory`; `WriteOffBalance`; `AllocationRemainingAmount` |
| M11 | `EffectiveReversals`; `ReversalRestorableBalance`; `ReversalAllocationEffects`; `Restorations`; `ReversalRemainingBalance` |
| M12 | `AttemptHistory`; `PendingAttempts`; `KnownFee`; `SettlementEvidence`; `OpenDisputes`; `PendingReconciliation`; `ReconciliationHistory`; `InboxLag`; `InboxEvidence`; `FailedInbox`; `ResolveCanonicalPayment`; `ResolveExternalEffect`; `ConnectedAccountMetadata`; `ResolveAuthenticatedWebhookAccount` |
| M13 | `RecurrenceRules`; `UpcomingNominalDates`; `DueRecurrences`; `OccurrenceLineage` |

Union = 100/100 unique query names declared by E01–E50. Analytics query contracts are separately enumerated as MC-001–MC-044.

Command ownership = 149/149. `AcceptQuote` é deliberadamente dividido por authority mode entre M5.3 MANUAL e M5.4 PUBLIC_LINK. `ConvertRequest` é dividido por target SERIES/FIELD/TEXTILE em M5.1/M6.2/M7.1, e `ConvertAcceptedQuote` por target FIELD/TEXTILE em M6.2/M7.1. As menções de `AllocatePayment` em M11.3 e `PurgeRawPayload` em M16.2 são reutilização/regressão dos owners M9.2 e M12.2, não uma segunda implementação.

## 11. Gates and safe concurrency

| Gate | Earliest proof | Blocks |
|---|---|---|
| Foundation DB/Auth | M2 | real tenant use |
| Storage/Quote | M5 | public documents/evidence |
| Field | M6 | Field pilot |
| Textile | M7 | Textile pilot |
| Finance | M12.4 | financial completion/PSP adapter |
| Schema 50/50 | M13.3 | final analytics |
| Analytics 44/44 | M14.3 | MVP contract completion |
| PSP Sandbox | M15.3 | PSP_ENABLED only |
| Production Readiness | M16 | First Paying/Release |
| MVP Release | M17 | tag/deploy decision |

Parallel work allowed: read-only reviews; M3/M4 after stable M2 interfaces; M15 spike after M12 while M13/M14 proceed, provided no shared writer. Sequential: migrations→typed schema→commands→UI; RLS helper→policy→tests; L-FIN→writers→goldens; views→queries→dashboard.

## 12. Initial execution ledger

| Step range | Initial status | Reason |
|---|---|---|
| M0.1 | `NOT_STARTED` | next eligible step after explicit user authorization |
| M0.2–M14 | `NOT_STARTED` | prerequisites not yet implemented |
| M15 | `NOT_STARTED` | required only for PSP_ENABLED; may become NOT_APPLICABLE only after MANUAL_ONLY is selected |
| M16–M17 | `NOT_STARTED` | require prior code plus operational evidence |

There is no implementation PASS at baseline. `ERRATA-03-001` removes the planning contradiction but does not prove its SQL implementation.

## 13. Sanity closure

Resolved in this final plan:

- truncated plan: M0–M17 and 54 steps now enumerated;
- human numbering: delegated without UUID/counter prescription;
- public quote acceptance: narrow normative errata, no broad public grant;
- recurrence dependency: canonical `M12→M13→M14`;
- coverage: 50 E, 50 T, 20 RLS, 52 FG, 44 MC assigned;
- finance cross-reference: FIN-08 points to FG-052;
- M12: `attempt_id` nullable/active, not falsely “populated”;
- M14: build candidate, no premature production claim;
- M15/M16: manual-first preserved; real PSP money not required for First Paying;
- retention: typed commands only, no invented generic purge engine;
- exact command vocabulary aligned to 02.

Remaining items are execution evidence or external gates, not planning blockers.

```text
PLAN_STRUCTURE_COMPLETE = YES
CONTRACT_COVERAGE_PLANNED = 50E/50T/20RLS/52FG/44MC
COMMAND_COVERAGE = 149/149
QUERY_COVERAGE = 100/100
KNOWN_CONTRACT_BLOCKERS_AFTER_ERRATA = 0
ERRATA_03_001 = ADOPTED
ERRATA_04_001 = ADOPTED
PLAN_STATUS = READY_FOR_CODEX_EXECUTION
NEXT_ACTION_REQUIRES_EXPLICIT_USER_APPROVAL = YES
```
