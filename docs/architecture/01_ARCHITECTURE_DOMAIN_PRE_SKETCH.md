# PRE-SKETCH — Arquitetura e Domínio
## Field Service + Textile Operations OS

**Documento-base:** `TESE_CONGELADA_FIELD_SERVICE_TEXTIL_OS_APUCARANA.md`  
**Status:** PRE-SKETCH / hipótese arquitetural para revisão  
**Objetivo:** transformar a tese comercial congelada em uma primeira arquitetura de domínio suficientemente rigorosa para orientar pesquisa técnica, ADRs e um futuro plano de implementação.  
**Importante:** este documento **NÃO congela** framework, cloud, ORM, provedor de pagamento, WhatsApp, IA ou detalhes de infraestrutura.

---

# 0. Resumo da decisão arquitetural proposta

A arquitetura candidata recomendada é:

> **Modular Monolith + PostgreSQL como source of truth + multi-tenancy explícita + PWA/mobile-first + integrações por adapters + jobs assíncronos + analytics inicialmente no próprio PostgreSQL.**

A arquitetura deve otimizar primeiro para:

1. simplicidade;
2. consistência transacional;
3. isolamento entre empresas;
4. evolução rápida;
5. baixo custo;
6. capacidade de auditoria;
7. futura automação por IA sem permitir que IA seja a fonte da verdade.

Não usar inicialmente:

- microservices;
- event sourcing completo;
- data warehouse;
- Kubernetes;
- múltiplos bancos;
- CQRS distribuído;
- filas complexas;
- arquitetura orientada a marketplace;
- ERP contábil/fiscal;
- PCP/MRP industrial.

---

# 1. Princípios arquiteturais

## P1 — PostgreSQL é a fonte da verdade

Dados operacionais definitivos vivem no banco relacional.

IA, WhatsApp, importadores e integrações podem:

- propor;
- extrair;
- classificar;
- sugerir;
- criar drafts.

Eles não devem silenciosamente sobrescrever fatos de negócio críticos.

---

## P2 — Modular monolith primeiro

Um único deploy lógico para o backend/aplicação, internamente dividido em módulos de domínio.

Exemplo:

```text
Application
├── Identity & Tenancy
├── CRM
├── Catalog
├── Intake
├── Quotes
├── Work Management
├── Scheduling
├── Billing & Receivables
├── Payments
├── Expenses
├── Recurrence
├── Analytics
├── Notifications
├── Integrations
├── Audit
└── AI Drafts [Phase 2]
```

Objetivo:

- baixo overhead;
- transações simples;
- migrations simples;
- debugging simples;
- deploy simples;
- possibilidade futura de extrair somente módulos que realmente precisem escalar separadamente.

---

## P3 — Core comum, comportamento por vertical

Não criar:

```text
hvac_orders
electrical_orders
camera_orders
textile_orders
solar_orders
```

Criar um núcleo comum:

```text
work_orders
work_order_items
work_order_steps
work_order_assignments
work_order_attachments
work_order_materials
```

E usar:

- `vertical_profile`;
- `service_type`;
- templates;
- campos configuráveis;
- metadata limitada;
- workflow template.

Somente criar novas entidades verticais quando a necessidade estiver comprovadamente repetida.

---

## P4 — Modelar fatos comuns em colunas tipadas

Evitar jogar tudo em JSONB.

Usar JSONB apenas para:

- campos opcionais específicos de vertical;
- configurações;
- dados importados brutos;
- metadata sem impacto direto nas principais consultas/constraints.

Tudo que for importante para:

- filtros;
- relatórios;
- dinheiro;
- datas;
- relacionamento;
- permissões;
- estado;

deve preferencialmente possuir representação tipada.

---

## P5 — Multi-tenancy é invariant, não feature

Todas as entidades pertencentes à empresa carregam `organization_id`.

Exemplos:

```text
customers.organization_id
quotes.organization_id
work_orders.organization_id
receivables.organization_id
payments.organization_id
expenses.organization_id
```

Nenhuma query operacional deve depender de o frontend lembrar de filtrar manualmente por tenant.

O isolamento precisa existir também no backend/banco.

---

## P6 — IA cria proposta, humano cria verdade

Pipeline futuro:

```text
WhatsApp
   ↓
raw message
   ↓
AI extraction
   ↓
draft
   ↓
human review
   ↓
approved command
   ↓
domain entity
```

Nunca:

```text
WhatsApp → LLM → escrita definitiva silenciosa
```

---

## P7 — Dinheiro merece domínio próprio

Não modelar:

```text
work_order.paid = true
```

como representação financeira principal.

Separar:

- obrigação de pagamento;
- recebimento;
- alocação;
- estorno;
- despesa;
- método;
- provider;
- vencimento;
- pagamento parcial.

---

## P8 — Analytics nasce do domínio

Os dashboards não devem manter uma segunda verdade.

Inicialmente:

```text
PostgreSQL
→ queries/views
→ dashboard
```

Posteriormente:

```text
PostgreSQL
→ materialized views / read models
→ dashboard
```

Warehouse/OLAP apenas quando houver necessidade comprovada.

---

# 2. Visão de alto nível

```text
┌─────────────────────────────────────────────────────┐
│                    CLIENTS                          │
│                                                     │
│  Owner/Admin Web      Dispatcher       Technician   │
│      Desktop             Web             Mobile     │
│                                            PWA      │
└──────────────────────────┬──────────────────────────┘
                           │ HTTPS
                           ▼
┌─────────────────────────────────────────────────────┐
│              WEB / APPLICATION LAYER                │
│                                                     │
│ Authentication                                      │
│ Authorization / Tenant Resolution                   │
│ Commands / Queries                                  │
│ Validation                                          │
│ API / Server Actions                                │
└──────────────────────────┬──────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────┐
│                 MODULAR MONOLITH                    │
│                                                     │
│ Identity │ CRM │ Quotes │ Work │ Finance │ Analytics│
│ Intake   │ Jobs│ Recurrence │ Integrations │ Audit  │
└───────┬───────────────┬───────────────┬─────────────┘
        │               │               │
        ▼               ▼               ▼
 PostgreSQL       Object Storage      Job Queue
 source of truth    images/docs      async work
        │                               │
        │                               ▼
        │                       External Adapters
        │                       ├─ Payments / Pix
        │                       ├─ WhatsApp
        │                       ├─ Email
        │                       └─ AI
        │
        ▼
 Analytics Views / Read Models
```

---

# 3. Perfis de uso

## 3.1. Owner

Dono da organização.

Pode:

- configurar empresa;
- gerenciar membros;
- visualizar financeiro;
- criar/editar serviços;
- acessar dashboards;
- configurar integrações;
- executar praticamente todas as operações.

---

## 3.2. Admin / Dispatcher

Pessoa administrativa.

Foco:

- clientes;
- orçamento;
- agenda;
- OS;
- atribuição de equipe;
- cobrança;
- follow-up.

---

## 3.3. Technician / Worker

Interface mobile simplificada.

Foco:

- agenda própria;
- abrir OS;
- iniciar serviço;
- checklist;
- fotos;
- materiais;
- notas;
- concluir trabalho.

Financeiro amplo não precisa ficar visível.

---

## 3.4. Finance

Opcional para empresas maiores.

Foco:

- recebíveis;
- recebimentos;
- despesas;
- vencidos;
- relatórios.

---

## 3.5. Viewer

Leitura limitada.

Útil futuramente para:

- sócio;
- contador;
- supervisor;
- auditor interno.

---

# 4. Bounded contexts / módulos

## 4.1. Identity & Tenancy

Responsável por:

- organizações;
- usuários;
- memberships;
- roles;
- permissões;
- convite;
- tenant ativo.

Entidades:

```text
users
organizations
memberships
organization_settings
invitations
```

### Roles candidatas

```text
OWNER
ADMIN
DISPATCHER
TECHNICIAN
FINANCE
VIEWER
```

Evitar sistema RBAC excessivamente genérico na primeira versão.

---

# 5. CRM

Representa quem compra/solicita o serviço.

Entidades:

```text
customers
customer_contacts
customer_addresses
customer_notes
customer_tags [optional]
```

## Customer

Pode representar:

```text
PERSON
COMPANY
```

Campos candidatos:

```text
id
organization_id
type
display_name
legal_name?
document_number?
email?
phone?
notes?
created_at
updated_at
archived_at?
```

## Customer Contact

Permite empresa cliente possuir várias pessoas.

## Customer Address

Importante para field service:

- endereço de cobrança;
- endereço do serviço;
- múltiplas unidades.

---

# 6. Service Catalog

Catálogo reaproveitável.

Entidades:

```text
service_categories
services
service_templates
```

Exemplos:

```text
Limpeza de caixa d'água
Manutenção elétrica
Higienização de ar-condicionado
Instalação de câmera
Bordado
Estamparia
Costura terceirizada
```

Campos úteis:

```text
name
description
default_price?
unit?
default_duration?
recurrence_interval?
vertical_profile?
active
```

---

# 7. Intake / entrada de demanda

Módulo fundamental para preparar IA futura.

Entidade principal:

```text
service_requests
```

Representa intenção/demanda antes de virar orçamento ou OS.

Origens possíveis:

```text
MANUAL
WHATSAPP
WEB_FORM
IMPORT
API
AI_EXTRACTION
```

Status:

```text
DRAFT
READY
CONVERTED
IGNORED
CANCELLED
```

Pode armazenar:

```text
customer_id?
requested_service?
description
preferred_date?
source
source_reference?
raw_payload?
metadata?
```

## Por que criar isso desde cedo?

Porque no futuro:

```text
mensagem WhatsApp
→ service_request draft
→ aprovação humana
→ quote/work_order
```

sem permitir que uma mensagem externa altere diretamente a operação.

---

# 8. Quotes / Orçamentos

Entidades:

```text
quotes
quote_items
quote_events
```

Status candidato:

```text
DRAFT
SENT
VIEWED
APPROVED
REJECTED
EXPIRED
CANCELLED
```

Campos:

```text
id
organization_id
customer_id
service_request_id?
number
status
issued_at?
valid_until?
subtotal_cents
discount_cents
total_cents
currency
notes
approved_at?
rejected_at?
created_by
```

## Quote Items

```text
description
quantity
unit
unit_price_cents
total_cents
service_id?
metadata?
```

## Invariant

Após aprovação, não editar silenciosamente valores aceitos.

Opções futuras:

- revision/version;
- clone;
- amendment.

MVP pode simplesmente bloquear alteração de quote aprovado e exigir nova versão.

---

# 9. Work Management

Entidade principal:

```text
work_orders
```

Termo interno pode ser genérico.

Na UI:

- field service → “Ordem de Serviço”;
- textile → “Ordem de Trabalho” / “Pedido”.

Isso permite mesmo modelo sem expor terminologia estranha ao usuário.

---

## 9.1. Work Order

Campos candidatos:

```text
id
organization_id
customer_id
quote_id?
service_request_id?
number
vertical_profile
status
priority?
title
description
scheduled_start?
scheduled_end?
started_at?
completed_at?
due_at?
service_address_id?
total_cents?
currency
custom_fields?
created_by
created_at
updated_at
```

Status candidato:

```text
DRAFT
SCHEDULED
IN_PROGRESS
BLOCKED
COMPLETED
CANCELLED
```

Não usar `PAID` como estado operacional da OS.

Pagamento pertence ao domínio financeiro.

---

## 9.2. Work Order Items

```text
work_order_items
```

Útil para ambos os verticais.

Field service:

```text
1x Higienização Split 12.000 BTU
2x Tomada 20A
```

Têxtil:

```text
500x Camiseta bordada
100x Boné personalizado
```

Campos:

```text
description
quantity
unit
unit_price_cents?
service_id?
metadata?
```

---

## 9.3. Assignments

```text
work_order_assignments
```

Permite:

- um técnico;
- vários trabalhadores;
- responsável principal.

Campos:

```text
work_order_id
user_id
role?
assigned_at
unassigned_at?
```

---

## 9.4. Steps

```text
work_order_steps
```

Recurso importante para têxtil.

Exemplo:

```text
Corte
→ Costura
→ Bordado
→ Acabamento
→ Entrega
```

Também pode servir para serviços estruturados.

Campos:

```text
name
sequence
status
assigned_to?
started_at?
completed_at?
due_at?
```

---

## 9.5. Checklists

```text
work_order_checklist_items
```

Exemplo field service:

```text
[ ] fechar registro
[ ] esvaziar caixa
[ ] higienizar
[ ] enxaguar
[ ] reabrir registro
```

---

## 9.6. Materials

```text
work_order_materials
```

Importante: isto **não é estoque completo**.

Apenas registra material consumido/associado.

Campos:

```text
description
quantity
unit
unit_cost_cents?
total_cost_cents?
```

Pode permitir analytics de custo/margem futuramente.

---

## 9.7. Attachments / Evidence

```text
work_order_attachments
```

Tipos:

```text
BEFORE_PHOTO
AFTER_PHOTO
DOCUMENT
REFERENCE
SIGNATURE
OTHER
```

Bytes ficam em object storage.

Banco armazena:

- path/key;
- owner;
- MIME;
- hash opcional;
- metadata;
- timestamps.

---

# 10. Scheduling

Entidades:

```text
appointments
```

Pode estar associada a:

- customer;
- work_order;
- user/equipe.

Campos:

```text
starts_at
ends_at
status
work_order_id?
customer_id?
address_id?
notes?
```

Status:

```text
SCHEDULED
CONFIRMED
IN_PROGRESS
COMPLETED
NO_SHOW
CANCELLED
```

Evitar construir roteirização complexa na V1.

---

# 11. Recurrence / pós-venda

Entidades:

```text
recurrence_rules
recurrence_instances / followup_tasks
```

Uso:

```text
limpeza caixa d'água → +6 meses
ar-condicionado → +6 meses
manutenção preventiva → +12 meses
```

Primeira versão pode ser simples:

```text
work_order.next_followup_at
recurrence_interval_days?
```

E evoluir para regra própria depois.

---

# 12. Domínio financeiro operacional

## Regra central

Separar:

```text
trabalho realizado
≠
valor cobrado
≠
valor recebido
```

---

## 12.1. Receivables

```text
receivables
```

Representa dinheiro que o cliente deve.

Pode nascer de:

- sinal;
- parcela;
- quote;
- OS;
- cobrança manual.

Campos candidatos:

```text
id
organization_id
customer_id
work_order_id?
quote_id?
description
amount_cents
currency
due_at?
status
created_at
cancelled_at?
```

Status:

```text
OPEN
PARTIALLY_PAID
PAID
OVERDUE
CANCELLED
WRITTEN_OFF
```

`OVERDUE` pode ser derivado por data em vez de persistido.

---

## 12.2. Payments

```text
payments
```

Representa dinheiro efetivamente recebido.

Campos:

```text
id
organization_id
customer_id?
amount_cents
currency
method
provider
provider_reference?
status
paid_at?
created_at
metadata?
```

Methods:

```text
PIX
CASH
CARD
BANK_TRANSFER
BOLETO
OTHER
```

Provider:

```text
MANUAL
PROVIDER_A
PROVIDER_B
...
```

---

## 12.3. Payment Allocations

```text
payment_allocations
```

Relaciona pagamento a recebível.

Permite:

```text
receivable R$1.000
├── payment R$400
└── payment R$600
```

e também um pagamento cobrir mais de um recebível futuramente.

Campos:

```text
payment_id
receivable_id
amount_cents
```

Invariant:

```text
sum(payment_allocations.amount) <= payment.amount
```

e:

```text
sum(allocations to receivable) <= receivable.amount
```

considerando estornos/ajustes.

---

## 12.4. Refunds

Pode começar como:

```text
payment_refunds
```

ou entrar apenas quando um gateway real for integrado.

Nunca apagar pagamento recebido para representar estorno.

---

## 12.5. Expenses

```text
expenses
```

Financeiro simples, não contabilidade.

Campos:

```text
organization_id
category
description
amount_cents
occurred_at
paid_at?
work_order_id?
supplier_name?
status
```

Permite:

- materiais;
- deslocamento;
- terceirização;
- despesas operacionais.

---

# 13. Dois financeiros separados

É crucial separar:

## A. Financeiro operacional do tenant

Dinheiro entre a empresa usuária e seus clientes.

```text
customers
receivables
payments
expenses
```

## B. Billing do nosso SaaS

Dinheiro entre **nossa plataforma** e a empresa usuária.

```text
plans
subscriptions
platform_invoices
subscription_events
```

Não misturar os dois domínios.

Um provider pode até ser o mesmo, mas o significado é diferente.

---

# 14. Regra para valores monetários

Nunca usar `FLOAT`.

Opção preferencial para BRL no MVP:

```text
amount_cents BIGINT
currency CHAR(3) DEFAULT 'BRL'
```

Exemplo:

```text
R$ 199,90 → 19990
```

Alternativa aceitável:

```text
NUMERIC(18,2)
```

desde que todo o sistema mantenha regras consistentes.

---

# 15. Pagamentos — fluxo proposto

```text
Quote / Work Order
        │
        ▼
   Receivable
        │
        ▼
 Payment Request
        │
        ▼
 Payment Provider
        │
        ▼
     Webhook
        │
        ▼
Webhook Event Store
        │
   dedup/idempotency
        ▼
     Payment
        │
        ▼
 Payment Allocation
        │
        ▼
 Receivable Balance
        │
        ▼
     Analytics
```

---

# 16. Webhooks e idempotência

Criar:

```text
integration_webhook_events
```

Campos:

```text
provider
external_event_id
event_type
payload
received_at
processed_at?
processing_status
error?
```

Unique constraint:

```text
(provider, external_event_id)
```

Objetivo:

- evitar pagamento duplicado;
- permitir retry;
- auditar integração.

---

# 17. Integration adapters

O domínio não deve conhecer detalhes de um gateway específico.

Interface conceitual:

```text
PaymentProvider
├── createPaymentRequest()
├── getPaymentStatus()
├── cancelPayment()
└── parseWebhook()
```

Outros adapters:

```text
MessagingProvider
StorageProvider
EmailProvider
AIProvider
GeocodingProvider
```

Isso não exige abstração exagerada.

Apenas impedir que vendor-specific fields contaminem o core.

---

# 18. Events, audit e outbox

São três conceitos diferentes.

## 18.1. Domain events

Fatos do negócio:

```text
QUOTE_SENT
QUOTE_APPROVED
WORK_ORDER_STARTED
WORK_ORDER_COMPLETED
RECEIVABLE_CREATED
PAYMENT_RECEIVED
FOLLOWUP_DUE
```

Tabela candidata:

```text
domain_events
```

---

## 18.2. Audit log

Quem mudou o quê.

```text
audit_log
```

Pode registrar:

```text
actor_user_id
organization_id
action
entity_type
entity_id
timestamp
metadata
```

Especialmente útil para:

- pagamentos;
- permissões;
- exclusões;
- alterações críticas.

---

## 18.3. Outbox

Eventos que precisam provocar efeito externo.

```text
outbox_events
```

Exemplo:

```text
PAYMENT_RECEIVED
→ enviar recibo

FOLLOWUP_DUE
→ criar notificação

QUOTE_APPROVED
→ opcionalmente criar OS
```

Transação:

```text
business change + outbox insert
```

no mesmo commit.

Worker processa depois.

Ajuda a evitar inconsistência entre DB e integrações.

---

# 19. Analytics

## 19.1. Financeiro

Métricas iniciais:

```text
billed_amount
collected_amount
open_receivables
overdue_amount
expenses
net_cash_flow
average_ticket
```

Dashboard deve distinguir claramente:

```text
Faturado
Recebido
A receber
Vencido
```

---

## 19.2. Comercial

```text
quotes_created
quotes_sent
quotes_approved
quote_conversion_rate
average_quote_value
quote_response_time
```

---

## 19.3. Operacional

```text
work_orders_created
work_orders_completed
work_orders_open
completion_rate
average_cycle_time
jobs_per_worker
jobs_per_service
```

---

## 19.4. Cliente

```text
new_customers
returning_customers
repeat_rate
revenue_per_customer
days_since_last_service
```

---

## 19.5. Recorrência

```text
followups_due
followups_converted
recurring_revenue_generated
customers_due_for_maintenance
```

---

## 19.6. Têxtil

```text
orders_in_progress
orders_due
orders_late
quantity_completed
average_order_cycle_time
orders_by_stage
rework_count [future]
```

---

# 20. Estratégia técnica para analytics

## Etapa 1

SQL queries + indexes.

## Etapa 2

Views.

## Etapa 3

Materialized views / cached read models se necessário.

## Etapa 4

Warehouse/OLAP somente se:

- volume justificar;
- queries operacionais começarem a sofrer;
- histórico analítico ficar pesado;
- novos requisitos de BI exigirem.

Não antecipar.

---

# 21. Dashboard principal

Não criar BI complexo.

Uma home útil:

```text
HOJE
4 serviços
R$ 2.450 previstos

MÊS
R$ 31.800 faturados
R$ 27.300 recebidos
R$ 4.500 a receber

COMERCIAL
12 orçamentos enviados
7 aprovados
58% conversão

ATENÇÃO
3 cobranças vencidas
5 orçamentos sem resposta
8 clientes para manutenção
```

Para perfil têxtil:

```text
PRODUÇÃO
18 ordens em andamento
5 vencem esta semana
2 atrasadas

FINANCEIRO
R$ 43.000 faturados
R$ 36.200 recebidos
R$ 6.800 a receber
```

---

# 22. AI / WhatsApp — Fase 2

## 22.1. Message ingestion

Entidades candidatas:

```text
communication_channels
external_messages
ai_extraction_runs
ai_drafts
approval_actions
```

Fluxo:

```text
WhatsApp message
       ↓
external_messages
       ↓
AI extraction
       ↓
ai_draft
       ↓
confidence + provenance
       ↓
human approval
       ↓
service_request / customer / quote / work_order
```

---

## 22.2. Exemplo

Mensagem:

> “Oi, consegue vir amanhã ver o ar da loja? LG 18 mil, não está gelando.”

Extração:

```json
{
  "intent": "SERVICE_REQUEST",
  "equipment_brand": "LG",
  "equipment_capacity_btu": 18000,
  "problem": "não está refrigerando",
  "requested_date": "..."
}
```

UI:

```text
Novo serviço identificado

Cliente: Loja X
Serviço sugerido: Diagnóstico de climatização
Equipamento: LG 18.000 BTU
Problema: não está refrigerando

[APROVAR] [EDITAR] [IGNORAR]
```

---

# 23. Provenance / origem do dado

Entidades relevantes podem carregar:

```text
source
source_reference
created_by
approved_by?
approved_at?
```

Valores:

```text
MANUAL
IMPORT
WHATSAPP
AI_EXTRACTION
API
SYSTEM
```

Objetivo:

- auditabilidade;
- debug;
- confiança;
- futura melhoria dos modelos de IA;
- saber o que veio de automação.

---

# 24. Arquitetura mobile-first

Não criar app nativo primeiro.

PWA/web responsiva.

## Interface de técnico

Otimizar para:

- uso com uma mão;
- botões grandes;
- baixa quantidade de texto;
- câmera;
- upload;
- conexão ruim;
- telas rápidas.

Primeiro fluxo:

```text
Minha agenda
→ Abrir OS
→ Iniciar
→ Checklist
→ Foto
→ Material
→ Concluir
```

Offline completo pode ficar para uma fase posterior.

---

# 25. Textile profile

O têxtil deve ser variação de UX/workflow, não produto completamente separado.

## Campos comuns

```text
customer
quote
work_order
items
quantity
due_at
assigned_team
attachments
receivable
payment
```

## Extensões

```text
piece_type
size/reference?
artwork/reference file
production steps
quantity
unit
delivery date
```

Preferir `custom_fields` para detalhes incertos.

---

# 26. Multi-tenancy

## Regra

Uma entidade de negócio nunca deve ser acessível sem contexto de organização.

Padrão:

```text
organization_id NOT NULL
```

em praticamente tudo.

---

## 26.1. Tenant resolution

Após login:

```text
User
 ↓
Memberships
 ↓
Active Organization
 ↓
Authorized queries
```

---

## 26.2. Banco

Se usar plataforma com RLS:

- policies por `organization_id`;
- membership ativa;
- service-role apenas no backend controlado.

Se não usar RLS:

- authorization obrigatória no application layer;
- repository/query layer tenant-aware;
- testes automáticos de isolamento.

Idealmente usar defesa em profundidade.

---

# 27. Segurança mínima

Desde V1:

- HTTPS;
- secrets em secret manager/env seguro;
- tenant isolation;
- RBAC;
- validation;
- rate limiting;
- CSRF strategy compatível com stack;
- upload validation;
- limite de tamanho;
- MIME validation;
- backups;
- logs;
- error monitoring;
- dependency scanning;
- audit para operações sensíveis;
- exclusão/arquivamento seguro;
- proteção de webhooks;
- assinatura/verificação de webhook;
- princípio de menor privilégio.

---

# 28. Soft delete vs hard delete

Não usar soft delete indiscriminadamente.

Sugestão:

### Archive

Para:

- customers;
- services;
- users/memberships;
- templates.

### Preserve

Para:

- quotes aprovados;
- work orders concluídas;
- receivables;
- payments;
- audit logs.

### Hard delete

Para:

- drafts sem valor histórico;
- conteúdo permitido por política de retenção;
- dados solicitados sob requisitos de privacidade quando aplicável.

Política final depende de LGPD e regras do negócio.

---

# 29. Identificadores

Internamente:

```text
UUID / UUIDv7 / equivalente
```

Externamente amigável:

```text
Quote #ORC-2026-0042
OS #OS-2026-0188
Pedido #PED-2026-0081
```

Não usar número sequencial público como primary key.

---

# 30. Timestamps

Guardar timestamps de forma consistente.

Preferência:

```text
UTC no banco
```

Renderizar no timezone da organização.

Campos comuns:

```text
created_at
updated_at
archived_at?
```

E timestamps de domínio explícitos:

```text
sent_at
approved_at
started_at
completed_at
paid_at
```

---

# 31. Indexes iniciais prováveis

Exemplos:

```text
(organization_id, created_at)
(organization_id, status)
(organization_id, customer_id)
(organization_id, due_at)
(organization_id, scheduled_start)
(organization_id, paid_at)
```

Unique:

```text
organization quote number
organization work_order number
provider + external webhook id
```

Não criar dezenas de índices sem query real.

---

# 32. Busca

MVP:

- busca textual básica;
- filtros;
- cliente;
- telefone;
- número da OS;
- status;
- data.

PostgreSQL full-text/trigram pode ser suficiente.

Search engine externo não é necessário inicialmente.

---

# 33. Background jobs

Casos:

- PDF;
- emails;
- reminders;
- recurrence;
- webhook retry;
- notificações;
- futura IA;
- processamento de imagens;
- analytics refresh.

Arquitetura conceitual:

```text
Application
   ↓
outbox/job
   ↓
worker
   ↓
external system
```

A tecnologia de fila permanece aberta.

---

# 34. PDFs

Casos:

- orçamento;
- OS;
- comprovante/recibo simples;
- relatório.

Gerar a partir de template versionado.

Dados críticos do documento devem ser snapshotados para impedir que alteração posterior de cadastro modifique historicamente um PDF já emitido.

---

# 35. Storage

Object storage para:

- fotos;
- anexos;
- logos;
- PDFs;
- referências têxteis.

Banco guarda apenas metadata e key.

Path lógico candidato:

```text
organization/{org_id}/work-orders/{work_order_id}/...
```

Nunca confiar apenas no path para autorização.

---

# 36. Stack candidata — apenas hipótese

## Opção pragmática

```text
TypeScript
Next.js
PostgreSQL
Managed Auth
Object Storage
Vercel/equivalente
Managed Postgres/Supabase/equivalente
```

Possíveis complementos:

```text
ORM/query builder
background jobs provider
error monitoring
email provider
payment adapter
WhatsApp adapter
AI provider
```

## Por que faz sentido

- time pequeno;
- velocidade;
- baixo DevOps;
- bom suporte a web/PWA;
- Postgres é adequado ao domínio transacional;
- facilidade de integrar serviços externos.

Nenhum item desta stack está congelado.

---

# 37. Monorepo candidato

```text
/
├── apps/
│   └── web/
├── packages/
│   ├── domain/
│   ├── database/
│   ├── ui/
│   ├── validation/
│   └── integrations/
├── docs/
│   ├── architecture/
│   ├── adr/
│   └── domain/
└── migrations/
```

Evitar criar muitos packages sem necessidade.

---

# 38. Estrutura por domínio candidata

```text
src/
├── modules/
│   ├── identity/
│   ├── organizations/
│   ├── customers/
│   ├── services/
│   ├── intake/
│   ├── quotes/
│   ├── work-orders/
│   ├── scheduling/
│   ├── finance/
│   ├── recurrence/
│   ├── analytics/
│   ├── notifications/
│   └── integrations/
```

Cada módulo:

```text
domain
application
infrastructure
ui/adapters
```

sem dogmatismo excessivo de Clean Architecture.

---

# 39. API / command model

Evitar CRUD cego para mudanças importantes.

Exemplo:

Em vez de:

```text
PATCH /work-orders/:id
{ "status": "COMPLETED" }
```

Preferir conceito:

```text
completeWorkOrder(id, payload)
```

porque conclusão pode exigir:

- validar estado;
- registrar timestamp;
- gerar event;
- criar follow-up;
- possivelmente criar recebível;
- atualizar analytics.

CRUD simples continua adequado para cadastros.

---

# 40. State machines

Formalizar estados antes de build.

## Quote

```text
DRAFT
  ↓
SENT
 ├─→ APPROVED
 ├─→ REJECTED
 ├─→ EXPIRED
 └─→ CANCELLED
```

## Work Order

```text
DRAFT
  ↓
SCHEDULED
  ↓
IN_PROGRESS
 ├─→ BLOCKED
 │     ↓
 │ IN_PROGRESS
 ↓
COMPLETED

qualquer estado permitido
→ CANCELLED
```

## Receivable

```text
OPEN
 ↓
PARTIALLY_PAID
 ↓
PAID

OPEN/PARTIAL
→ CANCELLED / WRITTEN_OFF
```

Transitions devem ser validadas no domínio/backend.

---

# 41. Invariants importantes

1. Entidade de tenant A nunca acessível por tenant B.
2. Quote aprovado não muda valor silenciosamente.
3. Work order concluída preserva histórico.
4. Pagamento não pode ser contado duas vezes.
5. Webhook precisa ser idempotente.
6. Soma de allocations deve ser consistente.
7. Dinheiro não usa float.
8. Usuário sem role financeira não acessa dados financeiros sensíveis.
9. IA não confirma ação crítica sem política explícita.
10. Anexos respeitam tenant e autorização.
11. Eventos críticos preservam timestamp e ator.
12. Estado inválido não pode ser alcançado por update genérico.

---

# 42. Testes arquiteturais prioritários

## Multi-tenancy

- user A não lê tenant B;
- user A não modifica tenant B;
- attachment não vaza;
- filtros não dependem do client.

## Financeiro

- pagamento parcial;
- dois pagamentos;
- duplicate webhook;
- refund;
- receivable cancelado;
- arredondamento;
- valores extremos razoáveis.

## State machines

- transições válidas;
- transições proibidas;
- concorrência simples.

## Authorization

- technician;
- admin;
- finance;
- owner.

## Integrations

- timeout;
- retry;
- duplicate event;
- invalid signature.

---

# 43. Observabilidade

V1 precisa ao menos:

- application errors;
- request failures;
- worker failures;
- webhook failures;
- DB health;
- deployment logs.

Posteriormente:

- business metrics;
- queue lag;
- payment reconciliation alerts;
- AI extraction quality.

---

# 44. Backups / recovery

Antes de clientes reais:

- backups automáticos do Postgres;
- política de retenção;
- restore testado;
- object storage durability;
- migration rollback/forward strategy.

Backup sem restore testado não é estratégia de recuperação.

---

# 45. Performance target inicial

Não otimizar para milhões de empresas.

O alvo inicial pode ser tranquilamente:

```text
dezenas → centenas de tenants
centenas → milhares de usuários
milhares → milhões de registros operacionais
```

PostgreSQL gerenciado é suficiente para esse estágio com schema e índices corretos.

Escalar somente com evidência.

---

# 46. Evolução por fases técnicas

## Phase 0 — Foundation

- repository;
- environments;
- CI;
- migrations;
- auth;
- organizations;
- memberships;
- tenancy;
- base security.

## Phase 1 — System of Record

- customers;
- services;
- quotes;
- work orders;
- scheduling;
- attachments;
- recurrence.

## Phase 2 — Financial Core

- receivables;
- payments;
- allocations;
- expenses;
- dashboards financeiros;
- payment provider adapter.

## Phase 3 — Analytics

- operational dashboards;
- finance;
- quote conversion;
- recurrence;
- textile queue/stages.

## Phase 4 — Automation

- notifications;
- reminders;
- WhatsApp links/integration;
- background jobs;
- outbox.

## Phase 5 — System of Intelligence

- external messages;
- AI extraction;
- drafts;
- human approval;
- copilots;
- analytics explanation.

## Phase 6 — Expansion

Somente com tração:

- NFS-e;
- richer integrations;
- advanced inventory;
- B2B network;
- marketplace;
- public opportunities.

---

# 47. O que NÃO congelar ainda

Não decidir definitivamente agora:

- Next.js vs alternativa;
- Supabase vs outro managed Postgres;
- ORM;
- queue provider;
- payment provider;
- WhatsApp BSP;
- AI provider;
- observability vendor;
- email vendor;
- storage vendor;
- exact deployment topology.

Esses pontos merecem ADRs comparativos.

---

# 48. ADRs que devem existir antes da implementação pesada

## ADR-001 — Runtime / framework web

Critérios:

- velocidade;
- PWA;
- auth;
- hosting;
- DX;
- deployment;
- custo.

## ADR-002 — Managed PostgreSQL / backend platform

Critérios:

- RLS;
- backups;
- storage;
- auth;
- local development;
- migrations;
- custo;
- lock-in.

## ADR-003 — Data access layer

Comparar:

- SQL direto;
- query builder;
- ORM.

## ADR-004 — Payment provider Brasil

Critérios:

- Pix;
- webhook;
- custo;
- split futuro?;
- checkout;
- boleto/cartão;
- documentação;
- estabilidade;
- KYC;
- suporte.

## ADR-005 — Background jobs

Critérios:

- retries;
- idempotência;
- observabilidade;
- scheduler;
- custo.

## ADR-006 — WhatsApp

Critérios:

- oficialidade;
- templates;
- webhooks;
- custo;
- número existente;
- UX de onboarding.

## ADR-007 — AI integration boundary

Critérios:

- structured output;
- cost;
- latency;
- privacy;
- fallback;
- approval model.

---

# 49. Perguntas arquiteturais ainda abertas

Estas perguntas devem ser respondidas durante o design final:

1. RLS será mecanismo primário ou defesa adicional?
2. Auth será terceirizado ou próprio?
3. Qual granularidade de roles é necessária no MVP?
4. Work order cria receivable automaticamente em qual momento?
5. Sinal/deposito entra antes da OS?
6. Como quote revisions serão tratadas?
7. Expense precisa de fornecedor estruturado na V1?
8. Precisamos de cash-flow projetado ou somente realizado + a receber?
9. Recurrence é regra simples ou entidade completa desde V1?
10. Textile steps serão template configurável?
11. Quais dados verticais merecem coluna tipada?
12. PDF precisa de aceite autenticado ou apenas registro simples?
13. Qual provider Pix fornece melhor equilíbrio local?
14. Qual volume de fotos por OS será permitido?
15. Precisamos de compressão de imagem?
16. Qual política de retenção de anexos?
17. O técnico poderá operar com conexão intermitente?
18. O dashboard será calculado realtime ou por read model?
19. Precisamos de trial/subscription billing já no MVP?
20. Qual estratégia de importação inicial de clientes?

---

# 50. Diagrama de domínio resumido

```text
Organization
 ├── Membership ── User
 ├── Customer
 │    ├── Contact
 │    └── Address
 │
 ├── Service
 │
 ├── ServiceRequest
 │      ↓
 ├── Quote
 │    └── QuoteItem
 │      ↓ approved
 ├── WorkOrder
 │    ├── WorkOrderItem
 │    ├── Assignment ── User
 │    ├── Step
 │    ├── ChecklistItem
 │    ├── Material
 │    └── Attachment
 │
 ├── Appointment
 │
 ├── Receivable
 │      ↑
 │  PaymentAllocation
 │      ↓
 ├── Payment
 │
 ├── Expense
 │
 ├── Recurrence
 │
 ├── DomainEvent
 ├── AuditLog
 └── OutboxEvent
```

Phase 2:

```text
ExternalMessage
      ↓
AIExtractionRun
      ↓
AIDraft
      ↓ human approval
ServiceRequest / Quote / WorkOrder
```

---

# 51. Fluxo end-to-end field service

```text
Customer
  ↓
Service Request
  ↓
Quote
  ↓
Approved
  ↓
Work Order
  ↓
Schedule + Assign
  ↓
Start
  ↓
Checklist + Photos + Materials
  ↓
Complete
  ↓
Receivable
  ↓
Payment
  ↓
Recurrence
  ↓
Analytics
```

---

# 52. Fluxo end-to-end têxtil

```text
Customer
  ↓
Request / Quote
  ↓
Approved
  ↓
Work Order
  ↓
Items + Quantity + Due Date
  ↓
Production Steps
  ↓
Assigned Workers
  ↓
Complete
  ↓
Delivery
  ↓
Receivable
  ↓
Payment
  ↓
History / Repeat Order
```

---

# 53. Fluxo financeiro

```text
Work/Quote
    ↓
Receivable
    ↓
Payment Request
    ↓
Provider
    ↓
Webhook
    ↓
Payment
    ↓
Allocation
    ↓
Balance
    ↓
Dashboard
```

---

# 54. Fluxo de IA futuro

```text
WhatsApp
    ↓
ExternalMessage
    ↓
LLM Structured Extraction
    ↓
Draft + Confidence
    ↓
Human Approval
    ↓
Domain Command
    ↓
Database
    ↓
Audit / Provenance
```

---

# 55. Recomendação de congelamento técnico

Ainda não congelar stack.

Primeiro congelar apenas estes cinco conceitos:

1. **modular monolith**;
2. **PostgreSQL como source of truth**;
3. **multi-tenancy por organization**;
4. **financeiro separado em receivable/payment/allocation**;
5. **AI draft → human approval → domain command**.

Esses cinco pontos são estruturais e têm alta probabilidade de permanecer corretos mesmo se a tecnologia mudar.

Depois, produzir ADRs e comparar implementações.

---

# 56. Próximos documentos recomendados

Ordem:

```text
00_BUSINESS_THESIS.md
        ✓

01_ARCHITECTURE_DOMAIN_PRE_SKETCH.md
        ← ESTE DOCUMENTO

02_DOMAIN_DATA_MODEL_DETAILED.md

03_FINANCIAL_PAYMENT_MODEL.md

04_ANALYTICS_METRICS_CONTRACT.md

05_ARCHITECTURE_ADRS.md

06_IMPLEMENTATION_PLAN.md
```

O `02` deve conter:

- tabelas;
- campos;
- constraints;
- foreign keys;
- enums;
- índices;
- cardinalidades;
- state machines;
- migrations iniciais.

O `03` deve ser auditado separadamente porque dinheiro é a parte mais sensível do domínio.

O `04` deve definir fórmulas para impedir métricas ambíguas.

O `05` escolhe a stack.

O `06` transforma tudo em milestones executáveis pelo Codex.

---

# 57. Veredito

A arquitetura inicial não deve tentar prever a empresa futura inteira.

Ela deve otimizar para este núcleo:

> **cliente → orçamento/pedido → execução → cobrança → recebimento → recorrência → analytics**

Field service e têxtil simples compartilham esse núcleo.

A melhor base provável é um **modular monolith transacional em PostgreSQL**, com integrações externas encapsuladas, domínio financeiro explícito, multi-tenancy rigorosa e uma futura camada de IA que produz drafts auditáveis.

Essa estrutura mantém o MVP pequeno, mas não bloqueia:

- WhatsApp automation;
- AI ingestion;
- analytics mais ricos;
- NFS-e;
- network B2B;
- marketplace;
- expansão regional.

**Status recomendado após este documento: ARCHITECTURE PRE-SKETCH — READY FOR ADR / DETAILED DATA MODEL.**
