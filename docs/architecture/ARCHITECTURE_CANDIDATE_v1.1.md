# ARCHITECTURE CANDIDATE v1.1 — jabotiOS

**Status:** candidata corrigida, pronta para targeted re-review antes do Architecture Freeze  
**Data:** 14 de setembro de 2026  
**Escopo:** SaaS B2B multi-tenant, mobile-first, para field service e execução têxtil simples  
**Próxima decisão:** `Targeted Re-review → Architecture Freeze → Detailed Schema`

## Como ler este documento

As fontes desta revisão foram reconciliadas nesta ordem:

1. `TESE_CONGELADA_FIELD_SERVICE_TEXTIL_OS_APUCARANA.md` — autoridade sobre produto, mercado e escopo;
2. `ARCHITECTURE_CANDIDATE_v1.md` — base estrutural e terminológica preservada;
3. `ARCHITECTURE_CROSS_AUDIT_v1.md` — autoridade exclusiva para o delta `PATCH-001` a `PATCH-009`.

A pesquisa e o pre-sketch permanecem como evidência histórica já incorporada pela v1; esta revisão não os usa para acrescentar decisões. A `v1.1` aplica exclusivamente o Freeze Patch Set, preserva as decisões `ACCEPTED` e não reabre as decisões protegidas pela cross-audit.

As classificações usadas são:

- **FREEZE NOW:** decisão estrutural, de alta confiança, que deve orientar a implementação;
- **RECOMMENDED:** melhor implementação atual, mas substituível sem alterar o modelo de domínio;
- **DEFER:** não decidir ou implementar até existir demanda ou gatilho mensurável;
- **REJECT FOR V1:** custo, escopo ou complexidade sem benefício suficiente para os primeiros clientes.

---

## 1. Executive Summary

A arquitetura candidata é um **monólito modular TypeScript**, entregue como uma aplicação web/PWA, com **PostgreSQL como única fonte de verdade transacional**, storage de objetos privado e integrações atrás de adapters pequenos. O banco usa schema compartilhado, `organization_id` obrigatório, foreign keys compostas tenant-safe, RLS e autorização no backend. A implantação inicial recomendada usa Next.js em Vercel e PostgreSQL/Auth/Storage em Supabase São Paulo; esses providers são substituíveis e permanecem `RECOMMENDED`.

O fluxo comercial compartilhado é:

```text
customer → service_request → quote/revision → accepted work
         → execution → receivable → payment/allocation
         → recurrence → analytics
```

A execução possui dois modelos porque suas invariantes são diferentes:

- **Field Operations:** `job 0 → N visits` durante preparação e `1 → N` quando houver execução por visita; o job representa o compromisso de trabalho e cada visit uma ida/agendamento executável.
- **Textile Execution:** `production_order 1 → N production_operations`; a ordem percorre uma sequência, registra quantidade boa, perda e retrabalho, e termina em entrega.

Isso não cria dois produtos. Ambos compartilham Identity/Tenancy, Organizations/Memberships, CRM, Intake, Service Catalog, Quotes, Finance, Payments, Recurrence, Attachments, Audit, Analytics e Integrations.

O financeiro preserva a distinção entre trabalho, dívida, tentativa de cobrança, dinheiro recebido e alocação. `receivable`, `payment_attempt`, `payment`, `payment_allocation` e `payment_reversal` não são colapsados em `paid=true`. O billing do próprio SaaS é um contexto separado do financeiro operacional das organizações clientes.

WhatsApp e IA ficam fora do core da V1. A fronteira estrutural é `external message → immutable ingestion → structured draft → human approval → domain command`. O modelo nunca escreve silenciosamente nas entidades do domínio.

Esta arquitetura atende os primeiros clientes com dois providers de infraestrutura, sem microservices, Kubernetes, Kafka, Redis, Elasticsearch, GraphQL, warehouse ou app nativo. Ela mantém caminhos claros para worker separado, fila, read replica ou analytics externo somente quando métricas operacionais justificarem.

---

## 2. Architectural Principles

1. **A tese limita a arquitetura.** Nenhuma evidência técnica autoriza transformar a V1 em ERP, PCP, MRP, marketplace ou software enterprise.
2. **PostgreSQL é a fonte de verdade.** Regras financeiras, relações entre tenants e transições críticas usam constraints e transactions; o client não reconstrói a verdade.
3. **Tenant isolation é uma invariant.** Toda entidade tenant-owned carrega `organization_id`; acesso exige membership ativa e role suficiente.
4. **Client é interface; server é autoridade.** Toda mutation de domínio passa por application service e domain command no servidor.
5. **Dinheiro é modelado por fatos.** Recebível, cobrança, recebimento, alocação, estorno, baixa e correção têm significados próprios e auditáveis.
6. **Core tipado, bordas flexíveis.** JSONB serve para payload externo, configuração e campos opcionais; não substitui colunas usadas por regras, filtros, dinheiro ou analytics.
7. **Integrações são at-least-once.** Inbox, outbox, idempotency keys e reconciliação tratam duplicação e falha como comportamento normal.
8. **IA propõe; humano autoriza.** Uma aprovação gera um command normal, sujeito às mesmas regras, autorização e transaction.
9. **Um deploy até prova em contrário.** Módulos são fronteiras no código, não serviços distribuídos.
10. **Escala por gargalo medido.** Primeiro query/index tuning e compute vertical; novos componentes só entram com SLO, volume, custo ou requisito contratual concreto.

### 2.1 Reconciliation of evidence and decisions

#### Domain execution split

**EVIDENCE.** A documentação do Jobber define job como o escopo total e visits como eventos individuais no calendário, permitindo várias visits por job e visits recorrentes. A documentação do Odoo separa manufacturing order, operações sequenciadas e registro de produção. Fontes: [Jobber — Visits](https://help.getjobber.com/en/articles/visits/), [Jobber — Recurring Job](https://help.getjobber.com/en/articles/create-a-recurring-job/), [Odoo — One-step manufacturing](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/manufacturing/basic_setup/one_step_manufacturing.html).

**INFERENCE.** Field service precisa de `job 0:N visits` durante preparação e `1:N` quando a execução ocorre por visita, além de calendário e retorno técnico. Têxtil precisa de sequência, quantidade, perda/retrabalho e entrega. Uma entidade genérica `step/appointment` deixaria muitas combinações inválidas e métricas ambíguas.

**DECISION — FREEZE NOW.** Separar `job + visit` de `production_order + production_operation + production_quantity_event`, mantendo o restante do produto compartilhado.

#### PostgreSQL, RLS and tenancy

**EVIDENCE.** PostgreSQL aplica default-deny quando RLS está habilitada sem policy aplicável; superusers, roles com `BYPASSRLS` e normalmente o owner da tabela contornam RLS. Fonte: [PostgreSQL — Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

**INFERENCE.** RLS reduz a chance de uma query esquecer o tenant, mas não protege se todo o runtime usar uma credencial privilegiada. Foreign keys comuns também não impedem um filho do tenant A de apontar para um pai do tenant B.

**DECISION — FREEZE NOW.** Schema compartilhado + `organization_id` + FK composta tenant-safe + RLS + autorização no application service + testes com pelo menos dois tenants. Runtime comum não usa owner nem `BYPASSRLS`.

#### Supabase

**EVIDENCE.** Supabase fornece PostgreSQL completo, Auth, Storage, região específica São Paulo (`sa-east-1`), backups diários e PITR opcional. Backups de banco não incluem os bytes do Storage. Fontes: [Supabase — Database](https://supabase.com/docs/guides/database/overview), [Available regions](https://supabase.com/docs/guides/platform/regions), [Database backups](https://supabase.com/docs/guides/platform/backups).

**INFERENCE.** A integração reduz DevOps para uma equipe pequena. O lock-in fica administrável se domínio e migrations continuarem PostgreSQL/SQL, e Auth/Storage forem usados atrás de fronteiras próprias.

**DECISION — RECOMMENDED.** Usar Supabase Pro São Paulo para o início, sem elevar Supabase a decisão estrutural.

#### Async reliability

**EVIDENCE.** Vercel Cron não repete uma invocation com falha e pode entregar uma execução mais de uma vez; a própria documentação pede idempotência. Supabase Queues oferece fila durável baseada em PostgreSQL. Fontes: [Vercel — Managing Cron Jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs), [Supabase Queues](https://supabase.com/docs/guides/queues/quickstart).

**INFERENCE.** Para o baixo volume inicial, uma tabela outbox durável já mantém retry, leasing e histórico; outra fila duplicaria estado sem resolver o efeito externo exatamente uma vez. Cron precisa apenas acordar o processor.

**DECISION.** Inbox e transactional outbox são `FREEZE NOW`; Vercel Cron como wake-up é `RECOMMENDED`; Supabase Queues, Trigger.dev/Inngest e worker separado são `DEFER` até backlog ou duração justificar.

#### Payments

**EVIDENCE.** Asaas oferece cobranças por Pix, boleto e cartão, diferencia criação de cobrança de confirmação de pagamento e documenta webhooks at-least-once com persistência antes do HTTP 200. Mercado Pago exige idempotency key para Pix e oferece assinatura de webhook. Fontes: [Asaas — Criar cobrança](https://docs.asaas.com/reference/criar-nova-cobranca), [Asaas — Webhooks](https://docs.asaas.com/docs/webhooks-2), [Mercado Pago — Pix](https://www.mercadopago.com.br/developers/pt/docs/checkout-bricks/payment-brick/payment-submission/pix), [Mercado Pago — Webhooks](https://www.mercadopago.com.br/developers/pt/docs/wix/additional-content/your-integrations/notifications/webhooks).

**INFERENCE.** Provider status não pode ser o modelo financeiro interno, e um webhook isolado não basta para conciliação. Um PSP substituível é suficiente; split, subcontas e custódia aproximariam o produto de fintech/marketplace.

**DECISION.** `PaymentProvider` e o modelo financeiro são `FREEZE NOW`; Asaas é o primeiro candidato `RECOMMENDED`, condicionado a validação comercial e operacional; integração automática pode entrar depois do registro manual de recebimentos. Split e custódia são `REJECT FOR V1`.

#### AI structured extraction

**EVIDENCE.** APIs atuais suportam saída validada contra JSON Schema; Structured Outputs é uma opção concreta, não garantia de correção factual. Fonte: [OpenAI API — Structured Outputs](https://platform.openai.com/docs/api-reference/chat).

**INFERENCE.** Schema reduz erro de formato, mas não autoriza o modelo a criar fatos financeiros, alterar clientes ou concluir trabalho.

**DECISION — FREEZE NOW.** Structured draft versionado, provenance, revisão humana, optimistic concurrency e command normal. Provider/model são `RECOMMENDED` somente após benchmark.

#### LGPD and data location

**EVIDENCE.** A Resolução CD/ANPD nº 19/2024 disciplina transferência internacional; a Resolução nº 15/2024 exige comunicação de incidente com risco ou dano relevante em até três dias úteis e registro do incidente por pelo menos cinco anos. Fontes: [ANPD — Transferência internacional](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024), [ANPD — Comunicação de incidente](https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis).

**INFERENCE.** Hospedar dados primários em São Paulo reduz latência e parte da exposição internacional, mas Vercel, email, observability, Meta e IA ainda exigem inventário de subprocessadores e base/mecanismo de transferência quando aplicável.

**DECISION.** Data minimization, retenção documentada, resposta a titulares, subprocessors, incident runbook e restore testado entram nos gates de produção; certificações enterprise ficam fora da V1.

### 2.2 Resultado da reconciliação documental

| Tema herdado | Tratamento nesta candidata | Resultado |
|---|---|---|
| Modular monolith | Mantido, mas boundary de domínio não implica package, schema ou deploy próprio | **FREEZE NOW**, com poucas áreas físicas iniciais |
| Modelo genérico de execução do pre-sketch | Substituído por Field `job/visit` e Textile `production_order/operation/quantity_event`, devido a cardinalidades, estados, quantidades e métricas diferentes | **FREEZE NOW** |
| CRM, comercial, financeiro e plataforma compartilhados | Mantidos para evitar dois produtos e duplicação de regras | **FREEZE NOW** |
| PostgreSQL, `organization_id` e RLS | Mantidos e reforçados com FK composta tenant-safe, runtime sem bypass e autorização no backend | **FREEZE NOW** |
| Supabase como plataforma | Aceito como implementação de baixo DevOps; retirado do nível estrutural | **RECOMMENDED** |
| Next.js, TypeScript e Drizzle | Aceitos como escolhas produtivas para equipe pequena; continuam substituíveis | **RECOMMENDED** |
| Muitos papéis e módulos autônomos | Reduzidos a três roles congeladas para o primeiro corte e poucas áreas físicas; capabilities menores ficam junto do fluxo que servem | **FREEZE NOW** para o corte de roles |
| Intake e revisão de orçamento | Preservados em forma mínima porque protegem demanda pré-venda e histórico do valor enviado/aceito | **FREEZE NOW** |
| Financeiro simplificado por status | Corrigido para receivable, attempt, payment, allocation e reversal, com transactions e audit | **FREEZE NOW** |
| Jobs externos desde o início | Simplificados para outbox PostgreSQL acordada por cron; fila e worker dedicado aguardam métrica | **RECOMMENDED / DEFER** |
| Domain events/event store | Removidos como mecanismo próprio; audit e outbox cobrem os requisitos atuais | **REJECT FOR V1** |
| Notifications como módulo independente | Absorvidas inicialmente por Integrations & Async; o canal/provider entra somente quando usado | **DEFER** como boundary físico |
| Analytics dedicado | Mantido no PostgreSQL por queries/views e cache incremental; warehouse aguarda conflito mensurável com OLTP | **FREEZE NOW / DEFER** |
| WhatsApp e IA | Recolocados como camada futura de ingestion, draft, aprovação e command; não expandem o core da V1 | **DEFER**, boundary **FREEZE NOW** |
| Estimativas e stack ampliada da pesquisa | Tratadas como cenário possível, não como requisito mínimo; a topologia inicial exige apenas app, banco/auth/storage e serviços ativados pelo produto | **SIMPLIFIED** |

Assim, a pesquisa foi usada para testar viabilidade técnica e riscos atuais; não foi usada para ampliar o produto. O pre-sketch forneceu linguagem e hipóteses úteis, mas não recebeu presunção de validade.

---

## 3. Final Recommended Stack

### 3.1 Structural architecture

| Elemento | Decisão | Classe |
|---|---|---|
| Estilo | Monólito modular, um repositório e um deploy de aplicação | **FREEZE NOW** |
| Source of truth | PostgreSQL relacional e transacional | **FREEZE NOW** |
| Tenancy | Shared DB/shared schema, `organization_id`, FK tenant-safe, RLS e backend authorization | **FREEZE NOW** |
| Execução | Field `job→visits`; Textile `production_order→operations→quantity_events` | **FREEZE NOW** |
| Financeiro | `receivable→payment/allocation`, com attempts e reversals separados | **FREEZE NOW** |
| Async | Durable inbox/outbox; processamento idempotente at-least-once | **FREEZE NOW** |
| Analytics | Derivado do PostgreSQL operacional | **FREEZE NOW** |
| IA | Draft + provenance + human approval + domain command | **FREEZE NOW** |

### 3.2 Recommended implementation for the first release

| Camada | Escolha atual | Classe e motivo |
|---|---|---|
| Linguagem | TypeScript | **RECOMMENDED** — uma linguagem no client/server e boa assistência por Codex |
| Web/BFF | Next.js App Router, versão estável suportada | **RECOMMENDED** — UI, Server Components, Server Actions e Route Handlers no mesmo deploy |
| Mobile | PWA responsiva | **FREEZE NOW** — parte da tese; sem sincronização offline completa |
| Data access | Drizzle como query builder + SQL explícito | **RECOMMENDED** — tipagem sem esconder transactions, RLS, views e constraints |
| Migrations | SQL versionado no repositório, aplicado por pipeline | **FREEZE NOW** — portabilidade e auditabilidade |
| Managed backend | Supabase Pro, São Paulo | **RECOMMENDED** — menor DevOps; PostgreSQL continua portável |
| Auth | Supabase Auth | **RECOMMENDED** — sessão/JWT gerenciado; membership permanece no domínio |
| Object storage | Supabase Storage, buckets privados | **RECOMMENDED** — integrado a Auth/RLS; acesso por adapter |
| App hosting | Vercel Pro | **RECOMMENDED** — deploy simples de Next.js e cron leve |
| Async runner | Route protegida acordada por Vercel Cron, processando outbox em lotes | **RECOMMENDED** para baixo volume |
| PSP operacional | Manual primeiro; Asaas como primeiro adapter candidato | **RECOMMENDED**, após validar conta por tenant, taxas, KYC, suporte e sandbox |
| Observability | Logs estruturados + error monitoring; OpenTelemetry progressivo | **RECOMMENDED**; backend específico substituível |

Next.js documenta Route Handlers para endpoints HTTP e Server Actions para mutations; ambos devem autenticar e autorizar cada chamada. Fontes: [Next.js — Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers), [Next.js — Mutating Data](https://nextjs.org/docs/app/getting-started/mutating-data).

### 3.3 Supabase component decision

| Componente | Resultado | Uso permitido |
|---|---|---|
| PostgreSQL | **USE** | Banco transacional principal |
| Auth | **USE** | Identidade e sessão; autorização de negócio continua no domínio |
| Storage | **USE** | Objetos privados, metadata no banco e URLs curtas/autorizadas |
| RLS | **USE** | Defesa obrigatória em toda tabela tenant-owned e em Storage |
| Realtime | **DEFER** | Revalidação/polling atende a V1; só adicionar para necessidade de colaboração ao vivo |
| Edge Functions | **AVOID** na V1 | Evitar segundo runtime/backend; reconsiderar somente para um endpoint isolado com vantagem medida |
| Queues | **DEFER** | Outbox é suficiente; reconsiderar quando houver worker dedicado ou backlog relevante |

O domínio não depende de PostgREST, Realtime, Edge Functions ou APIs proprietárias para mutations. A aplicação pode migrar de provider preservando SQL, módulos, commands e modelos; Auth e objetos exigirão migração operacional, não reescrita do domínio.

---

## 4. High-Level Architecture

```text
┌─────────────────────────────────────────────────────────────┐
│ Browser / installed PWA                                    │
│ owner & manager desktop/mobile │ worker mobile/camera      │
└───────────────┬───────────────────────────┬─────────────────┘
                │ HTTPS + Auth session      │ authorized upload
                ▼                           ▼
┌───────────────────────────────────┐   ┌─────────────────────┐
│ Next.js web + BFF                 │   │ Private Object      │
│ Server Components / Actions       │   │ Storage             │
│ Route Handlers / public links     │   │ RLS + short URLs    │
└────────────────┬──────────────────┘   └──────────┬──────────┘
                 ▼                                 │ metadata
┌─────────────────────────────────────────────────┴───────────┐
│ Application services and domain commands                    │
│ Tenancy │ CRM/Intake │ Quotes │ Field │ Textile │ Finance  │
│ Recurrence │ Files │ Integrations/Async │ Audit/Reporting   │
└──────────────────────────┬──────────────────────────────────┘
                           │ Drizzle + explicit SQL
                           │ tenant transaction context
                           ▼
┌─────────────────────────────────────────────────────────────┐
│ Supabase PostgreSQL — São Paulo                             │
│ constraints + RLS + transactions + views                   │
│ business tables │ webhook_inbox │ outbox_messages │ audit  │
└──────────────────────────┬──────────────────────────────────┘
                           │ cron wake-up / later worker
                           ▼
┌─────────────────────────────────────────────────────────────┐
│ Replaceable adapters                                       │
│ PSP │ email │ PDF renderer │ future WhatsApp │ future AI   │
└─────────────────────────────────────────────────────────────┘
```

### Client/server boundaries

**Client:** renderização, formulários, câmera, compressão local segura, cache transitório de UI, fila visível de uploads e reenvio do mesmo command com `client_operation_id`. Nenhuma regra financeira, role ou tenant filter depende do client.

**Next.js/BFF:** termina a sessão, resolve organization ativa, valida input, autoriza command/query, chama application service e emite respostas. Server Actions são apenas transports; Route Handlers recebem webhooks, links públicos e integrações.

**Application/domain:** contém state machines, invariants, cálculo financeiro, transações e ports de provider. Não importa React, Next.js, Supabase SDK ou um PSP específico.

**Database:** garante relações tenant-safe, unicidade, tipos, checks simples e atomicidade. Invariants que dependem de somas ou concorrência usam transaction e lock, além de testes.

O browser não acessa tabelas do domínio diretamente. Pode usar Supabase Auth e uploads/downloads do Storage sob RLS. Isso mantém um único caminho de mutations e simplifica auditoria.

### Deployment topology

- **Um projeto Vercel:** aplicação Next.js, BFF, webhooks e endpoint interno do outbox processor.
- **Um projeto Supabase de produção em São Paulo:** PostgreSQL, Auth e Storage.
- **Ambiente local/CI:** Supabase local ou PostgreSQL efêmero, sem dados de produção.
- **Sem staging permanente no início:** previews usam dados sintéticos; criar staging isolado quando integrações externas ou tamanho da equipe o justificarem.
- **Serviços opcionais:** um email provider e, quando ativado, um PSP. WhatsApp, IA e observability avançado não são pré-requisitos do core.

---

## 5. Domain Boundaries

Os bounded contexts abaixo são primeiro **domain boundaries conceituais**: definem linguagem, ownership de regras e direção de dependências. Eles não obrigam uma pasta, package, schema ou deploy para cada linha. Subcapacidades pequenas não viram módulos autônomos.

Na separação física inicial, basta uma aplicação com poucas áreas coesas, por exemplo `access`, `customers-sales`, `execution`, `finance` e `platform`. Field e Textile podem compartilhar infraestrutura e utilitários, mantendo aggregates/state machines distintos. Files, Recurrence, Integrations, Audit e Reporting podem começar como pastas internas próximas de quem os usa. Extraia package somente quando houver reutilização real, dependência indesejada recorrente, ownership por time ou necessidade de teste/deploy independente. Modularidade serve para proteger invariants; não para reproduzir um organograma inexistente.

| Módulo | Responsabilidade | Entidades/primitivas principais | Corte de V1 |
|---|---|---|---|
| Identity & Tenancy | identidade externa, organizations, memberships, convites, role e tenant ativo | `organization`, `membership`, `invitation`, settings mínimas | Sim |
| CRM & Intake | cliente, contatos, locais e demanda antes de orçamento/trabalho | `customer`, `contact`, `service_location`, `service_request` | Sim |
| Service Catalog & Quotes | catálogo simples, orçamento, itens, revisão e aceite | `service`, `quote`, `quote_item`, `quote_acceptance` | Sim; sem price book complexo |
| Field Operations | compromisso de campo, visitas, agenda, equipe, checklist, evidência e material usado | `job`, `visit`, job/visit assignments, checklist, material usage | Sim |
| Textile Execution | ordem simples, item/quantidade, sequência de operações, apontamentos e entrega | `production_order`, `production_order_item`, `production_operation`, `production_quantity_event` | Sim; sem PCP/MRP/BOM/WMS |
| Operational Finance | dívida do cliente, tentativa de cobrança, recebimento, alocação, estorno, baixa e correção | `receivable`, `payment_attempt`, `payment`, `payment_allocation`, reversals e fatos de baixa/ajuste | Sim; attempt só quando houver PSP; `expense` completo é **DEFER** |
| Recurrence | próxima manutenção/recompra e ocorrência idempotente | `recurrence_rule`, `recurrence_occurrence` | Sim, regra de intervalo simples |
| Files | metadata, autorização e associação de objetos | `stored_object` + associações explícitas | Sim |
| Integrations & Async | credenciais/referências externas, inbox, outbox, retry e adapters | `webhook_inbox`, `outbox_message`, `external_reference` | Primitivas sim; providers sob demanda |
| Audit & Reporting | trilha crítica, definições de métricas, views e read models | `audit_event`, views/aggregate caches | Sim, pequeno |
| Platform Billing & Access | acesso/plano/limites do jabotiOS separados do financeiro operacional | estado administrativo mínimo e auditado | V1 manual; `saas_subscription` e `saas_billing_event` são **DEFER** até billing automatizado |
| Messaging & AI | ingestão, extração, draft e aprovação | `external_message`, `ingestion_item`, `ai_draft`, `approval` | **DEFER**; boundary congelado |

Decisões de simplificação:

- Scheduling não é módulo independente: `visit` é a unidade da agenda de Field Operations.
- Assignments, Attachments e Materials são capacidades internas dos módulos de execução/Files.
- Notifications não possui tabela ou módulo na V1; alertas da home são queries e mensagens externas saem pelo outbox.
- Analytics não mantém outra fonte de verdade; é uma camada de leitura.
- Não existe event store. Domain events podem existir em memória; somente audit e efeitos externos persistem.

---

## 6. Core Data Model

Este é um modelo lógico; nomes finais, campos completos e DDL pertencem ao Detailed Schema.

### 6.1 Core relationships

```text
AuthUser ──< Membership >── Organization
                                │
                                ├──< Customer ──< Contact
                                │        └──< ServiceLocation
                                │
                                ├──< ServiceRequest ──< QuoteSeries/Revision
                                │                         └──< QuoteItem
                                │
                                ├──< Job ──< Visit ──< VisitAssignment
                                │     ├──< JobAssignment
                                │     ├──< ChecklistItem
                                │     └──< MaterialUsage
                                │
                                ├──< ProductionOrder ──< ProductionItem
                                │          ├──< ProductionOperation
                                │          └──< QuantityEvent
                                │
                                ├──< Receivable >──< PaymentAllocation >── Payment
                                │       └──< PaymentAttempt                  └──< Reversal
                                │
                                ├──< RecurrenceRule ──< Occurrence
                                ├──< StoredObject / explicit attachment links
                                ├──< AuditEvent
                                ├──< WebhookInbox
                                └──< OutboxMessage
```

### 6.2 Primitives deliberately preserved

| Primitive | Minimal representation | Why it remains separate |
|---|---|---|
| Service request/intake | demanda, source, description, customer opcional, state | preserva demanda antes de quote/job e recebe futura ingestão aprovada |
| Quote revision | cada row de `quote` é uma revisão imutável após envio; `series_id`, `revision_no`, `supersedes_id`, elegibilidade e snapshot do apresentado | evita alterar silenciosamente o valor enviado/aceito sem criar um subdomínio editorial |
| Job vs visit | job com 0..N visits | retorno, reagendamento e recorrência não mudam o escopo do job |
| Production order/operation | ordem com 1..N operações lineares | sequência, WIP, quantidades e entrega não cabem em visit |
| Receivable | obrigação de pagar | existe antes e independentemente do recebimento |
| Payment attempt | solicitação/cobrança no PSP | pode falhar, expirar ou ser substituída sem criar dinheiro recebido |
| Payment | fato de recebimento confirmado/manual | uma transação pode pagar vários recebíveis |
| Allocation | relação com valor entre payment e receivable | suporta parcialidade e muitos-para-muitos |
| Webhook inbox | evento externo durável e deduplicado | permite responder rápido, repetir e auditar |
| Transactional outbox | efeito externo gravado na mesma transaction do fato | impede perder side effect entre commit e chamada externa |
| Audit/provenance | evento de auditoria + actor/source/correlation nos commands | responsabilização sem event sourcing |

### 6.3 Data conventions and constraints

- Chaves internas opacas, preferencialmente UUID ordenável; números humanos (`OS-2026-0042`) são únicos por organization e não são primary keys.
- `organization_id NOT NULL` em toda entidade tenant-owned.
- Pai expõe `UNIQUE (organization_id, id)`; filho referencia `(organization_id, parent_id)` para impedir relação cross-tenant.
- `membership` possui `UNIQUE (organization_id, user_id)` e status explícito.
- Timestamps usam `timestamptz` em UTC; a organization armazena timezone IANA para apresentação e regras de agenda.
- Dinheiro usa `BIGINT` em minor units + `currency CHAR(3)`; nunca `float`. O Detailed Schema fixa arredondamento, limites e serialização exata em TypeScript; conversão para `number` só ocorre sob limite seguro. Quantidades usam integer ou `NUMERIC` com escala definida por unidade.
- Valores aceitos, PDFs emitidos e fatos financeiros guardam snapshots dos campos relevantes; alteração posterior do cadastro não reescreve história. O snapshot de quote inclui termos, identidade relevante, itens, totais, referências e versão de template efetivamente apresentados.
- `quote` enviado é imutável quanto ao conteúdo apresentado. Alteração cria revisão na mesma série; enviar uma revisão nova torna as anteriores inelegíveis para novo aceite, salvo política comercial explícita.
- Public identifiers têm unique tenant-scoped. Idempotency keys e external references têm unique no escopo do provider/account.
- JSONB fica restrito a payload bruto de provider, metadata não crítica, configuração versionada e custom fields sem efeito em invariants ou métricas centrais.
- Índices começam pelo tenant nas consultas operacionais: `(organization_id, status)`, `(organization_id, customer_id)`, `(organization_id, due_at)`, `(organization_id, scheduled_start)`; índices adicionais dependem de queries medidas.
- Views tenant-facing usam `security_invoker` e permanecem sob RLS. Materialized views nunca são expostas diretamente a usuários.
- Migrations SQL são forward-only, revisadas e versionadas. Mudanças manuais no dashboard de produção não são source of truth.

Invariants agregadas, como limites de allocation, usam transaction, lock das linhas envolvidas e revalidação no commit. `CHECK` isolado não consegue garantir somas entre várias linhas.

---

## 7. State Machines

Transições críticas ocorrem por commands nomeados, não por `PATCH status` genérico.

### Service request

```text
OPEN → QUALIFIED → CONVERTED
  └──────────────→ CLOSED
```

`CONVERTED` referencia quote, job ou production order criada. A conversão é idempotente.

### Quote revision

```text
DRAFT → SENT → ACCEPTED
           ├→ REJECTED
           ├→ EXPIRED       (derivado por valid_until, materializado só se necessário)
           ├→ SUPERSEDED    (inelegível após envio de revisão posterior)
           └→ CANCELLED
```

Uma mudança comercial depois de `SENT` cria nova revisão. O envio de uma revisão posterior torna as anteriores inelegíveis para novo aceite por default. O aceite bloqueia/coordena a série e verifica, na mesma transaction, elegibilidade, expiração e ausência de aceite anterior. Registra ator/canal, data, revisão e snapshot exato do que foi apresentado; o PDF emitido é preservado como artefato histórico.

Uma revisão aceita converte uma única vez para **um** destino de execução: Field ou Textile. Retries retornam o destino existente, mesmo quando usam requests distintos. Mudança comercial posterior ou complemento cria novo compromisso explícito; não altera silenciosamente a revisão aceita.

### Field job and visit

```text
JOB:   DRAFT → READY → IN_PROGRESS → COMPLETED
          └──────────────┬────────→ CANCELLED
                         └→ ON_HOLD → IN_PROGRESS

VISIT: SCHEDULED → IN_PROGRESS → COMPLETED
          ├────────────────────→ CANCELLED
          └────────────────────→ NO_SHOW
```

Uma visit não carrega estado financeiro. Um job pode ter zero visits enquanto está em preparação, mas não é concluído por vacuidade. Iniciar a primeira visit pode iniciar o job; completar uma visit não completa automaticamente o job quando existem retornos ou trabalho pendente.

O job só conclui por command explícito quando houve entrega operacional reconhecida, todas as visits relevantes estão encerradas e checklist/evidências obrigatórias foram satisfeitos. `NO_SHOW` encerra a visita, mas não conta como serviço realizado. Se existir trabalho sem visita física, sua conclusão exige exceção de domínio explícita e auditada.

Default pós-conclusão: retorno técnico ou garantia cria novo job vinculado ao anterior, sem recebível automático. Uma futura reabertura só pode ser adicionada com semântica histórica e métrica explícitas; não é baseline V1. Mudança de template não altera checklist histórico e material utilizado não movimenta estoque.

### Textile production

```text
ORDER: DRAFT → READY → IN_PROGRESS → READY_FOR_DELIVERY → DELIVERED
          └──────────────┬────────────────────────────→ CANCELLED
                         └→ ON_HOLD → IN_PROGRESS

OPERATION: PENDING → IN_PROGRESS → COMPLETED
              └────────────────→ SKIPPED (somente com motivo)
```

Operações têm sequência única por production order. A próxima operação não inicia antes da anterior quando o template a marca como obrigatória; `SKIPPED` exige motivo e override autorizado, com efeito explícito sobre o saldo.

Item + unidade formam a unidade mínima de conservação. Eventos referenciam item e operação da mesma order. `good` mede saída boa daquela operação; pronto para entrega deriva da última operação aplicável, líquido de perdas/correções finais e entregas anteriores. Não se somam quantidades boas de etapas diferentes como peças distintas. Retrabalho pendente e passagens de retrabalho não criam novas unidades.

Correção compensatória referencia o evento original e não excede seu saldo corrigível. Entrega parcial registra quantidade por item e mantém a order aberta. `DELIVERED` exige que a quantidade acordada esteja entregue, ou que exista redução explícita e auditada do escopo; cancelamento preserva histórico.

### Receivable, payment attempt and payment

```text
RECEIVABLE: OPEN → PARTIALLY_PAID → PAID
                └───────────────→ WRITTEN_OFF / CANCELLED

ATTEMPT: CREATED → PENDING → SUCCEEDED
                    ├──────→ FAILED
                    ├──────→ EXPIRED
                    └──────→ CANCELLED

PAYMENT: CONFIRMED → PARTIALLY_REVERSED → REVERSED
```

`OPEN`, `PARTIALLY_PAID`, `PAID` e saldo são projeções derivadas e podem voltar de `PAID` para parcial/aberto após reversal. `WRITTEN_OFF` e `CANCELLED` representam redução da obrigação por commands próprios, nunca dinheiro recebido. `OVERDUE` deriva de vencimento + saldo; não é estado manual.

Payment confirmado não é apagado nem editado para simular estorno. Reversals e restaurações são fatos compensatórios; por isso, a projeção `PARTIALLY_REVERSED/REVERSED` pode retornar a uma condição confirmada quando uma disputa é revertida, sem criar um segundo payment.

### Recurrence occurrence

```text
DUE → CONVERTED
 ├──→ SNOOZED → DUE
 └──→ DISMISSED
```

A identidade é única por `(recurrence_rule_id, nominal_due_date)`. `nominal_due_date` é imutável; snooze usa `snoozed_until` separado, impedindo o cron de recriar a data original. Conversão é atômica e exclusiva para um destino, e retry retorna o destino existente.

Alteração da regra vale somente para ocorrências futuras por default; desativação interrompe novas gerações e preserva as pendentes, que podem ser convertidas ou dispensadas individualmente. Intervalos são ancorados em dia civil no timezone da organization. A occurrence preserva lineage até trabalho e receivable para analytics, sem representar assinatura financeira.

---

## 8. Multi-Tenancy / Auth / RBAC

### Identity and membership

Supabase Auth autentica o usuário. A autorização vem de `membership(user_id, organization_id, role, status)`. Um usuário pode pertencer a várias organizations; por isso, um único tenant permanente no JWT não é fonte de verdade.

A organization ativa aparece explicitamente na URL/contexto da aplicação. Cookie ou preferência pode lembrar a escolha, mas cada request revalida membership ativa. Slug/ID vindo do client identifica o alvo; não concede acesso.

### V1 roles — FREEZE NOW

| Role | Permissões |
|---|---|
| `OWNER` | configuração, members, integrações, financeiro e toda operação; única role que transfere ownership |
| `MANAGER` | CRM, catálogo, quotes, agenda, execução, recorrência e financeiro operacional; sem ownership/provider secrets |
| `WORKER` | agenda/visits/operações atribuídas, contexto mínimo do customer, checklist, notas, materiais e anexos autorizados; sem visão financeira ampla |

`DISPATCHER`, `FINANCE`, `VIEWER`, custom RBAC e enterprise SSO ficam `DEFER`. O primeiro corte aceita explicitamente que `MANAGER` vê financeiro operacional. Se pilotos demonstrarem segregação real, a role adicional é decidida por commands e campos necessários, sem permission matrix genérica.

Convites são de uso único, vinculados à identidade destinatária, expiram e não permitem ao convidado elevar o próprio papel. Transferir/remover `OWNER` não pode deixar a organization sem owner ativo, salvo encerramento administrativo explícito.

### Three authority modes

Toda operação protegida pertence a exatamente um modo:

1. **User:** o BFF valida sessão, membership ativa, role e ownership/assignment do aggregate. Só depois define contexto local confiável e executa o command/query.
2. **Public capability:** token de alta entropia, armazenado de forma não reutilizável, liga uma ação estreita a organization, aggregate/revisão, expiração e revogação. O token nunca aceita `organization_id` arbitrário como autoridade.
3. **System:** worker/cron/webhook executa apenas commands permitidos. O tenant deriva da row durável já persistida ou da conta de integração autenticada; payload externo não escolhe o tenant.

O outbox exige `organization_id` em toda mensagem tenant-owned. Tarefas internas da plataforma usam escopo/tipo discriminado e produtor controlado, não `organization_id` ausente com acesso global implícito. Audit registra principal `USER`, `PUBLIC_CAPABILITY` ou `SYSTEM`, sem inventar usuário humano.

### RLS and connection contract

1. O browser não acessa tabelas de domínio; BFF é autoridade para mutations e queries de negócio.
2. SQL direto via Drizzle não recebe automaticamente os claims do JWT do browser. O BFF valida o token e injeta identidade/organization em contexto local próprio somente após autorização.
3. Toda query tenant-owned roda no mesmo handle de transaction que definiu `SET LOCAL`/`set_config(..., true)`. Contexto ausente ou vazio nega acesso; não existe fallback para “todos os tenants”.
4. Em transaction pooling, nenhum estado de sessão é reutilizado. Cada transaction define novamente o contexto. O driver desabilita prepared statements persistentes incompatíveis com o modo do pooler, preservando parâmetros/bind values.
5. A role comum de runtime tem grants mínimos, não é owner, superuser, membro da role de migration nem possui `BYPASSRLS`. Migration e operações administrativas usam credenciais separadas e nunca atendem requests comuns.
6. Helpers privilegiados, se indispensáveis, possuem finalidade estreita, nomes qualificados, `search_path` seguro, `EXECUTE` removido de `PUBLIC` e grants explícitos. Não existe função genérica de impersonação/SQL.
7. Policies distinguem `USING` e `WITH CHECK`; views tenant-facing usam `security_invoker`. Migrations revisam grants/default privileges de toda nova tabela, view e function.
8. Secret/service role do Supabase fica no servidor e só serve a operações administrativas delimitadas. Não é data layer comum do domínio nem atalho para Storage.

RLS protege contra filtros esquecidos e, com FKs compostas, contra relações cross-tenant. Ela não protege contra comprometimento total do BFF capaz de executar SQL arbitrário; esse limite é aceito e tratado por least privilege, secrets, audit e revisão.

### Storage and cache authorization boundary

Storage usa JWT/policies próprias; não depende do `SET LOCAL` de outra conexão. Cada operação `INSERT/SELECT/UPDATE/DELETE` aplica role, assignment, visibilidade do documento, organization e estado do objeto. Prefixo de path e membership sozinhos não autorizam. Objetos `READY`/selados não aceitam overwrite comum; correção gera objeto novo.

Páginas e respostas privadas não entram em cache público/CDN. Cache servidor autentica antes do lookup e inclui organization + escopo de role/assignment na chave. A PWA mantém app shell sem dados pessoais por default; qualquer dado/draft local é namespaced por user + organization e limpo no logout/troca conforme policy. Revogação remota não promete apagar bytes já baixados offline.

### Mandatory isolation tests

- user A não lê, lista, conta, busca, exporta, altera ou apaga row da organization B;
- contexto A/B alternado na mesma pool connection, rollback, savepoint, ausência/vazio de contexto e membership suspensa falham fechados;
- tentativa de FK cross-tenant falha no banco;
- troca de `organization_id`, ID direto e slug adulterado falham;
- worker vê somente assignments e anexos permitidos e não recebe campos financeiros;
- attachment, signed URL, quote público, cache e analytics não vazam tenant/role;
- token público de A com IDs de B falha;
- background processor deriva organization da row/conta confiável e não do payload;
- views/functions futuras respeitam a mesma fronteira;
- testes rodam com driver, pooler e role de runtime reais para detectar bypass acidental.

Esta prova é gate de Foundation antes de dados reais; o DDL final pertence ao Detailed Schema.

---

## 9. Financial Architecture

### 9.1 Two financial contexts

**Operational Finance** registra obrigações e recebimentos entre cada organization cliente do jabotiOS e os clientes dela. É tenant-owned e alimenta seus dashboards.

**Platform Billing & Access** permanece um contexto separado entre jabotiOS e a organization. Na V1, contém apenas estado administrativo mínimo e auditado de acesso/plano/limites. `saas_subscription`, `saas_billing_event`, checkout, trial automático, grace period e cobrança automatizada são `DEFER` até essa automação ser priorizada. Nenhum valor da plataforma aparece no financeiro operacional do tenant.

`expense` completo e `net cash` são `DEFER` na baseline V1. `material_usage` pode guardar custo opcional como dado operacional, sem prometer estoque, contas a pagar, lucro ou DRE.

### 9.2 Operational financial flow

```text
Quote / Job / Production Order / Manual entry
                       │ explicit command + unique business origin
                       ▼
                  Receivable
             (obrigação e vencimento)
                       │ 0..N
                       ▼
                Payment Attempt
        (instrumento no PSP, somente quando integrado)
                       │ provider evidence / reconciliation
                       ▼
                    Payment
         (um recebimento econômico canônico)
                       │ N..N
                       ▼
             Payment Allocation(s)
                       │
                       ▼
       derived balance / partial / paid / overdue

Payment ──< Payment Reversal ──< Allocation Reversal
       └──< Restoration/Correction facts
Receivable ──< Write-off / Commercial Adjustment facts
```

### 9.3 Entity semantics

| Entidade/fato | Significado | Regras centrais |
|---|---|---|
| `receivable` | obrigação de um customer pagar principal/vencimento determinados | nasce uma vez por origem comercial/parcelamento explícito; independe de PSP |
| `payment_attempt` | tentativa/instrumento de cobrança externo | falha/expiração não cria dinheiro; pagamento tardio confirmado continua sendo conciliado |
| `payment` | recebimento econômico confirmado pelo PSP ou registrado manualmente | preserva origem, pagador, método, bruto, fee opcional, disponibilidade quando conhecida e timestamps |
| `payment_allocation` | parcela de um payment que liquida um receivable | positiva; mesma organization/currency; pode ser N:N |
| `payment_reversal` | refund, chargeback efetivo ou reversão de principal | append-only; nunca apaga o payment original; intenção/pendência não é reversal efetivo |
| `allocation_reversal` | retira valor de uma allocation em consequência de reversal | liga-se ao mesmo payment/tenant/currency e não excede allocation/reversal relacionados |
| restoration/correction | restaura principal revertido ou corrige registro sem fingir novo dinheiro/refund | sempre referencia o fato corrigido e preserva trilha |
| write-off/commercial adjustment | reduz/ajusta a obrigação sem registrar recebimento | não conta como `received`; cancelamento da obrigação não chama PSP automaticamente |

### 9.4 Conservation invariants — resolved contract

Para um payment:

- `G ≥ 0`: principal bruto confirmado do recebimento;
- `0 ≤ R ≤ G`: reversals **efetivos** acumulados, líquidos de restaurações válidas; cada restauração referencia reversal anterior e não excede seu saldo ainda revertido;
- cada allocation original é positiva;
- reversals acumulados de uma allocation ficam entre zero e seu valor original;
- `A = Σ(allocation − allocation_reversal)`;
- `U = G − R − A ≥ 0` é saldo não alocado do recebimento, não carteira/custódia.

Para um novo reversal efetivo de valor `r`, considerando o saldo não alocado `U` e allocations líquidas `A` antes da operação, o montante `x` retirado de allocations satisfaz:

```text
max(0, r − U) ≤ x ≤ min(r, A)
```

O command escolhe explicitamente as allocations afetadas. Reversal e allocation reversals correspondentes são atômicos. Um allocation reversal referencia allocation do mesmo payment, tenant e currency que o reversal e não pode somar mais que `r`. Corrigir alocação sem devolver dinheiro é command distinto; não simula refund.

Para um receivable, seja `P` o principal, `D` ajustes de débito, `C` ajustes/cancelamentos de crédito, `W` write-offs líquidos e `Aᵣ` allocations líquidas recebidas. O saldo exigível é:

```text
O = max(0, P + D − C − W − Aᵣ)
```

Nenhum fato individual pode exceder o saldo do fato/origem que corrige. Write-off/cancelamento não é pagamento; refund não perdoa automaticamente a obrigação. Se o acordo comercial também extinguir dívida, um ajuste explícito registra essa decisão separadamente.

Todos os writers de allocation, reversal, restoration, write-off, cancelamento, ajuste e reconciliação bloqueiam payment/receivables afetados em ordem determinística e revalidam no mesmo commit. `CHECK` isolado não garante somas entre rows. Excesso de payment sobre dívida permanece não alocado/pendente; não é truncado nem convertido automaticamente.

### 9.5 Canonical payment identity and provider semantics

Event ID do webhook deduplica entrega, não identifica sozinho o recebimento. Um payment externo é único pela identidade de ambiente + provider + account + recurso/transação do PSP. Eventos sucessivos e reconciliation atualizam a evidência do mesmo payment canônico.

Manual + PSP não são fundidos automaticamente por customer/valor/data. Se o lançamento manual referencia attempt conhecido, a associação é explícita. Se um webhook posterior parece corresponder a payment manual sem identidade comprovada, ele entra em pendência de reconciliação e não duplica `received`. Corrigir duplicidade interna não dispara refund ao PSP nem cria saída de caixa fictícia.

Confirmação de pagamento pelo cliente e disponibilidade/settlement no PSP são fatos distintos. O principal bruto confirmado é alocável à dívida; fee não reabre receivable. Enquanto settlement/fees/saídas não forem observados com cobertura suficiente, a V1 mostra “recebimentos registrados”, não “saldo bancário” ou net cash completo.

Disputa pendente não é refund final. Reversal efetivo reduz o principal disponível; restauração posterior recompõe o mesmo payment por fato referenciado, sem criar um segundo recebimento. Evento fora de ordem nunca regride mecanicamente um estado terminal: o mapper valida recurso autoritativo e aplica fatos idempotentes.

### 9.6 Metric boundaries

- `billed`: obrigações emitidas no período, com ajustes/cancelamentos identificados; não receita fiscal/contábil;
- `received gross`: principal dos payments canônicos pela data definida, sem attempts ou multiplicação por allocations;
- `reversals/refunds`: principal efetivamente revertido pela data do fato; pode tornar fluxo líquido do período negativo;
- `open/outstanding`: saldo exigível em uma data de corte;
- `overdue`: parte do saldo exigível cujo vencimento é anterior ao dia de referência no timezone da organization;
- `write-off`: apresentado separado de `received`;
- `received net of known fees`: somente quando fee e política temporal são conhecidos; desconhecido não equivale a zero comprovado;
- `expense` e `net cash` completo: `DEFER`.

SQL, rounding, chaves e exemplos de fronteira pertencem ao Detailed Schema, sem alterar estas invariants.

---

## 10. Payments

### Initial product behavior

O core deve funcionar com registro manual de Pix, dinheiro, transferência, boleto e cartão. Integração PSP não bloqueia piloto nem validação do workflow. Quando adicionada, a V1 integra **um PSP** e mantém cada organization como recebedora em sua própria conta/arranjo aprovado; jabotiOS não recebe, guarda ou divide recursos em nome dos tenants.

Default conservador: cada organization conecta credenciais próprias ou usa cobrança manual. Criar subcontas automaticamente, split, antecipação, saldo interno ou custódia exige decisão comercial/regulatória posterior e está `REJECT FOR V1`.

### PaymentProvider port

```text
createAttempt(receivable, method, idempotencyKey)
getAttempt(externalReference)
cancelAttempt(externalReference, idempotencyKey)
refundPayment(paymentReference, amount, idempotencyKey)
verifyAndParseWebhook(headers, rawBody)
```

O adapter converte estados externos em fatos internos e preserva external reference e evidência mínima. Payload bruto possui acesso e retenção próprios, com redaction de secrets após verificação quando aplicável. O domínio não contém enums específicos do PSP.

### Webhook processing

```text
HTTPS webhook
→ verify token/signature against exact raw body
→ resolve authenticated provider account → organization
→ persist webhook_inbox with unique provider event key
→ return 2xx after durable persistence
→ async claim with ownership token
→ fetch authoritative provider resource when needed
→ resolve canonical payment identity
→ map facts idempotently without status regression
→ transaction: payment/reversal/restoration + allocation effects + audit + outbox
→ mark inbox processed in the same local commit
```

`organization_id` vindo do payload nunca concede acesso. Event key deduplica entrega; resource/transaction identity deduplica o recebimento. Evento fora de ordem consulta estado/fato autoritativo quando necessário. Pagamento confirmado depois de attempt expirado continua sendo registrado e conciliado.

Reconciliation periódica consulta attempts/payments recentes, incertos e divergentes; webhook não é o único controle. Resultado externo desconhecido não é reenviado às cegas. Alertas cobrem evento inválido, inbox atrasada, status impossível, amount/currency/account divergente, possível duplicidade manual+PSP e falha repetida.

Cartão usa checkout/tokenização hospedada ou SDK do PSP. O jabotiOS não recebe nem armazena PAN/CVV e não constrói vault. Segredos são por ambiente, criptografados/guardados em secret manager e nunca aparecem em logs.

### Provider choice

**Asaas — RECOMMENDED** como primeiro spike por Pix/boleto/cartão, cobrança para PMEs e documentação explícita de webhooks at-least-once. **Mercado Pago — RECOMMENDED alternative** por maturidade de Pix/idempotência/assinatura. A escolha só ocorre depois de validar no sandbox e comercialmente:

- onboarding/KYC e suporte para o tipo de conta de cada tenant;
- custo real de Pix, boleto, cartão, refund e antecipação;
- idempotência de cada endpoint usado;
- assinatura/token, retries, consulta e reconciliação;
- modelo de credenciais e revogação;
- exportação de dados e encerramento da integração;
- compatibilidade com hosted payment page, evitando escopo PCI.

Provider específico permanece substituível; o schema financeiro e o webhook inbox são estáveis.

---

## 11. Storage

### Data model and authorization

- Buckets tenant-facing são privados. Mesmo logos ficam privados por default; publicação usa cópia/URL deliberadamente pública quando necessária.
- O banco guarda `stored_object`: organization, provider key, MIME declarado/detectado, tamanho, checksum, status (`PENDING/READY/REJECTED/DELETED`), uploader e timestamps.
- Associações com quote, job, visit, production order e production operation usam relações explícitas; evitar `entity_type + entity_id` sem FK para objetos de negócio.
- Object key inclui organization e UUID para organização operacional, mas path sozinho não autoriza.
- Cada upload começa por reserva server-side de key, tenant, uploader, limite e uso permitido. Finalização revalida tamanho, tipo, checksum, quota e associação antes de marcar `READY`.
- `SELECT`, `INSERT`, `UPDATE` e `DELETE` possuem policies próprias. Downloads exigem `READY` e a mesma permissão de role/assignment/visibilidade do aggregate/documento.
- Objetos `READY` associados a snapshot/evidência não aceitam overwrite/upsert ordinário. Correção cria objeto novo e vínculo auditado; purge passa pelo command de retenção.
- Downloads usam sessão autorizada ou signed URL curta emitida depois de autorização. Signed URL já emitida é capacidade temporária e não promete revogação instantânea; TTL é compatível com o uso. Links públicos de quote vinculam ação, revisão e expiração, sem tornar o bucket público.

### Upload controls

Defaults iniciais, revisáveis após o piloto:

| Tipo | Limite inicial | Tratamento |
|---|---:|---|
| imagem | 12 MB de entrada | validar magic bytes/MIME, dimensões/pixels e budget de decode; remover metadata desnecessária; normalizar para até 2.048 px |
| PDF | 15 MB | validar tipo/estrutura e servir sem preview ativo na origem do app; sanitizar apenas se houver mecanismo verificável |
| demais documentos | lista permitida, até 10 MB | negar formatos não previstos; ampliar somente com caso real |
| por job/order | 50 objetos | quota reservada atomicamente e reconciliada no finalize/cleanup; limite adicional por organization/plano |

MIME, extensão e assinatura reduzem erros, mas não provam conteúdo inofensivo. Processamento limita tempo, memória, concorrência e recursos descompactados. Anexos externos permanecem não confiáveis e são entregues como attachment com headers seguros. PDF gerado internamente usa template/recursos controlados e não busca URL arbitrária do tenant.

Fotos before/after, referências têxteis e assinatura simples preservam timestamp, uploader e checksum. Se um cliente exigir original com EXIF por valor probatório, isso vira policy explícita; o default minimiza localização.

Processamento assíncrono pode gerar thumbnail/versão otimizada. Falha não apaga o original recebido; objeto permanece `PENDING` ou `REJECTED`, sem exposição. Antivírus externo continua `DEFER` enquanto tipos e superfícies permanecerem restritos; torna-se obrigatório antes de arquivos de escritório/ZIP ou uploads públicos amplos. O produto não afirma que validação de MIME substitui scanner/sanitização.

### Retention and raw provider payloads

Política de retenção diferencia arquivos operacionais, PDFs emitidos, objetos temporários, conta encerrada, logs, inbox/outbox, exports e backups. Prazo/base legal são validados antes do uso comercial; a arquitetura não inventa retenção universal.

Fatos financeiros canônicos, audit e identidade mínima de dedupe permanecem preservados. Payload bruto de provider tem acesso restrito, redaction de secrets e prazo próprio; seu purge não apaga event key nem evidência mínima de processamento. Restore reaplica a política de exclusão quando aplicável.

Exclusão de customer não remove automaticamente documento financeiro/histórico que deva ser preservado. O produto suporta exportação, anonimização quando aplicável e purge auditável após o prazo. Uploads órfãos `PENDING` expiram por housekeeping idempotente.

### Backup and recovery contract

Backup do PostgreSQL não inclui bytes do Storage. Antes do primeiro pagante existe processo **contínuo** com:

- catálogo de dados/objetos críticos cobertos;
- frequência, responsável e alerta de falha compatíveis com o RPO publicado;
- manifest recuperável de key/checksum/metadata e retenção de bytes alinhada aos pontos de DB;
- restore conjunto DB↔objetos que valida amostras e referências;
- recuperação de custom roles, secrets e configuração fora do dump;
- integração externa suspensa após restore até reconciliar effects executados depois do ponto recuperado.

Processo manual frequente é aceitável no baixo volume se cumprir e demonstrar o RPO. Segundo storage/automação entra quando volume, risco ou custo operacional justificar. A escolha do mecanismo final pertence ao runbook/gate, sem alterar o adapter de Storage.

---

## 12. Async Jobs / Events / Webhooks

### Minimal reliable design

Não há broker na V1. `outbox_messages` é uma fila transacional pequena com identidade, organization/scope, type, payload/version, idempotency key, status, disponibilidade, attempts, claim token/generation, lease, erro, created/completed timestamps.

Mensagem tenant-owned exige `organization_id`; tarefa de plataforma usa scope/tipo distinto e produtor controlado. O command grava mudança de negócio + outbox na mesma transaction.

### Claim and execution protocol

1. Processor faz claim em transaction curta com `FOR UPDATE SKIP LOCKED`, gera token/generation e lease.
2. Chamada externa/processamento ocorre fora da transaction longa, com timeout e budget de lote menores que a duração da função.
3. Resultado é persistido em nova transaction somente se token/generation ainda pertence ao worker. Worker antigo não sobrescreve novo claim.
4. Lease pode ser renovada de forma limitada; após crash/timeout, expira e permite retomada.
5. Toda retry reutiliza a idempotency key original persistida.
6. Resultado externo desconhecido vira reconciliação/pendência antes de novo efeito financeiro, sobretudo quando a janela de idempotência do provider é incerta/expirada.
7. Falhas são classificadas. Transitórias usam backoff/jitter e limite; permanentes/schema inválido vão a estado terminal na própria tabela, com alerta e replay auditado mantendo a identidade original.
8. Cleanup preserva identidade/dedupe pelo período necessário a retry/replay. Poison message não bloqueia tarefas independentes.

Cada handler é idempotente e verifica estado/fato autoritativo. Não há ordem global entre email, thumbnail e finance; dependência usa versão/estado do aggregate ou vínculo explícito. Lotes limitados impedem um tenant/tipo de monopolizar a fila; fairness entra quando métricas mostrarem necessidade.

`webhook_inbox` guarda provider/account, external event key, tipo, headers mínimos, payload sob política de retenção, received/processed timestamps, attempts/error, claim e correlation ID. Unique deduplica entrega dentro do provider/account. Aplicação do fato + marca processed ocorre no mesmo commit local; se o handler retomar, identidade canônica impede repetição.

### Initial executor

Vercel Cron chama route interna protegida a cada minuto no plano Pro. Endpoint valida segredo explicitamente, não usa redirect/cache e apenas acorda/busca trabalho durável. Como Cron pode falhar, perder tick, sobrepor ou duplicar invocation, a próxima busca todas as pendências vencidas; monitor acompanha ausência e oldest-ready.

O endpoint aguarda o lote dentro do budget e não usa promise solta como durabilidade. Tamanho do lote, max attempts, timeouts e lease final são parâmetros do Detailed Schema/operational config medidos no runtime.

Casos atendidos:

- PDF de quote/OS/recibo a partir de snapshot/template versionado;
- email transacional e lembrete;
- recurrence occurrences;
- processamento/retry de webhook de pagamento;
- reconciliação PSP;
- thumbnail/compressão server-side quando necessária;
- refresh de aggregate cache;
- futura extração por IA e mensagens.

Efeitos externos são at-least-once. Exactly-once entre redes não é prometido. Email pode duplicar numa janela residual; refund/cobrança incertos exigem reconciliação conservadora.

### What is intentionally absent

- sem tabela geral `domain_events`;
- sem Redis para lock/queue;
- sem DLQ externa: falha terminal e replay vivem na mesma tabela;
- sem Supabase Queues, Trigger.dev/Inngest ou worker separado enquanto backlog/duração não justificarem;
- sem transaction aberta durante PSP, PDF, email ou processamento de arquivo.

Gatilhos permanecem: oldest-ready acima de 5 minutos por 30 minutos, função próxima do timeout, mais de 1% de falhas definitivas em tarefas críticas, concorrência/fairness por tipo ou backlog crescente. Esses gatilhos mudam o runner, não o modelo de outbox/inbox.

---

## 13. Analytics

Analytics usa as definições de domínio e nunca grava uma segunda verdade manual. Cada contrato fixa fato, data, timezone, coorte/denominador, estados elegíveis e exclusões. Fluxo no período não é saldo numa data.

### Dashboards and metrics

| Área | Métricas mínimas e contrato |
|---|---|
| Financeiro | billed, received gross, reversals/refunds, received líquido de reversals, open, overdue e write-offs; `expense`/net cash completo são **DEFER** |
| Comercial | quotes por série/oportunidade, sent/accepted/rejected, conversion, average quote e response time; revisões não multiplicam oportunidades |
| Field operations | jobs open/completed, visits today/completed/no-show, cycle time e workload; no-show não é serviço realizado |
| Clientes | new/returning, received ou billed por customer com rótulo explícito, last service e repeat rate |
| Recorrência | occurrences due/converted/dismissed e valor atribuído por lineage occurrence→trabalho→receivable, sempre rotulado billed ou received |
| Têxtil | orders por operação, due/late, quantidade planejada/pronta/perdida/em retrabalho/entregue por item+unidade e lead time |

“Faturado” significa receivable operacional emitido, não receita fiscal/contábil. “Recebido” soma payments canônicos pela data definida, líquido de reversals/restaurações segundo o contrato; não soma attempts ou multiplica por allocations. Refund do período pode tornar fluxo recebido líquido negativo. Fee desconhecida não é zero comprovado.

`open/outstanding` e `overdue` são saldos na data de corte. O timezone da organization define a fronteira civil de vencimento. Write-off fica separado de recebido. O dashboard V1 não se apresenta como DRE, livro fiscal, lucro ou saldo bancário.

### Evolution

1. **Queries + tenant-first indexes:** default para listas/cards.
2. **`security_invoker` views:** centralizam fórmulas e continuam sob RLS.
3. **Cache de aplicação curto:** somente privado, autorizado antes do lookup, keyed por organization + permission scope e invalidável.
4. **Tenant aggregate tables:** quando dashboards ficarem caros, atualizadas por outbox com organization/RLS.
5. **Private materialized views/read replica:** somente para agregações internas pesadas, com wrapper seguro.
6. **CDC/warehouse:** somente quando analytics competir de forma medida com OLTP ou volume/retenção exigir.

Fórmulas e exemplos de fronteira ficam versionados como contratos SQL/testes no Detailed Schema. Realtime não é necessário para dashboards V1.

---

## 14. Textile Adaptation

### 14.1 Why execution is separated

| Dimensão | Field Operations | Textile Execution | Problema de um modelo único |
|---|---|---|---|
| Aggregate | job | production order | “work item” genérico não define conclusão |
| Cardinalidade | job `0:N` visits em preparação | order `1:N` operações lineares | visit é calendário; operation é etapa sequencial |
| Assignment | equipe por job/visit | responsável por operação | assignment polimórfico perde FK/autorização clara |
| Completion | entrega + visitas/checklist encerrados | operações aplicáveis + saldo pronto/entrega | estados genéricos permitiriam combinações inválidas |
| Quantidade | material usado/serviço | item+unidade, good/loss/rework/delivered | JSONB impediria conservação e métricas |
| Métricas | agenda, visita, retorno, técnico | WIP, yield/retrabalho, entrega | semânticas diferentes |

### 14.2 Minimal quantity contract

- item + unidade são a unidade mínima de conservação; UI pode ocultar item quando existe somente um;
- evento é positivo, imutável, tenant-safe e liga order, item e operation corretos;
- `good` é saída da operação específica e não se soma entre etapas como produção final;
- pronto para entrega deriva da última operação aplicável, líquido de perdas/correções finais e entregas;
- rework pendente é separado de quantidade de passagens/esforço; reprocessar peça não cria unidade;
- correção referencia evento original e não excede saldo corrigível;
- sequência é única; operação obrigatória anterior precisa concluir antes da próxima por default;
- `SKIPPED` exige motivo, autorização e efeito explícito; não cria automaticamente saldo bom;
- entrega parcial é evento por item e mantém a order aberta;
- `DELIVERED` exige quantidade acordada entregue ou redução explícita/auditada do escopo;
- cancelamento bloqueia novos apontamentos ordinários e preserva histórico; não cancela automaticamente receivable/payment.

Transferência parcial entre etapas não faz parte do default V1: a próxima operação aguarda conclusão da anterior. Se pilotos exigirem transferência parcial, essa capacidade passa por targeted domain validation antes de alterar o contrato, sem presumir MRP.

Operação terceirizada usa responsável interno de acompanhamento e executor externo descritivo/referenciado. Não cria fornecedor/AP, portal externo, lote, serialização ou acesso cross-tenant.

### 14.3 Shared, configurable and specific

| Mecanismo | Usar para | Exemplos |
|---|---|---|
| Domínio comum | significado idêntico | organization, customer, quote, receivable, payment, recurrence, files, audit |
| Configuração | preferência por organization | timezone, numeração, profile, labels, prazo default |
| Template | estrutura repetível | checklist Field, sequência Corte→Costura→Bordado→Acabamento |
| Custom field/JSONB | detalhe opcional sem invariant/métrica | referência, cor, técnica, metadata importada |
| Extensão tipada | regra/filtro/métrica própria | order/items/operations/quantity events; job/visits |

Uma organization pode habilitar Field, Textile ou ambos sem duplicar customer/quote/payment. Quote aceita converte em um destino de execução na V1; pedido híbrido complexo é separado comercialmente.

### 14.4 Explicit V1 boundary

Inclui pedido, item/modelo, unidade/quantidade, etapas lineares, responsável, prazo, anexos, apontamento, conclusão, entrega e cobrança. Exclui PCP, MRP, BOM complexa, WMS, compras, estoque, work centers, capacidade finita, OEE, custos industriais, lotes/rastreabilidade industrial e dependências em grafo.

---

## 15. AI / WhatsApp Future Boundary

### Frozen future contract

```text
official external message/document
→ immutable ingestion_item + raw source reference
→ structured extraction against versioned JSON Schema
→ deterministic validation/normalization
→ ai_draft {values, confidence, provenance, base_version}
→ human review: approve / edit / reject
→ authorized domain command with idempotency key
→ transaction: domain fact + audit + outbox
```

O model/provider não recebe database credential, service secret ou command executor irrestrito. Approval valida novamente membership, role, schema, current aggregate version e business invariants. Se a base mudou depois da extração, o draft fica `STALE` e exige nova revisão.

### What exists now

- `service_request` como landing zone de demanda aprovada;
- domain commands separados de transports;
- `actor`, `source`, `correlation_id`, `client_operation_id` e aggregate `version` nos pontos críticos;
- audit event e outbox;
- external references/provider boundary;
- storage metadata para mensagem/documento fonte.

### What waits

`external_message`, `ingestion_item`, `ai_extraction_run`, `ai_draft`, `approval_action`, `MessagingProvider` implementado, `AIProvider` implementado e embeddings ficam `DEFER`. A forma conceitual dos ports é estável, mas criar packages/tabelas vazias agora não reduz retrabalho.

Na V1, WhatsApp pode ser link oficial `wa.me`, compartilhamento de PDF/link e texto pré-preenchido. Meta Cloud API/BSP e provider de IA são `RECOMMENDED` apenas quando a camada for priorizada e após avaliação de consentimento, templates, custo, retenção e transferência internacional. Automação por WhatsApp Web não oficial e escrita direta por modelo são `REJECT FOR V1`.

---

## 16. Security / LGPD

### Responsibility model

Para dados dos clientes finais, a organization tende a ser controladora e o jabotiOS operador conforme instruções contratuais. Para contas, acesso/plano, segurança e telemetria própria, jabotiOS pode atuar como controlador. Termos/DPA refletem os tratamentos reais; a arquitetura não presume uma única role jurídica para tudo.

### Minimum controls

- minimização de CPF/CNPJ/endereço e notas; dado sensível só com finalidade definida;
- HTTPS, encryption at rest do provider e TLS para banco/integrações;
- secrets fora do código, por ambiente, rotacionáveis e ausentes de logs/payloads retidos;
- MFA para contas administrativas de Vercel, Supabase, Git e PSP;
- RLS/grants/default-deny, runtime sem bypass e audit de uso privilegiado;
- modos de autoridade User/Public Capability/System e DTOs mínimos por role/assignment;
- validação server-side em cada Action/Handler, cookies seguros, CSRF compatível com sessão e proteção contra open redirect;
- rate limit em login, convite, quote público, upload, export e webhook; limite tenant-aware sem Redis enquanto tráfego permitir;
- uploads privados, reserva de quota, validação em camadas, objetos selados e signed URLs curtas;
- cache privado autorizado e dados locais namespaced/limpos na troca/logout;
- logs estruturados com correlation ID, redaction, acesso mínimo e retenção definida;
- dependency/secret scanning, lockfile, updates e runtime suportado;
- webhook signature/token, account→tenant confiável, inbox, dedupe semântico e reconciliation;
- retenção distinta para fatos canônicos, raw payload, arquivos, logs, exports e backups;
- backup/restore contínuo DB↔Storage, com efeitos externos suspensos até reconciliação pós-restore;
- export, correção, exclusão/anonimização e purge auditável conforme policy;
- inventário de subprocessadores, DPA e avaliação de transferência internacional quando aplicável;
- incident runbook compatível com obrigação aplicável e registro de incidentes pelo prazo definido.

OpenTelemetry permanece `RECOMMENDED` para instrumentação portável; collector próprio não é necessário na V1.

SOC 2 próprio, ISO 27001, pentest contínuo, SIEM, private networking e compliance enterprise são `DEFER`; não substituem controles básicos.

---

## 17. Production Readiness Gates

Um estágio só avança quando todos os itens da coluna estão verdadeiros.

| Gate | Requisitos mínimos |
|---|---|
| **Pilot** | dados sintéticos ou tratados conforme finalidade do piloto; auth/membership/roles; runtime role real + pooler/driver + contexto fail-closed; RLS/FKs compostas e testes cross-tenant/public/system/cache/Storage; buckets privados, quota e objetos selados; migrations reproduzíveis; error logging; state machines e invariants FIN-001 testadas com concorrência; claim/retry/duplicate testado com adapter falso; sem credencial real de PSP no teste |
| **First paying customer** | hosting comercial e produção isolada; SMTP quando email transacional fizer parte do fluxo; termos/DPA/subprocessors e processo de titular; MFA admins; backup contínuo DB+objetos compatível com RPO, manifest e restore ensaiado; roles/secrets recuperáveis; RPO/RTO comunicados; audit crítico; monitor de erro/webhook/outbox/backup; rate limiting; CI type/lint/test/migration; PSP sandbox, dedupe/reversal/reconciliation testados **antes de ativar dinheiro real**; incident runbook |
| **10–100 customers** | owner secundário ou break-glass controlado; alertas DB/pool/storage/outbox/backup/custo; restore drill periódico; cópia externa automatizada de objetos quando exigida por RPO/volume; revisão RLS/grants/functions/caches; rotação de secrets; dependency cadence; carga/noisy-neighbor; fairness/reconciliação/alertas financeiros; PITR quando RPO menor que 24h ou valor da perda justificar; revisão de retenção/acessos |

Objetivo inicial candidato: RPO até 24 horas e RTO até 8 horas, condicionado ao processo realmente cumprir esses limites. PITR entra quando perda potencial de um dia deixar de ser aceitável; tenant count sozinho não decide. PSP pode reconstruir parte do pagamento, mas não notas, agenda, execução ou anexos.

Break-glass pode ser procedimento/credencial de emergência controlada; não exige IAM enterprise ou segundo funcionário. Se o piloto usar dados pessoais reais, os controles proporcionais se aplicam desde o primeiro uso.

---

## 18. Scaling Strategy

| Escala | Topologia | Mudanças aceitáveis |
|---:|---|---|
| 1–10 organizations | um Next.js/Vercel + um Supabase; outbox cron; queries/views; storage privado | medir queries, uploads, backlog e custo; nenhum novo componente preventivo |
| 10–100 | mesma topologia | índices reais, pool sizing, aggregate cache pontual, backups/alerts melhores; worker gerenciado só se gatilho async ocorrer |
| 100–1.000 | monólito continua | compute vertical, processor separado por processo, fila durável/managed se backlog exigir, partition de audit/inbox/outbox por retenção/volume, read replica se leitura competir |
| 1.000–10.000 | monólito modular com vários processos do mesmo código | workers por workload, partition de fact tables quentes, replica/CDC e warehouse somente para analytics pesado, storage lifecycle/CDN, isolamento de tenant excepcional |

### Objective reconsideration triggers

- DB CPU/IO ou connections acima de 70–80% de capacidade de forma sustentada, depois de corrigir queries/pool;
- p95 de command principal acima de 750 ms ou dashboard acima de 3 s sob carga representativa, depois de index/tuning;
- analytics causando locks/IO ou degradando OLTP;
- oldest-ready do outbox acima de 5 minutos ou backlog crescente;
- audit, webhook ou quantity facts em dezenas/centenas de milhões com manutenção degradada;
- uma organization consumindo mais de 20% de compute/IO/egress e afetando as demais;
- provider cost acima de uma fração material da receita ou incapacidade de cumprir RPO/RTO/SLO;
- requisito contratual pago de residência, isolamento, networking ou disponibilidade;
- dois ou mais times precisando deploy autônomo de módulos com ritmos e falhas realmente independentes.

Sequência preferida:

```text
measure → query/index/pool tuning → vertical compute
→ separate worker/read replica → partition hot facts
→ external analytics or exceptional tenant silo
→ sharding/microservices only with evidence
```

Contagem de customers sozinha não exige microservices nem saída do Supabase.

---

## 19. Cost / Operational Complexity

### Required providers at commercial launch

1. Supabase Pro para PostgreSQL/Auth/Storage.
2. Vercel Pro para aplicação comercial e cron por minuto.

Email transacional e PSP são adicionados quando a respectiva função entrar. Observability pode começar no free tier de um backend; WhatsApp e IA não têm custo na V1 core.

Em 14/09/2026, a base publicada é **US$25/mês** para Supabase Pro e **US$20/mês** para Vercel Pro, antes de impostos, seats e excedentes. Fontes: [Supabase Pricing](https://supabase.com/pricing), [Vercel Pro Plan](https://vercel.com/docs/plans/pro-plan). O Hobby da Vercel restringe uso comercial: [Vercel Hobby](https://vercel.com/docs/plans/hobby).

Logo, uma operação inicial pode começar perto de **US$45/mês + domínio/email/uso**, e não precisa assumir o envelope de US$150–300 da Deep Research. A estimativa maior só se torna real ao adicionar PITR, compute, workers e observability pagos. Ela é orçamento possível, não requisito arquitetural.

PITR do Supabase tem custo adicional relevante e exige compute compatível; daily backups do Pro oferecem alternativa inicial com RPO maior. A decisão é orientada por RPO e valor dos dados, não por checklist enterprise. Storage/egress de fotos deve ter quota por plano e alerta de custo.

### Operational load

| Componente | Operação inicial |
|---|---|
| Web/BFF | deploy automático, logs e rollback na Vercel |
| Banco/Auth/Storage | serviço gerenciado Supabase; migrations e restore continuam responsabilidade da equipe |
| Async | uma route + outbox/inbox; sem cluster/broker |
| Payments | um adapter e um webhook; reconciliation obrigatória |
| Monitoring | erro, health, webhook/outbox age, DB/pool/storage/custo |

O maior custo operacional provável no início é disciplina de dados, RLS, restore e integração PSP, não infraestrutura distribuída.

---

## 20. ADR Summary

### ADR-001 — Architecture style

- **Decisão/classificação:** monólito modular, um deploy; **FREEZE NOW**.
- **Alternativas:** monólito sem fronteiras; microservices; backend-as-a-service usado diretamente pelo client.
- **Motivo/vantagens:** transactions simples, menos DevOps, debug/teste local, mudanças rápidas por equipe pequena e boundaries de domínio preservados.
- **Desvantagens/riscos:** disciplina de dependências depende do code review; um deploy pode concentrar falhas; build pode crescer.
- **Lock-in:** baixo, limitado ao runtime do app.
- **Reconsiderar:** times/deploys realmente independentes, blast radius comprovado ou escalabilidade de um workload não resolvida por processo separado.

### ADR-002 — Database

- **Decisão/classificação:** PostgreSQL como único system of record; **FREEZE NOW**.
- **Alternativas:** MySQL; banco documento; múltiplos bancos por módulo/tenant.
- **Motivo/vantagens:** ACID, constraints, FK, RLS, JSONB seletivo, views e analytics operacional no mesmo sistema.
- **Desvantagens/riscos:** modelagem/migrations exigem rigor; scale-out de escrita é mais complexo que vertical scale.
- **Lock-in:** SQL PostgreSQL moderado e deliberado; provider lock-in baixo.
- **Reconsiderar:** requisito de workload incompatível comprovado, não preferência ou contagem de tenants.

### ADR-003 — Managed database platform

- **Decisão/classificação:** Supabase Pro São Paulo; **RECOMMENDED**.
- **Alternativas:** Neon + Auth/Storage separados; RDS/Cloud SQL; self-host.
- **Motivo/vantagens:** reduz vendors e operação, oferece região local, Auth/Storage/RLS integrados e PostgreSQL completo.
- **Desvantagens/riscos:** quotas, preço e features do provider; migração de Auth/Storage dá trabalho; vários serviços compartilham o mesmo compute/connection budget.
- **Lock-in:** moderado em Auth/Storage, baixo no banco se SQL/migrations forem portáveis.
- **Reconsiderar:** SLO/networking/região não atendidos, custo desproporcional, suporte insuficiente ou recurso proprietário dominante.

### ADR-004 — Frontend/backend framework

- **Decisão/classificação:** TypeScript + Next.js App Router + PWA; Next.js/hosting **RECOMMENDED**, mobile-first/PWA **FREEZE NOW**.
- **Alternativas:** React Router framework mode; SvelteKit; SPA + API separada; app nativo.
- **Motivo/vantagens:** um stack client/server, BFF integrado, ecossistema amplo e alta produtividade com Codex.
- **Desvantagens/riscos:** conventions e serverless limits; risco de regras vazarem para Server Actions/components.
- **Lock-in:** moderado no framework; domínio permanece framework-independent.
- **Reconsiderar:** limites medidos de runtime/UX/offline ou equipe com competência forte em alternativa; app nativo só com necessidade de dispositivo/offline comprovada.

### ADR-005 — Data access layer

- **Decisão/classificação:** application services server-only; Drizzle + SQL explícito; padrão estrutural **FREEZE NOW**, biblioteca **RECOMMENDED**.
- **Alternativas:** Supabase Data API como DAL inteiro; Prisma; Kysely; raw SQL integral.
- **Motivo/vantagens:** queries tipadas e testáveis sem esconder PostgreSQL, transactions, RLS ou tuning.
- **Desvantagens/riscos:** cuidado com pool/serverless e prepared statements em transaction mode; possível duplicação entre schema tipado e migration; desenvolvedor ainda precisa saber SQL.
- **Lock-in:** baixo/moderado na API do query builder.
- **Reconsiderar:** fricção mensurável de migrations/types ou mudança de runtime; preservar ports/application services.

### ADR-006 — Multi-tenancy

- **Decisão/classificação:** shared database/shared schema + `organization_id` + composite tenant-safe FKs + RLS + backend authorization; **FREEZE NOW**.
- **Alternativas:** schema-per-tenant; DB-per-tenant; filtro apenas na aplicação.
- **Motivo/vantagens:** operação simples para muitos pequenos tenants e defesa em profundidade; modos User/Public Capability/System fecham as bordas sem credencial global comum.
- **Desvantagens/riscos:** RLS/contexto são security-critical; noisy neighbor possível; todas as queries/indexes precisam ser tenant-aware.
- **Lock-in:** baixo, PostgreSQL padrão.
- **Reconsiderar:** contrato/regulação exige silo, tenant excepcional afeta demais ou escala torna partition/silo economicamente melhor.

### ADR-007 — Authentication and RBAC

- **Decisão/classificação:** Supabase Auth **RECOMMENDED**; membership no domínio e três roles V1 **FREEZE NOW** para o primeiro corte.
- **Alternativas:** auth próprio; Clerk/Auth0; permission matrix dinâmica.
- **Motivo/vantagens:** não manter passwords/tokens, suporta sessão gerenciada e separa identidade de autorização B2B.
- **Desvantagens/riscos:** migração de usuários; email delivery/configuração; role simples pode não atender um cliente específico.
- **Lock-in:** moderado em sessão/account migration; baixo no membership/RBAC.
- **Reconsiderar:** necessidade comprovada de SSO, federação, suporte/MAU/custo ou segregation of duties.

### ADR-008 — Field and textile execution

- **Decisão/classificação:** `job→visits` e `production_order→operations→quantity_events`; **FREEZE NOW**.
- **Alternativas:** `work_order/step` totalmente genérico; dois produtos/backends; custom fields para toda produção.
- **Motivo/vantagens:** cardinalidades, states, autorização e métricas válidas; core comercial/financeiro continua único.
- **Desvantagens/riscos:** alguma duplicação de commands/UI; pedido híbrido precisa escolha explícita de execução.
- **Lock-in:** baixo, é modelo do domínio.
- **Reconsiderar:** pilotos mostrarem invariants realmente iguais ou terceiro profile exigir uma abstraction estável; não generalizar com um único caso.

### ADR-009 — Storage

- **Decisão/classificação:** object storage privado + metadata/FKs no PostgreSQL; Supabase Storage **RECOMMENDED**, padrão **FREEZE NOW**.
- **Alternativas:** objetos no banco; bucket público; S3/R2 separado.
- **Motivo/vantagens:** custo/escala adequados a fotos/PDFs e autorização auditável sem inflar DB.
- **Desvantagens/riscos:** authorization por operação, selagem, backup separado, orphan cleanup, conteúdo não confiável, egress e migração de objetos.
- **Lock-in:** moderado no provider; reduzido por opaque keys e `StorageProvider` pequeno.
- **Reconsiderar:** egress/custo, durability/RPO, processamento ou requisito regional não atendidos.

### ADR-010 — Async processing

- **Decisão/classificação:** webhook inbox + transactional outbox **FREEZE NOW**; Vercel Cron runner **RECOMMENDED**; broker/worker **DEFER**.
- **Alternativas:** fire-and-forget; cron sem estado; Supabase Queues; Trigger.dev/Inngest; Redis queue.
- **Motivo/vantagens:** preserva efeitos após commit, retries e audit com um componente já existente.
- **Desvantagens/riscos:** polling acrescenta latência; claim ownership, resultado externo incerto, retry terminal e replay precisam ser corretos; throughput limitado pelo runtime web.
- **Lock-in:** nenhum no outbox; baixo no cron wake-up.
- **Reconsiderar:** backlog/SLO/duração/fan-out cruzar gatilhos definidos.

### ADR-011 — Payment integration

- **Decisão/classificação:** manual-first + um `PaymentProvider`; arquitetura **FREEZE NOW**, Asaas **RECOMMENDED**.
- **Alternativas:** Mercado Pago; outro PSP BR; gateway próprio; múltiplos providers; split/custódia.
- **Motivo/vantagens:** core não depende do PSP; payment canônico, confirmação/settlement e reconciliation preservam integridade entre manual e provider.
- **Desvantagens/riscos:** KYC, outages, status/provider drift, reconciliação e credenciais por tenant.
- **Lock-in:** baixo no domínio, moderado em IDs/checkout e onboarding do provider.
- **Reconsiderar:** taxa/conversão/suporte/SLO ou demanda de clientes justificar segundo adapter; split continua fora até tese comercial mudar.

### ADR-012 — Analytics

- **Decisão/classificação:** queries/views/tenant aggregate tables no PostgreSQL; **FREEZE NOW**. Warehouse **DEFER**.
- **Alternativas:** BI/warehouse desde o início; event analytics externo como fonte.
- **Motivo/vantagens:** métricas com fato/data/coorte definidos, baixo custo e sem pipeline adicional; expense/net cash completo ficam diferidos.
- **Desvantagens/riscos:** queries pesadas podem competir com OLTP; cache exige invalidação.
- **Lock-in:** SQL PostgreSQL moderado.
- **Reconsiderar:** IO/locks/p95, histórico/BI ou volume de fatos justificar replica/CDC/OLAP.

### ADR-013 — AI/WhatsApp boundary

- **Decisão/classificação:** immutable input → structured draft → approval → domain command; **FREEZE NOW**. Providers/implementação **DEFER/RECOMMENDED**.
- **Alternativas:** LLM direto no CRUD/DB; automação WhatsApp não oficial; provider acoplado ao domínio.
- **Motivo/vantagens:** auditabilidade, segurança, troca de modelo e falha sem corromper core.
- **Desvantagens/riscos:** etapa humana adiciona atrito; armazenamento/provenance e concorrência exigem cuidado.
- **Lock-in:** baixo com JSON Schema/versionamento e adapters.
- **Reconsiderar:** apenas o grau de automação, com métricas de precisão e política explícita; nunca para pagamentos silenciosos.

---

## 21. FREEZE NOW / RECOMMENDED / DEFER / REJECT

### FREEZE NOW

- monólito modular com um deploy e PostgreSQL como source of truth;
- shared schema, organization, FKs compostas, RLS, backend authorization e modos User/Public Capability/System;
- runtime sem owner/BYPASSRLS, transaction-local context fail-closed e migrations separadas;
- PWA mobile-first, cache privado por permission scope e commands idempotentes;
- `OWNER`, `MANAGER`, `WORKER` como roles do primeiro corte;
- intake e quote revision imutável, elegível, snapshotada e com conversão única;
- `job/visit` com completion/return defaults;
- `production_order/item/operation/quantity_event` com conservação por item+unidade;
- receivable, payment canônico, allocation, reversal/restoration e write-off/adjustment com invariants da §9.4;
- separação Operational Finance × Platform Billing & Access;
- recurrence rule + occurrence com data nominal imutável;
- Storage privado, metadata/FK, autorização por operação, selagem e recovery conjunto;
- webhook inbox e outbox com claim ownership, retry terminal, replay e reconciliation;
- analytics derivados do PostgreSQL com contratos de fato/data/coorte;
- AI/WhatsApp draft + provenance + human approval + domain command;
- audit para operações sensíveis e política de retenção por classe.

### RECOMMENDED

- TypeScript, Next.js App Router e Drizzle + SQL explícito;
- Supabase Pro São Paulo, Auth e Storage;
- Vercel Pro e Cron como wake-up inicial;
- Asaas como primeiro PSP a validar; Mercado Pago como alternativa;
- logs estruturados, error monitor hosted e OpenTelemetry progressivo;
- UUID ordenável, image normalization e URLs assinadas curtas;
- backup diário do DB combinado com processo contínuo de objetos/restore compatível com RPO; PITR quando justificar.

### DEFER

- `expense` completo, planejado/competência/AP e `net cash` completo;
- `saas_subscription`, `saas_billing_event`, checkout/trial/grace period e cobrança automatizada da plataforma; V1 usa acesso/plano/limites administrativos mínimos;
- Supabase Realtime, Queues e Edge Functions;
- Trigger.dev/Inngest, broker, worker separado ou DLQ externa;
- WhatsApp Cloud API/BSP, provider de IA, embeddings/vector search;
- full offline synchronization e app nativo;
- roles `DISPATCHER`, `FINANCE`, `VIEWER`, RBAC custom e enterprise SSO;
- portal do cliente, assinatura jurídica avançada e NFS-e;
- full RRULE, roteirização e geocoding obrigatório;
- Redis, replicas, materialized views amplas e warehouse/OLAP;
- staging permanente, multi-region e dedicated tenant DB;
- antivírus externo enquanto tipos/superfícies permanecerem restritos e sem promessa de substituição por MIME.

### REJECT FOR V1

| Tecnologia/ideia | Por que não entra |
|---|---|
| Microservices/Kubernetes | sem times/deploys/gargalos independentes; aumenta operação |
| Kafka/Redis preventivo | outbox/leases PostgreSQL atendem o volume inicial |
| Elasticsearch/GraphQL | PostgreSQL e BFF/HTTP cobrem clients e busca atuais |
| Multiple databases/warehouse inicial | consistency e dashboards cabem no OLTP |
| Event sourcing/full CQRS | fatos + audit + outbox atendem; replay total não é requisito |
| Multi-region writes | custo/conflito sem necessidade global |
| Separate textile backend | duplica tenancy, CRM, financeiro e deploy |
| Native app | PWA cobre a tese inicial |
| Enterprise SSO | custo sem cliente/requisito correspondente |
| MRP/BOM/WMS/PCP/OEE | redefine o produto como ERP industrial |
| Split/subadquirência/custódia | aproxima de marketplace/fintech e aumenta risco |
| IA com escrita direta | viola human approval e invariants |
| WhatsApp Web não oficial | risco operacional e de política |

Esta classificação substitui as referências antigas a expense e billing automatizado como baseline V1.

---

## 22. Open Questions

Estas questões não bloqueiam o freeze. O contrato/default já está definido; o Detailed Schema escolhe campos, DDL, parâmetros e exemplos finais.

1. **Conta PSP por organization:** conta/credencial própria ou manual; environment+provider+account+resource identificam payment externo; validar KYC/taxas/idempotência antes do adapter.
2. **Quote series:** identidade lógica ou row própria para coordenação/lock; uma revisão elegível aceita e uma conversão continuam obrigatórias.
3. **Receivable origin:** unique exato por origem/parcela e commands combinados; nunca cobrar duas vezes quote/job para a mesma obrigação.
4. **Financial facts:** nomes/DDL de restoration, correction, write-off e commercial adjustment; equações da §9.4 não mudam.
5. **Rounding/transport:** regra de centavos, escala de quantidade e serialização TypeScript exata; BRL pode ser única moeda habilitada na V1.
6. **Field completion:** campos/guards da exceção sem visita e vínculo do job de retorno; no-show não realiza serviço.
7. **Textile quantity:** enums/DDL de good/loss/rework/correction/delivery; item+unidade e saldo final permanecem.
8. **Partial operation transfer:** fora do default; somente entra após validação direcionada com piloto.
9. **Recurrence:** intervalo, âncora, `nominal_due_date`, tratamento UI das pendentes e vínculo de conversão; regra editada vale para futuro.
10. **Offline tolerance:** app shell sem PII por default; drafts locais namespaced e retry; full sync permanece diferido.
11. **Attachments:** parâmetros finais, tipos, retenção, scanner/sanitizer e TTL de signed URLs, dentro do ciclo seguro da §11.
12. **Async:** lease, batch, max attempts, timeouts e retenção finais, mantendo claim token, estado terminal e reconciliation.
13. **RPO/RTO:** default comercial 24h/8h condicionado ao drill; antecipar PITR/automação se o risco superar o custo.
14. **Metric SQL:** datas/coortes/timezone e goldens para billed/received/open/overdue/conversion/recurrence/WIP; net cash completo continua diferido.

---

## 23. Architecture Risks

| Risco | Impacto | Controle/trigger |
|---|---|---|
| Contexto/authority mal implementado | acesso cross-tenant | runtime role/pooler reais, fail-closed, capability/system estreitos, FK composta |
| Storage/cache não seguir RBAC | exposição intra/cross-tenant | policies por operação, assignment, sealed object, cache por permission scope |
| Conservação financeira incompleta no código | saldo/dívida incorretos | equações §9.4, locks determinísticos, goldens e concorrência |
| Manual + PSP duplicar payment | recebido inflado | canonical identity, pending reconciliation e nenhuma fusão heurística |
| Status PSP fora de ordem/disputa | caixa e dívida errados | fatos separados, recurso autoritativo, reversal/restoration |
| Field/Textile crescerem desigualmente | abstração prematura | compartilhar só semântica idêntica e medir repetição |
| Serverless connection pressure | timeout/exaustão DB | transaction pooler, pool pequeno, budgets e monitoramento |
| Cron/outbox lento ou claim antigo | efeitos atrasados/duplicados | claim token, terminal retry, oldest-ready/fairness alerts |
| Arquivo malicioso/custo de foto | disponibilidade/margem | quota reservada, decode budgets, tipos restritos, lifecycle |
| Restore repetir efeitos externos | dinheiro/mensagens duplicados | suspender processors e reconciliar antes de replay |
| Supabase concentrar serviços | outage/custo/migração | SQL/adapters, exports/restores e nenhum core em Edge/Realtime |
| Escopo virar ERP/PCP | atraso/produto incoerente | tese + classification table; expense/billing automático diferidos |
| Logs/raw payload vazarem PII/secrets | incidente | redaction, acesso, retenção por classe e purge auditável |

Nenhum risco acima, por si só, reabre stack ou topologia. Gatilhos mensuráveis da §18 continuam controlando evolução.

---

## 24. Implementation Preconditions

Antes de build pesado, o Freeze/targeted re-review confirma apenas o delta desta v1.1:

- FIN-001: equações, limites e exemplos de reversal/allocation/write-off/restoration sem contradição;
- authority modes e contexto SQL/Storage/cache fail-closed;
- elegibilidade/snapshot/conversão única da quote;
- defaults de completion/return Field e conservação item+unidade Textile;
- identidade nominal/conversão da recurrence;
- claim ownership, retry terminal, efeito incerto e reconciliation async;
- ciclo de arquivo/raw payload/backup/restore;
- expense e billing automatizado fora da baseline V1;
- matriz `OWNER/MANAGER/WORKER` por command/query/campo como entrega do Detailed Schema;
- métricas com fato/data/coorte e sem afirmação de contabilidade/net cash.

O Detailed Schema completa nomes de rows/campos, nullability, uniques, checks versus application transactions, rounding, policies/grants, índices e goldens. Não reabre PostgreSQL, Supabase, Vercel, Next.js/Drizzle, monólito, RLS, split Field/Textile ou inbox/outbox.

Antes de PSP automático, ocorre spike comercial/técnico do provider. Antes de dados reais, prova de RLS/pooler/runtime/Storage. Antes do primeiro pagante, recovery contínuo e restore conjunto são demonstrados.

Esta seção não autoriza código, DDL, migrations, telas ou Implementation Plan dentro deste artefato.

---

## 25. Final Verdict

**READY FOR TARGETED RE-REVIEW.** A v1.1 preserva a arquitetura candidata e aplica somente o Freeze Patch Set da cross-audit. O blocker FIN-001 está resolvido no nível arquitetural pela conservação completa de principal, reversals, allocations, saldo não alocado, write-offs e restaurações.

Os contratos de tenancy, quote, Field, Textile, recurrence, Storage, async, analytics e recovery receberam os defaults mínimos necessários. Detalhes enumerados na §22 seguem para Detailed Schema sem deixar a direção do freeze ambígua.

`expense` completo e billing automatizado foram removidos da baseline V1. Não houve mudança de stack, provider, topologia, banco ou boundaries aceitos. A targeted re-review deve conferir os patches/delta; não repetir architecture review ampla.

---

## 26. ARCHITECTURE SIMPLICITY CHECK

### Deliberately simplified

- um deploy e poucas áreas físicas;
- três roles congeladas; sem permission engine;
- service catalog e recurrence por intervalo simples;
- recebimento manual antes do PSP;
- expense completo/net cash e billing automatizado diferidos;
- outbox PostgreSQL + Cron, sem broker/worker/Redis/DLQ externa;
- queries/views antes de replica/warehouse;
- PWA antes de app nativo/full offline;
- audit + outbox, sem event store.

### Preserved for domain integrity

- intake e quote revision/aceite reproduzível;
- job separado de visit;
- production order/item/operation/quantity event com conservação;
- organization, FK composta, RLS, backend authorization e authority modes;
- receivable, attempt, payment, allocation, reversal/restoration e write-off separados;
- inbox/outbox com idempotência, claim ownership e reconciliation;
- private Storage, sealed objects, retenção e recovery conjunto.

### Deferred

- expense/AP/competência/net cash completo;
- subscription/billing events/checkout da plataforma;
- providers/processos avançados;
- WhatsApp/IA executáveis, Realtime, Queues, Edge, embeddings;
- full offline, enterprise RBAC/SSO, warehouse e multi-region;
- PCP/MRP/BOM/WMS/estoque/fiscal completo.

### Remaining implementation risks

1. Traduzir FIN-001 parcialmente e deixar writers paralelos sem os mesmos locks/revalidation.
2. Usar credencial privilegiada, cache ou Storage para contornar a authority model.
3. Implementar lease/retry sem claim ownership ou repetir efeito externo incerto.

Esses riscos são gates de Detailed Schema/implementação. Não exigem nova arquitetura nem novos serviços.
