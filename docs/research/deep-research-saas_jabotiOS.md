# Pesquisa técnica e recomendação de arquitetura para o architecture freeze

## Escopo, qualidade da evidência e limitação documental

Há uma limitação importante para o status deste trabalho: os dois arquivos definidos como fontes primárias — `TESE_CONGELADA_FIELD_SERVICE_TEXTIL_OS_APUCARANA.md` e `01_ARCHITECTURE_DOMAIN_PRE_SKETCH.md` — **não ficaram acessíveis ao mecanismo de leitura desta sessão**. A tentativa de busca retornou ausência de fontes recuperáveis. Por isso, não seria metodologicamente correto afirmar que a recomendação abaixo validou ou contestou o pre-sketch linha a linha.

O que foi possível fazer de forma completa foi pesquisar e triangulá-lo contra documentação técnica atualizada, documentação oficial de concorrentes e documentação primária dos fornecedores de infraestrutura, banco, pagamentos, WhatsApp, IA e requisitos regulatórios. A recomendação preserva explicitamente a tese comercial fornecida no pedido e deve ser tratada como **freeze candidate**, pendente apenas de uma revisão de delta contra os dois anexos.

**OBSERVED EVIDENCE.** O benchmark de Field Service Management mostra uma convergência bastante forte em torno de customer/client → request/lead → quote/estimate → job/work order → schedule/visit/assignment → execution evidence/time/materials → invoice → payment → reporting. Jobber documenta requests, quotes, jobs, visits, recurring work, checklists, invoices, payments e reporting; Housecall Pro cobre customer management, estimates, jobs, invoices, price book e outras funções de operação; ServiceTitan e Simpro ampliam essa mesma espinha dorsal com dispatch, projetos, WIP, ativos e controles de empresas maiores. citeturn0search0turn0search1turn0search2turn0search3

No adjacente produtivo, Odoo e Katana mostram um segundo padrão recorrente: sales order → manufacturing/production order → operations/work orders → material requirements/BOM → output. Odoo também modela recorrência, worksheets e subcontracting; Katana documenta explicitamente o encadeamento de sales order com manufacturing order em make-to-order. citeturn1search20turn1search9turn1search14turn1search18

**INFERENCE.** Isso reforça uma conclusão estrutural importante: o Field Service e o têxtil simples podem compartilhar **CRM, comercial, cobrança, recebimento, recorrência e analytics**, mas não deveriam ser comprimidos artificialmente no mesmo modelo de execução.

**RECOMMENDATION.** A arquitetura deve congelar agora a cadeia compartilhada e manter duas execuções especializadas: `Field Operations` com `job/visit/assignment`, e `Textile Execution` com `production_order/operation/quantity_event`. Isso preserva a tese sem transformá-la em ERP.

## Domínio e benchmark funcional

A principal correção conceitual que eu congelaria antes da implementação é evitar entidades excessivamente genéricas.

Para Field Service, `job` e `visit` devem ser diferentes. Uma ordem pode possuir mais de uma visita, inclusive retorno técnico ou recorrência; a agenda pertence à visita, enquanto a obrigação operacional/comercial pertence ao job. Esse tipo de separação aparece no comportamento dos produtos FSM pesquisados. citeturn0search0turn0search3

Da mesma forma, **receivable/invoice não é payment**. Uma cobrança pode estar parcialmente paga, ser paga em mais de uma transação, receber estorno ou ter taxas e diferenças de conciliação. O domínio financeiro deve, portanto, separar pelo menos `receivable`, `payment_attempt`, `payment` e `payment_allocation`.

A estrutura que emerge da pesquisa é:

```text
Tenancy
  tenant
  membership
  user_profile

CRM / Intake
  customer
  contact
  service_location
  demand

Sales
  quote
  quote_revision
  quote_line
  quote_approval

Field Operations
  job
  visit
  assignment
  work_log
  checklist
  attachment
  material_usage

Textile Execution
  production_order
  production_operation
  production_qty_event
  production_batch         # somente quando necessário

Billing
  invoice / receivable
  payment_attempt
  payment
  payment_allocation
  refund

Recurrence
  service_plan
  recurrence_rule
  generated_occurrence

Integrations
  integration_account
  webhook_inbox
  outbox_event
  external_reference

AI / Messaging
  message_thread
  message
  ingestion_item
  ai_draft
  approval

Audit / Analytics
  audit_event
  domain_transition
  operational views / summaries
```

Para o têxtil, a documentação de manufatura confirma que BOM/material requirements, work orders e subcontracting são conceitos reais do domínio industrial; contudo, isso **não é evidência de que devam estar todos no V1**. citeturn1search1turn1search9turn1search21 Minha recomendação é congelar apenas `production_order`, sequência de operações e eventos de quantidade — produzido bom, perda e retrabalho — e adiar MRP, WMS, compras e planejamento finito.

No benchmark funcional, o corte que resulta é:

| Camada | Conteúdo |
|---|---|
| **Core V1** | clientes/locais, demanda, orçamento/revisão/aceite, job/visit, agenda/assignment, evidências/checklists, horas/materiais simples, cobrança/recebimento, recorrência e analytics básico |
| **Core têxtil** | production order, operações, prazo, quantidade planejada/concluída/perdida/retrabalhada |
| **Nice-to-have** | price book, templates, portal do cliente, assinatura, estoque leve, accounting export |
| **Differentiators** | WhatsApp → structured extraction → draft → aprovação humana; pagamentos BR/conciliação; FSM + têxtil simples com core compartilhado |
| **Enterprise-only** | SAML/SCIM, RBAC customizado, multi-branch/franchise, dedicated tenant DB, fleet, MRP/WMS avançado, private networking |

## Banco, tenancy e application stack

**OBSERVED EVIDENCE.** PostgreSQL fornece Row Level Security nativa. Com RLS habilitada e nenhuma policy aplicável, o comportamento é default-deny; roles com `BYPASSRLS`, superusers e, em condições normais, o owner da tabela podem contornar RLS. Portanto, RLS é uma camada poderosa de defesa, mas apenas se o desenho de roles impedir que todo o backend rode permanentemente como um usuário privilegiado. citeturn2search0turn22search2

Supabase continua sendo PostgreSQL completo e agrega Auth, Storage e outros serviços; a documentação atual lista **South America (São Paulo), `sa-east-1`**, e informa que Postgres, Auth e objetos do Storage permanecem na região escolhida. citeturn22search11

### Tenancy

Minha recomendação é **shared database + shared schema + `tenant_id` obrigatório**.

As alternativas reais são DB-per-tenant e schema-per-tenant. Elas aumentam isolamento, mas acrescentam provisionamento, migrações repetidas, monitoramento e potencial schema drift. Para milhares de pequenas empresas, não há evidência no problema apresentado que justifique esse custo inicial.

O ponto que considero forte o suficiente para **FREEZE NOW** não é apenas adicionar `tenant_id`; é tornar também as relações **tenant-safe**:

```sql
-- Pai
unique (tenant_id, id)

-- Filho
foreign key (tenant_id, customer_id)
  references customer (tenant_id, id)
```

Assim, mesmo que código de aplicação cometa um erro, o banco impede `job` do tenant A de referenciar `customer` do tenant B.

A combinação recomendada é:

```text
tenant_id em toda tabela tenant-owned
+ FK composta tenant-safe
+ RLS
+ application authorization
+ integration tests com dois tenants
```

Não colocaria “um único tenant_id do usuário” permanentemente no JWT, porque um usuário B2B pode legitimamente pertencer a várias empresas. A fonte de verdade deve ser `membership(user_id, tenant_id, role/status)`.

### Managed PostgreSQL

**Supabase Pro em São Paulo: RECOMMENDED.** O argumento não é que ele seja magicamente mais escalável que todos os concorrentes; é que uma equipe pequena recebe Postgres, Auth e Storage integrados, diminuindo significativamente a superfície operacional. A própria plataforma oferece RLS sobre PostgreSQL e região brasileira. citeturn21search0turn22search5turn22search11

**Neon + Auth + object storage separados** é a principal alternativa: boa portabilidade e composição, mas mais fornecedores e integrações.

**RDS/Cloud SQL** são alternativas sólidas quando controle de infraestrutura, networking e HA customizada passam a valer mais que simplicidade. Para o V1, esse custo operacional não parece compensar.

O lock-in do Supabase deve ser deliberadamente contido: SQL migrations no repositório, domínio independente de `supabase-js`, adapter para storage e nenhuma dependência desnecessária de funcionalidades proprietárias.

### Next.js e camada de dados

A documentação atual do Next.js 16 confirma App Router, Server Actions, React Server Components e Route Handlers; Route Handlers são apropriados para endpoints HTTP e webhooks. citeturn25search3

Minha escolha é **Next.js 16 + TypeScript + PWA mobile-first — FREEZE NOW**. React Router framework mode e SvelteKit são alternativas tecnicamente válidas, mas Next.js oferece melhor alinhamento com ecossistema React, time pequeno e desenvolvimento assistido por Codex.

A nuance arquitetural importante é **não transformar Next.js no domínio**. `Route Handlers` e `Server Actions` devem chamar application services; regras de negócio devem continuar executáveis/testáveis sem framework.

Para acesso a dados:

| Alternativa | Resultado |
|---|---|
| **Drizzle + SQL explícito** | **FREEZE NOW** |
| Prisma | excelente alternativa; abstração maior |
| Kysely | excelente alternativa para time muito SQL-first |
| `supabase-js` como data layer inteira | **REJECT FOR V1** |
| raw SQL puro | usar seletivamente |

A recomendação Drizzle não significa esconder PostgreSQL. RLS, indexes, constraints, views, triggers estritamente necessários e migrations devem continuar legíveis como SQL.

## Jobs, pagamentos, WhatsApp e IA

### Assíncrono e integrações

Supabase possui Queues sobre `pgmq`, descrita como fila Postgres-native durável, mas a própria página de features encontrada na pesquisa ainda marca a oferta como **Public Alpha**. Isso é relevante para um componente que processará pagamentos e mensagens críticas. citeturn22search4turn22search27turn22search30

Portanto:

**FREEZE NOW:** transactional outbox.

**FREEZE NOW:** webhook inbox.

**RECOMMENDED:** Trigger.dev ou Inngest como executor gerenciado.

**DEFER:** Supabase Queues como fila central de pagamentos enquanto sua maturidade oficial permanecer Alpha.

O outbox resolve o problema realmente importante: fazer o commit do fato de negócio e do “trabalho a publicar” na **mesma transação PostgreSQL**. O runner passa a ser substituível.

Cron deve apenas agendar ou enfileirar recorrências, reconciliações e housekeeping; não deve ser usado como fila improvisada.

### Pagamentos no Brasil

Mercado Pago documenta Pix com `X-Idempotency-Key`, retorno de QR Code/status e componentes para cartão que tokenizam a informação; seus webhooks documentam assinatura, retries e recuperação posterior do recurso. citeturn24search1turn24search2turn24search4 Asaas mantém documentação de cobrança e cartão voltada ao mercado brasileiro. citeturn25search0

**RECOMMENDATION:** criar `PaymentProvider` desde o começo e integrar **um PSP apenas** no V1. Minha primeira escolha provisória é **Asaas**, pela aderência ao problema de cobrança de PMEs brasileiras; Mercado Pago é o fallback mais forte. Essa escolha específica precisa passar por validação de taxas, onboarding, conta/subconta e recursos comerciais vigentes — pontos que variam por contrato.

A arquitetura, por outro lado, pode ser congelada já:

```text
receivable
  ↓
payment_attempt
  ↓ PSP
webhook_inbox
  ↓
verified/retrieved provider state
  ↓
payment
  ↓
payment_allocation
  ↓
receivable recalculation
```

Webhooks devem ser idempotentes e assinados/verificados; reconciliação periódica precisa existir mesmo assim. O SaaS não deve armazenar PAN/CVV nem construir vault próprio.

Split, subadquirência e custody de recursos: **REJECT FOR V1**.

### WhatsApp

A Meta continua operando WhatsApp Business Platform com regras de categorias, templates e pricing por mensagem conforme tipo e contexto. citeturn14search0turn14search3 Um ponto particularmente temporal da pesquisa: em **14 de setembro de 2026**, a documentação da Meta alerta que **Embedded Signup v2 será descontinuado em 8 de outubro de 2026**, portanto uma implementação nova não deveria nascer nessa versão. citeturn15search0

Recomendação: **FREEZE NOW a interface `MessagingProvider`; DEFER a implementação da camada WhatsApp.** Quando ela entrar, Meta Cloud API direta é minha preferência inicial; BSP oficial é uma alternativa real quando onboarding e suporte forem mais valiosos que custo/controle.

Automação não oficial via WhatsApp Web: **REJECT**.

### IA estruturada

A documentação atual da OpenAI afirma que Structured Outputs força a saída a obedecer ao JSON Schema fornecido; a API/SDKs oferecem suporte tipado para essa finalidade. Anthropic e Gemini também possuem structured output, o que torna uma abstração provider-neutral tecnicamente realista. citeturn20view0turn16search1turn16search2

O pipeline que eu congelaria é:

```text
mensagem/documento
→ ingestion_item imutável
→ structured extraction
→ schema validation
→ deterministic normalization
→ ai_draft
→ revisão humana
→ aprovação
→ application command
→ transaction
→ audit + outbox
```

O fato mais importante não é qual modelo usar. É que **o modelo nunca recebe autoridade para modificar diretamente customer, quote, job, invoice ou payment**.

`ai_draft` deve registrar `source_ids`, `schema_version`, `prompt_version`, provider/model, resultado estruturado, `base_version`, reviewer e decisão. Aprovação deve usar optimistic concurrency: se o orçamento mudou desde a extração, a proposta fica obsoleta e precisa ser revista.

**OpenAI Structured Outputs: RECOMMENDED como primeiro adapter**, sujeito a benchmark real de custo/qualidade. **Model direct DB writes: REJECT FOR V1.**

## Produção, LGPD, custos e gatilhos de escala

OpenTelemetry é vendor-neutral e foi desenhado para traces, metrics e logs exportáveis para diferentes backends, portanto é uma boa escolha para evitar lock-in de instrumentação. citeturn15search2

Em privacidade, a Resolução CD/ANPD nº 19/2024 regulamenta transferência internacional e exige que controlador e operador adotem medidas eficazes e demonstráveis compatíveis com o risco; a ANPD mantém também regulamentação específica vigente para incidentes de segurança. citeturn23search2turn23search3turn23search8 O fato de Database/Auth/Storage ficarem em São Paulo ajuda a arquitetura, mas não elimina avaliação de transferência internacional para subprocessadores de IA, Meta ou observability. citeturn22search11turn23search3

A baseline recomendada é RLS e testes de isolamento, MFA para operadores internos, secrets em secret manager, audit trail, dependency/secret scanning, ambientes separados, política de retenção, DPA/subprocessors, incident runbook e restore drills.

Supabase oferece backups gerenciados, mas o backup do banco não equivale a restaurar automaticamente os bytes armazenados no Storage; PITR é uma capacidade adicional nos planos compatíveis. citeturn13search2turn13search3 Por isso, anexos críticos precisam de estratégia própria de backup.

### Custos plausíveis

Os envelopes abaixo são **INFERENCE de planejamento**, e não cotação. Baseiam-se nas faixas atuais de plano/compute do Supabase e acrescentam aplicação, jobs, observability e armazenamento; excluem mão de obra, impostos/câmbio, tarifas de PSP, consumo de IA e WhatsApp. Supabase Pro parte de uma base mensal e compute/PITR acrescentam custo conforme configuração. citeturn3search0turn13search28turn13search3

| Empresas clientes | Core infra/mês plausível |
|---:|---:|
| 10 | **US$ 150–300** |
| 100 | **US$ 200–500** |
| 1.000 | **US$ 500–1.500** |
| 10.000 | **US$ 2.000–8.000** |

Essas faixas não são lineares porque “10.000 tenants” não informa quantos jobs, anexos, queries, mensagens ou relatórios existem. Tenant count sozinho **não é gatilho de sharding**.

Os gatilhos recomendados são mensuráveis: CPU/IO/pool/locks sustentadamente saturados; p95/p99 de queries críticas degradando após tuning; analytics competindo com OLTP; tabelas de fatos entrando em dezenas/centenas de milhões; job backlog quebrando SLO; um único tenant tornando-se noisy neighbor; ou requisitos contratuais de isolamento/RPO/RTO.

A sequência correta é:

```text
query/index tuning
→ compute vertical
→ pool/worker tuning
→ read replica
→ partition hot fact tables
→ analytics/CDC externo
→ silo para tenants excepcionais
→ sharding somente com evidência
```

## Registro final de decisões

| Decisão | Classificação |
|---|---|
| Modular monolith | **FREEZE NOW** |
| PostgreSQL como system of record | **FREEZE NOW** |
| Shared schema + `tenant_id` | **FREEZE NOW** |
| RLS + tenant-safe composite FKs | **FREEZE NOW** |
| Separar `job` de `visit` | **FREEZE NOW** |
| Separar receivable/payment/allocation | **FREEZE NOW** |
| Comercial/financeiro compartilhado; execução FSM/têxtil separada | **FREEZE NOW** |
| Supabase Pro em São Paulo | **RECOMMENDED** |
| Supabase Auth | **RECOMMENDED** |
| Supabase Storage + backup independente de objetos críticos | **RECOMMENDED** |
| Next.js 16 + TypeScript | **FREEZE NOW** |
| PWA mobile-first | **FREEZE NOW** |
| App nativo | **DEFER** |
| Full offline synchronization | **DEFER** |
| Drizzle + SQL migrations | **FREEZE NOW** |
| `supabase-js` como ORM/domínio inteiro | **REJECT FOR V1** |
| Transactional outbox | **FREEZE NOW** |
| Webhook inbox | **FREEZE NOW** |
| Runner gerenciado Trigger.dev/Inngest | **RECOMMENDED** |
| Supabase Queues como fila crítica enquanto Alpha | **DEFER** |
| Analytics no PostgreSQL | **FREEZE NOW** |
| Warehouse/ClickHouse/BigQuery | **DEFER** |
| Payment provider adapter | **FREEZE NOW** |
| Asaas como primeiro PSP | **RECOMMENDED** |
| Mercado Pago como alternativa | **RECOMMENDED** |
| Split/subadquirência/custody | **REJECT FOR V1** |
| Messaging provider adapter | **FREEZE NOW** |
| WhatsApp Business Platform | **DEFER** para camada dois |
| Meta Cloud API direta | **RECOMMENDED** |
| Automação WhatsApp não oficial | **REJECT FOR V1** |
| Structured extraction com JSON Schema | **FREEZE NOW** |
| `ai_draft` + human approval | **FREEZE NOW** |
| OpenAI Structured Outputs como primeiro adapter | **RECOMMENDED** |
| IA com escrita direta no banco | **REJECT FOR V1** |
| OpenTelemetry + backend hosted | **RECOMMENDED** |
| PITR + restore drills | **RECOMMENDED** |
| Full MRP/WMS | **REJECT FOR V1** |
| Redis preventivo | **DEFER** |
| Kafka/event sourcing/full CQRS | **REJECT FOR V1** |
| Microservices | **REJECT FOR V1** |

A arquitetura que emerge é, portanto:

```text
                  Next.js 16 / TypeScript / PWA
                             │
                  UI + Route Handlers
                             │
                Application / Domain Modules
         ┌───────────┬────────┼─────────┬───────────┐
      CRM/Sales   Field Ops  Textile   Billing   Recurrence
         └───────────┴────────┼─────────┴───────────┘
                             │
                   Drizzle + explicit SQL
                             │
             Supabase PostgreSQL — São Paulo
            RLS + tenant-safe FK + transactions
                  │                   │
               outbox          webhook inbox
                  │                   │
                  └──── background runner ────┐
                                             │
                          PSP / WhatsApp / AI adapters
```

## Entregáveis produzidos

Os nove documentos solicitados foram gerados individualmente e também empacotados em um único ZIP. Eles contêm as matrizes de alternativas, vantagens/desvantagens, custo, lock-in, complexidade operacional, segurança, manutenção, adequação a equipe pequena, adequação a Codex e as recomendações correspondentes.

**Pacote completo:** [baixar todos os relatórios em ZIP](sandbox:/mnt/data/architecture_freeze_research.zip)

[01_COMPETITOR_DOMAIN_BENCHMARK.md](sandbox:/mnt/data/architecture_freeze_research/01_COMPETITOR_DOMAIN_BENCHMARK.md)

[02_FEATURE_BENCHMARK.md](sandbox:/mnt/data/architecture_freeze_research/02_FEATURE_BENCHMARK.md)

[03_DATABASE_AND_TENANCY.md](sandbox:/mnt/data/architecture_freeze_research/03_DATABASE_AND_TENANCY.md)

[04_APPLICATION_STACK.md](sandbox:/mnt/data/architecture_freeze_research/04_APPLICATION_STACK.md)

[05_PAYMENTS_BRAZIL.md](sandbox:/mnt/data/architecture_freeze_research/05_PAYMENTS_BRAZIL.md)

[06_JOBS_EVENTS_INTEGRATIONS.md](sandbox:/mnt/data/architecture_freeze_research/06_JOBS_EVENTS_INTEGRATIONS.md)

[07_WHATSAPP_AI.md](sandbox:/mnt/data/architecture_freeze_research/07_WHATSAPP_AI.md)

[08_PRODUCTION_READINESS.md](sandbox:/mnt/data/architecture_freeze_research/08_PRODUCTION_READINESS.md)

[FINAL_ARCHITECTURE_RECOMMENDATION.md](sandbox:/mnt/data/architecture_freeze_research/FINAL_ARCHITECTURE_RECOMMENDATION.md)

O ponto metodológico remanescente está explicitado dentro dos próprios artefatos: **até os dois anexos primários serem recuperáveis, o resultado é um architecture-freeze candidate tecnicamente fundamentado, e não uma confirmação documental do pre-sketch existente**.