# 02 — Detailed Domain/Data Model — jabotiOS

## Autoridade, escopo e convenções comuns

Versão 1, 14/09/2026. Normativo: `ARCHITECTURE_FREEZE_v1.md` (anexo `ARCHITECTURE_FREEZE_v1(2).md`), seguido por Candidate v1.1, Cross Audit v1, Patch Resolution Log e tese congelada. Referências são por arquivo e seção, sem nova pesquisa arquitetural. O pre-sketch é histórico e não adiciona requisitos. Stack preservada: monólito modular TypeScript/Next.js/Drizzle, PostgreSQL/Supabase e Vercel; um deploy. Este contrato não é código de aplicação nem Implementation Plan.

O catálogo abaixo é fechado para esta versão. Cada linha/entidade tem identidade UUID opaca. Todas são tenant-owned, inclusive infraestrutura por tenant; organization é sua própria raiz. AuthUser é identidade externa de Supabase Auth, não nova entidade/tabela de produto. Não há SaaS subscriptions, expenses, notifications, AI drafts, event store ou tabelas preventivas de PCP.

As seções comuns integram CADA entidade: não são defaults opcionais. Nomes de campo aqui são conceituais estáveis para o contrato 03. `?` significa opcional; os demais são obrigatórios. Campos comuns: id, organization_id, created_at, provenance_source, correlation_id, client_operation_id; entidades mutáveis também version e updated_at. provenance_source pertence a USER_ENTRY,IMPORT,PUBLIC_LINK,SYSTEM,PROVIDER. Audit captura ator; não se inventa user_id para SYSTEM.

Ownership de regras é o contexto indicado; ownership dos dados sempre organization_id. Parent FK obrigatório implica filho → exatamente 1 pai; FK opcional implica filho → 0..1 pai. Inverso é 0..N, salvo unique explícito e limites mínimos declarados. Toda referência de entidade é dentro do mesmo tenant; auth.users é exceção externa documentada. Trocar organization_id ou id nunca é permitido. Relações circulares de conversão são escritas atomicamente, com checks diferidos no commit; não são grafo genérico.

Idempotência universal: command_name + principal + client_operation_id + hash canônico de argumentos por organization; mismatch de hash falha, retry retorna resultado. Chaves de identidade comercial e PSP prevalecem mesmo com IDs de request diferentes. Queries não criam fatos. Mutations críticas + audit + command_receipt + outbox necessário têm commit único. Campos version são optimistic concurrency; comandos com expected_version antiga falham, sem sobrescrever mudança concorrente.

Retenção: registros usados por fatos são arquivados/anonimizados conforme policy, não cascade-deleted. Fatos financeiros, snapshots emitidos e chaves mínimas de dedupe não se apagam em CRUD. Histórico operacional concluído é preservado. DRAFT puramente local pode ser descartado somente onde DELETE foi concedido em 03. Purge/anonimização exigem policy aprovada, ausência de legal hold, motivo, audit e consideração de backups; prazo jurídico não é inventado. Raw provider é separado dos fatos e do dedupe. O gate de retenção pré-comercial do Freeze §11 continua exigido; não bloqueia planejamento de implementação.

Audit obrigatório por entidade: criação comercial/financeira, transição, alteração de autorização, identidade, conteúdo selado, ajuste, evidência, conversão, export sensível e purge. Inclui command, modo, ator real, target, before/after mínimo, reason quando excepcional, occurred_at, correlation e operation ID. Não serve como fonte numérica alternativa aos fatos tipados. audit_events e command_receipts não geram auditoria recursiva da própria inserção: a trilha é a do command raiz; outbox de efeito integra essa trilha.

Autorização: OWNER administra e opera; MANAGER opera CRM/comercial/execução/financeiro, sem secrets/ownership; WORKER somente operações atribuídas e DTO operacional mínimo. As famílias RLS em 03 concretizam isso sem adicionar roles de produto. SYSTEM é limitado por command/conta/claim confiáveis; PUBLIC_CAPABILITY só revisão/ação autorizada. Browser não consulta tabelas de negócio diretamente.

Imutabilidade: modo F = fatos append-only desde criação, com exceções de retenção explicitamente controladas; modo M = alteração somente por commands listados, invariants, version e auditoria. Identidade, lineage e snapshots selados nunca são reescritos por update genérico. Uma projeção de status pode mudar sem alterar o fato histórico.

## Identificação das fontes examinadas

Hierarquia conforme solicitação; SHA-256 identifica os bytes utilizados, sem alterar a autoridade por versão. Os demais contratos herdam esta identificação.

| Ordem | Fonte | SHA-256 |
|---|---|---|
| 1 | ARCHITECTURE_FREEZE_v1(2).md | f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3 |
| 2 | ARCHITECTURE_CANDIDATE_v1.1.md | 86fac117bed1fa21dab77b8d07570a0af524f2bedd419f62d9c694ba70dd8e18 |
| 3 | ARCHITECTURE_CROSS_AUDIT_v1.md | 7414b7f2105b472624904af2444b5d8a74b1981e6434e7bd0adf1df7701baa72 |
| 4 | PATCH_RESOLUTION_LOG.md | 9d658c15edbc88c0018d73f6326d3c44e30deeeeadb76dc120cdbca33df94624 |
| 5 | 02-TESE_CONGELADA_FIELD_SERVICE_TEXTIL_OS_APUCARANA.md | eab27cbd74389426a24dc0c742b4ba9166083537ca920ea3d0985a932b302340 |

## Catálogo de entidades

Total: 50 entidades persistentes; identity externa AuthUser excluída da contagem.

### E01 — organizations

| Aspecto | Contrato |
|---|---|
| Propósito | Raiz de tenant e configuração administrativa mínima |
| Ownership | Access; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | name, slug, timezone, currency, status, field_enabled, textile_enabled, plan_label, access_state, member_limit, object_quota_bytes + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | Raiz/identidade externa ou sem pai de negócio além da organization. |
| Identidades alternativas | UNIQUE(slug); CHECK(currency = BRL); CHECK(member_limit > 0 AND object_quota_bytes > 0) |
| Lifecycle/state | ACTIVE → SUSPENDED → ACTIVE; ACTIVE/SUSPENDED → CLOSED |
| Commands | CreateOrganization; UpdateOrganization; TransferOwnership; CloseOrganization; SetAdministrativeAccess |
| Queries | CurrentOrganization; MyOrganizations; OrganizationSettings |
| Invariants | Pelo menos um OWNER ativo, salvo CLOSED. USER OWNER não altera plan_label/access_state/limites administrativos: somente SYSTEM PLATFORM_ACCESS. Timezone IANA validado. Habilitar Field/Textile não duplica CRM. Sem subscription/billing automático. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família ORG de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E02 — memberships

| Aspecto | Contrato |
|---|---|
| Propósito | Vínculo de identidade autenticada com tenant e papel |
| Ownership | Access; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | user_id, role, status, display_name + campos comuns |
| Campos opcionais | activated_at, suspended_at |
| Relationships/cardinalidades | Raiz/identidade externa ou sem pai de negócio além da organization. |
| Identidades alternativas | UNIQUE(organization_id,user_id); CHECK(role IN OWNER,MANAGER,WORKER); CHECK(status IN ACTIVE,SUSPENDED,REVOKED) |
| Lifecycle/state | ACTIVE ↔ SUSPENDED; ACTIVE/SUSPENDED → REVOKED; reativação explícita |
| Commands | AcceptInvitation; ChangeMemberRole; SuspendMember; RevokeMember; TransferOwnership |
| Queries | MyMemberships; TeamRoster |
| Invariants | user_id referencia auth.users(id), identidade externa não tenant-owned. Last-owner guard sob lock de organization. Só OWNER gerencia equipe. Mudança de user_id/organization_id proibida. Assignment exige vínculo ativo no command. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família MEM de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E03 — invitations

| Aspecto | Contrato |
|---|---|
| Propósito | Convite único vinculado ao destinatário |
| Ownership | Access; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | recipient_email, role, token_hash, expires_at, status + campos comuns |
| Campos opcionais | recipient_user_id, accepted_membership_id, accepted_at, revoked_at |
| Relationships/cardinalidades | accepted_membership_id → memberships (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(token_hash); UNIQUE partial(organization_id,lower(recipient_email)) WHERE status=PENDING; CHECK(role IN MANAGER,WORKER); CHECK(status IN PENDING,ACCEPTED,REVOKED,EXPIRED) |
| Lifecycle/state | PENDING → ACCEPTED/REVOKED/EXPIRED |
| Commands | CreateInvitation; AcceptInvitation; RevokeInvitation |
| Queries | PendingInvitations; InspectInvitationAfterTokenVerification |
| Invariants | Convite não concede OWNER; transferência é command próprio. Destinatário precisa sessão verificada e email normalizado correspondente. Expiração é checada pelo relógio do banco mesmo se status ainda PENDING. Retry do aceite retorna membership; nunca reaplica role. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família INV de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E04 — customers

| Aspecto | Contrato |
|---|---|
| Propósito | Cliente comercial/devedor e histórico comum aos verticais |
| Ownership | CRM; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | display_name, kind, status + campos comuns |
| Campos opcionais | email, phone, document_number, anonymized_at |
| Relationships/cardinalidades | Raiz/identidade externa ou sem pai de negócio além da organization. |
| Identidades alternativas | CHECK(kind IN PERSON,BUSINESS); CHECK(status IN ACTIVE,ARCHIVED,ANONYMIZED) |
| Lifecycle/state | ACTIVE → ARCHIVED; ACTIVE/ARCHIVED → ANONYMIZED por retenção |
| Commands | CreateCustomer; UpdateCustomer; ArchiveCustomer; AnonymizeCustomer |
| Queries | CustomerSearch; CustomerHistory; AssignedCustomerContext |
| Invariants | Não deduplicar automaticamente por telefone/documento. Anonimização não remove fatos financeiros nem altera snapshot emitido fora de policy autorizada. WORKER recebe somente nome e contato operacional autorizado. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família CRM de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E05 — contacts

| Aspecto | Contrato |
|---|---|
| Propósito | Pessoa de contato de um cliente |
| Ownership | CRM; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | customer_id, name, operational_visible, status + campos comuns |
| Campos opcionais | email, phone |
| Relationships/cardinalidades | customer_id → customers (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(status IN ACTIVE,ARCHIVED); CHECK(email IS NOT NULL OR phone IS NOT NULL) |
| Lifecycle/state | ACTIVE → ARCHIVED |
| Commands | AddContact; UpdateContact; ArchiveContact |
| Queries | CustomerContacts; AssignedOperationalContacts |
| Invariants | Um contact pertence a exatamente um customer; não muda de customer após uso em trabalho. Visibilidade operacional explícita não concede acesso sem assignment. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família CRM de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E06 — service_locations

| Aspecto | Contrato |
|---|---|
| Propósito | Local de serviço pertencente ao cliente |
| Ownership | CRM; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | customer_id, label, address_line, city, region, status + campos comuns |
| Campos opcionais | postal_code, instructions |
| Relationships/cardinalidades | customer_id → customers (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(status IN ACTIVE,ARCHIVED) |
| Lifecycle/state | ACTIVE → ARCHIVED |
| Commands | AddServiceLocation; UpdateServiceLocation; ArchiveServiceLocation |
| Queries | CustomerLocations; AssignedLocation |
| Invariants | Job/visit preservam endereço apresentado na execução; editar cadastro não reescreve histórico. Local precisa pertencer ao customer do trabalho. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família CRM de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E07 — service_requests

| Aspecto | Contrato |
|---|---|
| Propósito | Demanda pré-venda, inclusive sem cliente ainda identificado |
| Ownership | Intake; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | description, source, status + campos comuns |
| Campos opcionais | customer_id, qualified_at, closed_at, converted_at, converted_series_id, converted_job_id, converted_order_id, recurrence_occurrence_id |
| Relationships/cardinalidades | customer_id → customers (0..1 pai; inverso 0..N salvo unique); converted_series_id → quote_series (0..1 pai; inverso 0..N salvo unique); converted_job_id → jobs (0..1 pai; inverso 0..N salvo unique); converted_order_id → production_orders (0..1 pai; inverso 0..N salvo unique); recurrence_occurrence_id → recurrence_occurrences (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(status IN OPEN,QUALIFIED,CONVERTED,CLOSED); UNIQUE partial(organization_id,recurrence_occurrence_id) WHERE recurrence_occurrence_id IS NOT NULL; CHECK(source IN PHONE,IN_PERSON,EMAIL,WHATSAPP_LINK,REFERRAL,MANUAL,RECURRENCE,IMPORT) |
| Lifecycle/state | OPEN → QUALIFIED → CONVERTED; OPEN/QUALIFIED → CLOSED |
| Commands | CreateServiceRequest; QualifyRequest; CloseRequest; ConvertRequest |
| Queries | OpenIntake; RequestConversion |
| Invariants | CONVERTED tem exatamente um destino entre série/job/order; demais estados nenhum destino. Uma demanda tem no máximo uma série comercial V1; complementar cria nova demanda/compromisso. Conversão sob lock do request retorna destino em retry. Customer obrigatório no destino comercial. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família SALES de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E08 — catalog_items

| Aspecto | Contrato |
|---|---|
| Propósito | Serviço ou material descritivo reutilizável, sem estoque |
| Ownership | Catalog; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | code, name, kind, unit, quantity_scale, currency, status, template_version, template_config + campos comuns |
| Campos opcionais | default_unit_price_minor |
| Relationships/cardinalidades | Raiz/identidade externa ou sem pai de negócio além da organization. |
| Identidades alternativas | UNIQUE(organization_id,code); CHECK(kind IN SERVICE,MATERIAL); CHECK(status IN ACTIVE,ARCHIVED) |
| Lifecycle/state | ACTIVE → ARCHIVED; edição incrementa template_version |
| Commands | CreateCatalogItem; UpdateCatalogItem; ArchiveCatalogItem |
| Queries | ActiveCatalog; CatalogTemplate |
| Invariants | Preço default não altera quote enviada. Configuração versionada pode conter checklist/sequência; instancia colunas/linhas tipadas. Sem price book, BOM ou estoque. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família SALES de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E09 — quote_series

| Aspecto | Contrato |
|---|---|
| Propósito | Identidade de oportunidade e linha de coordenação de revisões |
| Ownership | Quotes; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | customer_id, public_number + campos comuns |
| Campos opcionais | service_request_id, recurrence_occurrence_id |
| Relationships/cardinalidades | customer_id → customers (1 pai; inverso 0..N salvo unique); service_request_id → service_requests (0..1 pai; inverso 0..N salvo unique); recurrence_occurrence_id → recurrence_occurrences (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,public_number); UNIQUE partial(organization_id,service_request_id) WHERE service_request_id IS NOT NULL |
| Lifecycle/state | Aberta; resultado derivado das revisões/aceite |
| Commands | CreateQuoteSeries; CreateQuoteRevision |
| Queries | QuoteOpportunity; QuoteSeriesHistory |
| Invariants | Uma série tem 1..N revisões desde a criação atômica. Customer e lineage imutáveis após primeiro envio. Série é o lock de Send/Accept/Reject/Convert, não uma oportunidade por revisão. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família SALES de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E10 — quotes

| Aspecto | Contrato |
|---|---|
| Propósito | Uma revisão com conteúdo comercial reproduzível |
| Ownership | Quotes; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | series_id, revision_no, status, currency, total_minor, terms, customer_name_snapshot, template_version + campos comuns |
| Campos opcionais | supersedes_id, customer_document_snapshot, customer_address_snapshot, presented_snapshot, snapshot_sha256, sent_at, valid_until, rejected_at, cancelled_at, superseded_at |
| Relationships/cardinalidades | series_id → quote_series (1 pai; inverso 0..N salvo unique); supersedes_id → quotes (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,series_id,revision_no); UNIQUE(organization_id,series_id,id); CHECK(revision_no>0); CHECK(status IN DRAFT,SENT,ACCEPTED,REJECTED,SUPERSEDED,CANCELLED) |
| Lifecycle/state | DRAFT → SENT → ACCEPTED/REJECTED/SUPERSEDED/CANCELLED; EXPIRED derivado |
| Commands | EditDraftQuote; SendQuote; RejectQuote; CancelQuote; AcceptQuote |
| Queries | PresentedQuote; EligibleRevision; QuotePDF |
| Invariants | Envio sela termos/identidade/itens/total/template/snapshot e exige ≥1 item. accepted é projeção do aceite. Nova revisão enviada invalida anteriores ainda elegíveis. Uma série aceita não recebe novo envio. PDF usa exatamente snapshot selado; associação PDF posterior é append-only. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família QUOTE de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E11 — quote_items

| Aspecto | Contrato |
|---|---|
| Propósito | Linha tipada e snapshot de preço/quantidade de revisão |
| Ownership | Quotes; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | quote_id, position, description, unit, quantity_scale, quantity, unit_price_minor, discount_minor, line_total_minor, currency + campos comuns |
| Campos opcionais | catalog_item_id |
| Relationships/cardinalidades | quote_id → quotes (1 pai; inverso 0..N salvo unique); catalog_item_id → catalog_items (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,quote_id,position); CHECK(position>0 AND quantity>0); CHECK(discount_minor>=0 AND line_total_minor>=0) |
| Lifecycle/state | Editável somente com quote DRAFT; selado no envio |
| Commands | AddQuoteItem; EditQuoteItem; RemoveDraftQuoteItem |
| Queries | QuoteLines |
| Invariants | line_total=round_half_up(quantity×unit_price_minor)−discount_minor; desconto ≤ subtotal. Soma das linhas é quote.total_minor. Não há imposto/frete implícito: serviço explícito em linha. Currency igual à revisão. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família QUOTE de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E12 — quote_acceptances

| Aspecto | Contrato |
|---|---|
| Propósito | Aceite único do conteúdo apresentado e conversão exclusiva |
| Ownership | Quotes; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | series_id, quote_id, accepted_at, channel, acceptor_name, snapshot_sha256, presented_snapshot + campos comuns |
| Campos opcionais | acceptor_reference, converted_job_id, converted_order_id, converted_at |
| Relationships/cardinalidades | series_id → quote_series (1 pai; inverso 0..N salvo unique); quote_id → quotes (1 pai; inverso 0..N salvo unique); converted_job_id → jobs (0..1 pai; inverso 0..N salvo unique); converted_order_id → production_orders (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,series_id); UNIQUE(organization_id,quote_id); CHECK(channel IN MANUAL,PUBLIC_LINK) |
| Lifecycle/state | Aceite permanente; não convertido → um destino |
| Commands | AcceptQuote; ConvertAcceptedQuote |
| Queries | AcceptanceEvidence; AcceptedExecution |
| Invariants | Aceitar sob lock da série, now<valid_until, última revisão SENT, hash igual ao selado. Campos de aceite imutáveis; somente destino pode ser preenchido uma vez. Destinos Field XOR Textile; retry mesmo com command key diferente retorna o existente. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família ACCEPT de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E13 — jobs

| Aspecto | Contrato |
|---|---|
| Propósito | Compromisso de execução de serviço, separado de agenda e dívida |
| Ownership | Field; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | customer_id, public_number, title, description, status, evidence_required_count + campos comuns |
| Campos opcionais | service_location_id, address_snapshot, source_request_id, recurrence_occurrence_id, previous_job_id, return_reason, ready_at, started_at, completed_at, cancelled_at, delivery_acknowledged_at, delivery_note, no_visit_exception_reason |
| Relationships/cardinalidades | customer_id → customers (1 pai; inverso 0..N salvo unique); service_location_id → service_locations (0..1 pai; inverso 0..N salvo unique); source_request_id → service_requests (0..1 pai; inverso 0..N salvo unique); recurrence_occurrence_id → recurrence_occurrences (0..1 pai; inverso 0..N salvo unique); previous_job_id → jobs (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,public_number); CHECK(status IN DRAFT,READY,IN_PROGRESS,ON_HOLD,COMPLETED,CANCELLED); CHECK(evidence_required_count>=0) |
| Lifecycle/state | DRAFT → READY → IN_PROGRESS → COMPLETED; READY/IN_PROGRESS → ON_HOLD → IN_PROGRESS; não concluído → CANCELLED |
| Commands | CreateJob; PrepareJob; StartJob; HoldJob; CompleteJob; CancelJob; CreateReturnJob |
| Queries | AssignedJobs; JobDetail; OpenJobs; JobHistory |
| Invariants | Completar exige entrega reconhecida, ao menos uma visita COMPLETED ou exceção sem visita auditada, todas visitas encerradas e checklist/evidência satisfeitos. Sem visita física: exceção explícita autoriza Start/Complete; nunca conclusão por vacuidade. COMPLETED não reabre; retorno cria novo job sem recebível automático. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIELD de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E14 — visits

| Aspecto | Contrato |
|---|---|
| Propósito | Unidade agendável e executável de ida ao cliente |
| Ownership | Field; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | job_id, kind, status, scheduled_start, scheduled_end, reschedule_count, address_snapshot + campos comuns |
| Campos opcionais | started_at, completed_at, closed_at, outcome_note, operational_note |
| Relationships/cardinalidades | job_id → jobs (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,job_id,id); CHECK(kind IN FIRST,RETURN); CHECK(status IN SCHEDULED,IN_PROGRESS,COMPLETED,CANCELLED,NO_SHOW); CHECK(scheduled_end>scheduled_start); CHECK(reschedule_count>=0) |
| Lifecycle/state | SCHEDULED → IN_PROGRESS → COMPLETED; SCHEDULED → CANCELLED/NO_SHOW |
| Commands | ScheduleVisit; RescheduleVisit; StartVisit; CompleteVisit; MarkNoShow; CancelVisit |
| Queries | Calendar; AssignedVisits; VisitHistory |
| Invariants | NO_SHOW não representa entrega. Kind não muda após início; primeira visita operacional do job FIRST; substituta de visita cancelada/no-show sem serviço também FIRST. Depois de serviço realizado, RETURN. Reagendar só SCHEDULED; audit guarda janelas anteriores. Não existe estado financeiro. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIELD de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E15 — job_assignments

| Aspecto | Contrato |
|---|---|
| Propósito | Equipe operacional atribuída ao job |
| Ownership | Field; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | job_id, membership_id, assigned_at + campos comuns |
| Campos opcionais | revoked_at |
| Relationships/cardinalidades | job_id → jobs (1 pai; inverso 0..N salvo unique); membership_id → memberships (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE partial(organization_id,job_id,membership_id) WHERE revoked_at IS NULL |
| Lifecycle/state | Ativo → revogado; nova atribuição cria linha |
| Commands | AssignJob; RevokeJobAssignment |
| Queries | JobTeam; MyJobAssignments |
| Invariants | OWNER/MANAGER gerencia; WORKER não autoatribui. Revogação retira acesso em novas transactions e URLs futuras. Uma membership pode ter N assignments. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família ASSIGN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E16 — visit_assignments

| Aspecto | Contrato |
|---|---|
| Propósito | Atribuição explícita a uma visita |
| Ownership | Field; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | visit_id, membership_id, assigned_at + campos comuns |
| Campos opcionais | revoked_at |
| Relationships/cardinalidades | visit_id → visits (1 pai; inverso 0..N salvo unique); membership_id → memberships (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE partial(organization_id,visit_id,membership_id) WHERE revoked_at IS NULL |
| Lifecycle/state | Ativo → revogado |
| Commands | AssignVisit; RevokeVisitAssignment |
| Queries | VisitTeam; MyVisitAssignments |
| Invariants | Job assignment permite contexto e todas visitas daquele job; visit assignment isolado permite só visita e contexto mínimo do job. Não cria job assignment silencioso. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família ASSIGN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E17 — checklist_items

| Aspecto | Contrato |
|---|---|
| Propósito | Item instanciado de checklist histórico do job, opcionalmente da visita |
| Ownership | Field; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | job_id, position, label, required, template_version, done + campos comuns |
| Campos opcionais | visit_id, done_at, done_membership_id, note |
| Relationships/cardinalidades | job_id → jobs (1 pai; inverso 0..N salvo unique); visit_id → visits (0..1 pai; inverso 0..N salvo unique); done_membership_id → memberships (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,job_id,position); CHECK(position>0); CHECK(done = (done_at IS NOT NULL)) |
| Lifecycle/state | Pendente ↔ feito antes da conclusão; definição selada ao READY |
| Commands | InstantiateChecklist; CompleteChecklistItem; UndoChecklistItem |
| Queries | JobChecklist; VisitChecklist |
| Invariants | Visit opcional precisa pertencer ao mesmo job. Mudança de template não altera linhas instanciadas. WORKER só marca itens dentro do seu assignment; não altera required/label. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIELD de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E18 — material_usages

| Aspecto | Contrato |
|---|---|
| Propósito | Apontamento de material consumido sem estoque ou AP |
| Ownership | Field; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | job_id, description, unit, quantity_scale, quantity, used_at, currency + campos comuns |
| Campos opcionais | visit_id, catalog_item_id, cost_minor, voided_at, void_reason |
| Relationships/cardinalidades | job_id → jobs (1 pai; inverso 0..N salvo unique); visit_id → visits (0..1 pai; inverso 0..N salvo unique); catalog_item_id → catalog_items (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(quantity>0); CHECK(cost_minor IS NULL OR cost_minor>=0) |
| Lifecycle/state | Registrado → anulado com motivo; correção cria novo apontamento |
| Commands | RecordMaterialUsage; VoidMaterialUsage |
| Queries | JobMaterials; AssignedMaterials |
| Invariants | Não gera estoque, payable ou custo contábil. WORKER não lê nem escreve cost_minor. Conteúdo imutável após registro; anulação auditada não apaga. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIELD de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E19 — production_orders

| Aspecto | Contrato |
|---|---|
| Propósito | Pedido de execução linear simples |
| Ownership | Textile; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | customer_id, public_number, title, status, due_date, template_version + campos comuns |
| Campos opcionais | source_request_id, recurrence_occurrence_id, ready_at, started_at, ready_for_delivery_at, delivered_at, cancelled_at |
| Relationships/cardinalidades | customer_id → customers (1 pai; inverso 0..N salvo unique); source_request_id → service_requests (0..1 pai; inverso 0..N salvo unique); recurrence_occurrence_id → recurrence_occurrences (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,public_number); CHECK(status IN DRAFT,READY,IN_PROGRESS,ON_HOLD,READY_FOR_DELIVERY,DELIVERED,CANCELLED) |
| Lifecycle/state | DRAFT → READY → IN_PROGRESS → READY_FOR_DELIVERY → DELIVERED; pausa ON_HOLD; não entregue → CANCELLED |
| Commands | CreateProductionOrder; ReleaseProductionOrder; StartProductionOrder; HoldProductionOrder; MarkReadyForDelivery; DeliverOrder; CancelProductionOrder |
| Queries | ProductionBoard; AssignedOperations; OrderProgress |
| Invariants | Criar com ≥1 item e ≥1 operação na mesma transaction. Ao READY sela item/unidade/quantidade/roteiro/prazo; redução de escopo usa evento. DELIVERED exige entrega de todos itens acordados. Cancelar não altera Finance. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família TEXTILE de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E20 — production_items

| Aspecto | Contrato |
|---|---|
| Propósito | Item/modelo e unidade de conservação da ordem |
| Ownership | Textile; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | order_id, position, description, unit, quantity_scale, planned_quantity + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | order_id → production_orders (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,order_id,position); UNIQUE(organization_id,order_id,id); CHECK(position>0 AND planned_quantity>0) |
| Lifecycle/state | Editável em DRAFT; selado no READY |
| Commands | AddProductionItem; EditDraftProductionItem; ReduceProductionScope |
| Queries | ItemBalances |
| Invariants | UI pode ocultar item único. Não misturar itens/unidades em saldo. Todos itens percorrem roteiro da order V1; não existe matriz de routing por item. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família TEXTILE de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E21 — production_operations

| Aspecto | Contrato |
|---|---|
| Propósito | Etapa linear com responsável interno |
| Ownership | Textile; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | order_id, sequence_no, name, required, status + campos comuns |
| Campos opcionais | responsible_membership_id, external_executor_label, started_at, completed_at, skipped_at, skip_reason, skip_effect |
| Relationships/cardinalidades | order_id → production_orders (1 pai; inverso 0..N salvo unique); responsible_membership_id → memberships (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,order_id,sequence_no); UNIQUE(organization_id,order_id,id); CHECK(sequence_no>0); CHECK(status IN PENDING,IN_PROGRESS,COMPLETED,SKIPPED) |
| Lifecycle/state | PENDING → IN_PROGRESS → COMPLETED; PENDING → SKIPPED por override |
| Commands | AssignOperation; StartOperation; RecordQuantity; CompleteOperation; SkipOperation |
| Queries | OperationQueue; OperationBalance; ExternalExecutionFollowup |
| Invariants | Responsável ativo obrigatório ao iniciar. Etapa anterior encerra antes da seguinte, sem transferência parcial. Skip OWNER/MANAGER com efeito BYPASS_NO_OUTPUT: não cria good; passa disponibilidade anterior e seleciona última etapa não pulada; todas puladas não produzem saldo. Terceirizado é texto + responsável interno, sem fornecedor/AP. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família TEXTILE de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E22 — production_quantity_events

| Aspecto | Contrato |
|---|---|
| Propósito | Fato positivo imutável de produção, correção e entrega por item/operação |
| Ownership | Textile; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | order_id, item_id, operation_id, unit, kind, quantity, occurred_at + campos comuns |
| Campos opcionais | original_event_id, reason |
| Relationships/cardinalidades | order_id → production_orders (1 pai; inverso 0..N salvo unique); item_id → production_items (1 pai; inverso 0..N salvo unique); operation_id → production_operations (1 pai; inverso 0..N salvo unique); original_event_id → production_quantity_events (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(quantity>0); CHECK(kind IN GOOD,LOSS,REWORK_OPEN,REWORK_PASS,REWORK_RESOLVE,FINAL_LOSS,DELIVERY,SCOPE_REDUCTION,COMPENSATION) |
| Lifecycle/state | Append-only; compensação referencia original |
| Commands | RecordGood; RecordLoss; OpenRework; RecordReworkPass; ResolveRework; RecordFinalLoss; RecordDelivery; ReduceScope; CompensateQuantity |
| Queries | ItemOperationBalances; ReadyByItem; DeliveryHistory |
| Invariants | COMPENSATION referencia evento não compensatório e ≤ saldo corrigível. Item/operação mesma order/unidade. REWORK_PASS mede esforço; RESOLVE move pendente para good sem GOOD duplicado. DELIVERY/FINAL_LOSS pertencem à última operação aplicável. Correção não pode invalidar downstream já consumido/entregue. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família QEVENT de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E23 — receivables

| Aspecto | Contrato |
|---|---|
| Propósito | Obrigação emitida, sem dependência de PSP |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | customer_id, public_number, currency, principal_minor, issued_at, due_date, description, customer_name_snapshot, origin_kind, origin_key, installment_no + campos comuns |
| Campos opcionais | customer_document_snapshot, source_quote_id, source_job_id, source_order_id, recurrence_occurrence_id |
| Relationships/cardinalidades | customer_id → customers (1 pai; inverso 0..N salvo unique); source_quote_id → quotes (0..1 pai; inverso 0..N salvo unique); source_job_id → jobs (0..1 pai; inverso 0..N salvo unique); source_order_id → production_orders (0..1 pai; inverso 0..N salvo unique); recurrence_occurrence_id → recurrence_occurrences (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,public_number); UNIQUE(organization_id,origin_kind,origin_key,installment_no); UNIQUE(organization_id,id,currency); CHECK(principal_minor>0 AND installment_no>0); CHECK(origin_kind IN MANUAL,QUOTE,JOB,PRODUCTION_ORDER) |
| Lifecycle/state | OPEN/PARTIALLY_PAID/PAID/WRITTEN_OFF/CANCELLED derivados; OVERDUE derivado separado |
| Commands | IssueReceivable; AllocatePayment; WriteOffReceivable; AdjustReceivable; CancelReceivable |
| Queries | ReceivableBalance; CustomerOutstanding; OverdueReceivables |
| Invariants | Emissão sela principal/moeda/customer/origem/vencimento. Origem quote/job/order deve corresponder ao discriminador; MANUAL tem todos null e origin_key id opaco de comando comercial. V1 não altera vencimento emitido nem cria juros automáticos. Lineage é snapshot validado na emissão. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E24 — payment_attempts

| Aspecto | Contrato |
|---|---|
| Propósito | Instrumento externo para um recebível quando PSP habilitado |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | receivable_id, integration_account_id, currency, requested_minor, method, status, provider_idempotency_key + campos comuns |
| Campos opcionais | expires_at, external_resource_id |
| Relationships/cardinalidades | receivable_id → receivables (1 pai; inverso 0..N salvo unique); integration_account_id → integration_accounts (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,integration_account_id,provider_idempotency_key); CHECK(requested_minor>0); CHECK(status IN CREATED,PENDING,SUCCEEDED,FAILED,EXPIRED,CANCELLED); CHECK(method IN PIX,CASH,TRANSFER,BOLETO,CARD,OTHER) |
| Lifecycle/state | CREATED → PENDING → SUCCEEDED/FAILED/EXPIRED/CANCELLED; evidência tardia confirmada pode projetar SUCCEEDED |
| Commands | CreatePaymentAttempt; CancelPaymentAttempt; ReconcileAttempt |
| Queries | AttemptHistory; PendingAttempts |
| Invariants | Nunca compõe received. Expiração não impede recebimento tardio. Chamadas PSP via outbox; criar attempt não promete execução externa. Campos originais selados; status é projeção evidenciada. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E25 — payments

| Aspecto | Contrato |
|---|---|
| Propósito | Registro de um recebimento econômico canônico |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | customer_id, currency, gross_minor, confirmed_at, source, method, payer_name_snapshot + campos comuns |
| Campos opcionais | attempt_id, manual_reference |
| Relationships/cardinalidades | customer_id → customers (1 pai; inverso 0..N salvo unique); attempt_id → payment_attempts (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,id,currency); CHECK(gross_minor>0); CHECK(source IN MANUAL,PSP); CHECK(method IN PIX,CASH,TRANSFER,BOLETO,CARD,OTHER) |
| Lifecycle/state | CONFIRMED/PARTIALLY_REVERSED/REVERSED derivados; registro invalidado por correção não é payment canônico |
| Commands | RecordManualPayment; ConfirmExternalPayment; ReconcilePayment; ReversePayment; RestorePayment; CorrectPaymentRecord |
| Queries | CanonicalPayments; PaymentBalance; UnallocatedPayments |
| Invariants | Bruto confirmado, pagador, data e moeda imutáveis. Identidade PSP mora em external_references tipada. Observação adiciona fee/settlement/disputa sem reescrever dinheiro. Sem eliminar histórico; correção de duplicata é fato explícito e não refund. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E26 — payment_allocations

| Aspecto | Contrato |
|---|---|
| Propósito | Aplicação positiva de principal do payment à dívida |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | payment_id, receivable_id, currency, amount_minor, effective_at + campos comuns |
| Campos opcionais | third_party_reason, correction_id |
| Relationships/cardinalidades | payment_id → payments (1 pai; inverso 0..N salvo unique); receivable_id → receivables (1 pai; inverso 0..N salvo unique); correction_id → financial_corrections (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,payment_id,id,currency); CHECK(amount_minor>0) |
| Lifecycle/state | Append-only; saldo líquido reduzido por allocation_reversals |
| Commands | AllocatePayment; CorrectAllocation |
| Queries | PaymentAllocations; ReceivableAllocations |
| Invariants | Mesmo tenant/moeda, amount≤U e ≤O. Customer igual por default; terceiro só OWNER/MANAGER com motivo explícito e auditoria. N:N sem unique payment/receivable: várias parcelas são legítimas. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E27 — payment_reversals

| Aspecto | Contrato |
|---|---|
| Propósito | Redução efetiva de principal por refund/chargeback |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | payment_id, currency, amount_minor, kind, effective_at, evidence_reference + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | payment_id → payments (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,payment_id,id,currency); CHECK(amount_minor>0); CHECK(kind IN REFUND,CHARGEBACK,PRINCIPAL_REVERSAL) |
| Lifecycle/state | Append-only efetivo; restoration pode reduzir saldo revertido |
| Commands | RecordEffectiveReversal |
| Queries | EffectiveReversals; ReversalRestorableBalance |
| Invariants | Intenção/disputa pendente não entra aqui. r≤G−R; allocation reversals atômicos respeitam x congelado. Referência do efeito externo deduplica recurso, não apenas webhook. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E28 — allocation_reversals

| Aspecto | Contrato |
|---|---|
| Propósito | Retirada imutável de allocation, com causa de dinheiro ou de correção |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | payment_id, allocation_id, currency, amount_minor, effective_at + campos comuns |
| Campos opcionais | payment_reversal_id, correction_id |
| Relationships/cardinalidades | payment_id → payments (1 pai; inverso 0..N salvo unique); allocation_id → payment_allocations (1 pai; inverso 0..N salvo unique); payment_reversal_id → payment_reversals (0..1 pai; inverso 0..N salvo unique); correction_id → financial_corrections (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(amount_minor>0); CHECK(num_nonnulls(payment_reversal_id,correction_id)=1) |
| Lifecycle/state | Append-only; nunca restaura allocation antiga |
| Commands | RecordEffectiveReversal; CorrectAllocation; CorrectDuplicatePayment |
| Queries | AllocationRemainingAmount; ReversalAllocationEffects |
| Invariants | Subtipo MONEY quando reversal_id presente; subtipo RECORD_CORRECTION quando correction_id presente. Somente MONEY está sujeito ao teto r de reversal. Ambos ≤ saldo da allocation e entram em A. Correção é command/fato distinto, não cria payment_reversal fictício. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E29 — payment_restorations

| Aspecto | Contrato |
|---|---|
| Propósito | Restauração referenciada de principal efetivamente revertido |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | payment_id, payment_reversal_id, currency, amount_minor, effective_at, evidence_reference + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | payment_id → payments (1 pai; inverso 0..N salvo unique); payment_reversal_id → payment_reversals (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(amount_minor>0) |
| Lifecycle/state | Append-only |
| Commands | RestorePayment |
| Queries | Restorations; ReversalRemainingBalance |
| Invariants | Total restaurado por reversal ≤ valor original revertido. Reduz R, não aumenta G e não ressuscita allocation: U aumenta; nova allocation explícita pode reaplicar principal à dívida aberta. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E30 — financial_corrections

| Aspecto | Contrato |
|---|---|
| Propósito | Correção de registro/alocação sem movimentação real de dinheiro |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | kind, payment_id, currency, amount_minor, effective_at, reason, evidence_reference + campos comuns |
| Campos opcionais | canonical_payment_id |
| Relationships/cardinalidades | payment_id → payments (1 pai; inverso 0..N salvo unique); canonical_payment_id → payments (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(kind IN REALLOCATE,RELEASE_ALLOCATION,VOID_DUPLICATE); CHECK(amount_minor>0); UNIQUE partial(organization_id,payment_id) WHERE kind=VOID_DUPLICATE |
| Lifecycle/state | Append-only |
| Commands | CorrectAllocation; ReleaseAllocation; VoidDuplicatePayment |
| Queries | CorrectionHistory; CanonicalPaymentResolution |
| Invariants | REALLOCATE remove x e aplica x ao(s) destino(s) na mesma transaction; RELEASE só libera U. VOID_DUPLICATE referencia registro canônico distinto, exige R=0 no registro errado e prova de duplicidade; libera toda A, neutraliza bruto daquele registro em G e received. Não é refund. Ajuste monetário arbitrário não definido é proibido. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E31 — receivable_adjustments

| Aspecto | Contrato |
|---|---|
| Propósito | Write-off e ajuste comercial auditáveis da obrigação |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | receivable_id, currency, kind, amount_minor, effective_at, reason, evidence_reference + campos comuns |
| Campos opcionais | original_adjustment_id |
| Relationships/cardinalidades | receivable_id → receivables (1 pai; inverso 0..N salvo unique); original_adjustment_id → receivable_adjustments (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(amount_minor>0); CHECK(kind IN DEBIT,CREDIT,CANCEL,WRITE_OFF,ADJUSTMENT_REVERSAL) |
| Lifecycle/state | Append-only; reversão referenciada preserva original |
| Commands | DebitAdjustment; CreditAdjustment; CancelReceivable; WriteOffReceivable; ReverseAdjustment |
| Queries | CommercialAdjustmentHistory; WriteOffBalance |
| Invariants | Crédito/write-off/cancel≤O após desallocation explícita quando preciso. CANCEL reduz todo saldo exigível atual. ADJUSTMENT_REVERSAL tem mesmo recebível/moeda e ≤ saldo não revertido do original; reverte sinal na fórmula original. Não é recebido nem chama PSP. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E32 — payment_observations

| Aspecto | Contrato |
|---|---|
| Propósito | Evidência de disponibilidade, fee e disputa sem confundir principal |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | payment_id, kind, observed_at, effective_at, evidence_reference + campos comuns |
| Campos opcionais | integration_account_id, fee_minor, available_at, dispute_reference, supersedes_id |
| Relationships/cardinalidades | payment_id → payments (1 pai; inverso 0..N salvo unique); integration_account_id → integration_accounts (0..1 pai; inverso 0..N salvo unique); supersedes_id → payment_observations (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(kind IN SETTLEMENT,FEE_KNOWN,DISPUTE_OPEN,DISPUTE_CLOSED,CONFIRMATION_EVIDENCE); CHECK(fee_minor IS NULL OR fee_minor>=0); UNIQUE(organization_id,payment_id,kind,evidence_reference) |
| Lifecycle/state | Append-only; supersedes explícito substitui evidência, não dinheiro |
| Commands | ObserveSettlement; ObserveFee; ObserveDispute; AttachConfirmationEvidence |
| Queries | KnownFee; SettlementEvidence; OpenDisputes |
| Invariants | FEE_KNOWN guarda valor cumulativo conhecido, inclusive zero confirmado. Uma cadeia por payment/grupo; grupo DISPUTE reúne OPEN/CLOSED por dispute_reference, demais usam kind; atualizar exige lock payment e supersedes cabeça. Settlement não cria segundo payment. Provider status bruto não é enum do domínio. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E33 — reconciliation_cases

| Aspecto | Contrato |
|---|---|
| Propósito | Pendência de identidade/evidência PSP, sem dinheiro em duplicidade |
| Ownership | Finance; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | integration_account_id, external_resource_id, status, reason_code, evidence_summary + campos comuns |
| Campos opcionais | candidate_payment_id, resolved_payment_id, resolved_at, resolution_note |
| Relationships/cardinalidades | integration_account_id → integration_accounts (1 pai; inverso 0..N salvo unique); candidate_payment_id → payments (0..1 pai; inverso 0..N salvo unique); resolved_payment_id → payments (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,integration_account_id,external_resource_id); CHECK(status IN PENDING,LINKED,DISTINCT,REJECTED) |
| Lifecycle/state | PENDING → LINKED/DISTINCT/REJECTED |
| Commands | OpenReconciliationCase; LinkVerifiedPayment; ConfirmDistinctPayment; RejectInvalidEvidence |
| Queries | PendingReconciliation; ReconciliationHistory |
| Invariants | Heurística customer/valor/data abre caso, não funde nem cria recebido. LINKED exige prova e liga external_reference ao mesmo manual; DISTINCT cria payment só após evidência de dinheiro distinto. Provider/account mismatch bloqueia. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família FIN de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E34 — recurrence_rules

| Aspecto | Contrato |
|---|---|
| Propósito | Intervalo simples em calendário civil |
| Ownership | Recurrence; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | customer_id, description, interval_unit, interval_count, anchor_date, timezone, status, revision_no, effective_from + campos comuns |
| Campos opcionais | service_location_id, catalog_item_id, generated_through |
| Relationships/cardinalidades | customer_id → customers (1 pai; inverso 0..N salvo unique); service_location_id → service_locations (0..1 pai; inverso 0..N salvo unique); catalog_item_id → catalog_items (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(interval_unit IN DAY,WEEK,MONTH); CHECK(interval_count>0); CHECK(status IN ACTIVE,DISABLED) |
| Lifecycle/state | ACTIVE ↔ DISABLED; edição prospectiva incrementa revisão |
| Commands | CreateRecurrenceRule; EditFutureRecurrenceRule; DisableRecurrenceRule; GenerateOccurrences |
| Queries | RecurrenceRules; UpcomingNominalDates |
| Invariants | Sem RRULE/assinatura. MONTH usa dia âncora com clamp no último dia do mês sem drift; WEEK=7 dias civis. Edição não muda ocorrências persistidas; timezone snapshot próprio. Cursor de geração avança mesmo quando identity já existe. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família SALES de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E35 — recurrence_occurrences

| Aspecto | Contrato |
|---|---|
| Propósito | Uma oportunidade nominal durável |
| Ownership | Recurrence; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | rule_id, rule_revision_no, customer_id, nominal_due_date, timezone, description_snapshot, status + campos comuns |
| Campos opcionais | snoozed_until, converted_at, dismissed_at, dismiss_reason, converted_request_id, converted_job_id, converted_order_id |
| Relationships/cardinalidades | rule_id → recurrence_rules (1 pai; inverso 0..N salvo unique); customer_id → customers (1 pai; inverso 0..N salvo unique); converted_request_id → service_requests (0..1 pai; inverso 0..N salvo unique); converted_job_id → jobs (0..1 pai; inverso 0..N salvo unique); converted_order_id → production_orders (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,rule_id,nominal_due_date); CHECK(status IN DUE,SNOOZED,CONVERTED,DISMISSED) |
| Lifecycle/state | DUE → SNOOZED → DUE; DUE/SNOOZED → CONVERTED/DISMISSED |
| Commands | SnoozeOccurrence; ConvertOccurrence; DismissOccurrence |
| Queries | DueRecurrences; OccurrenceLineage |
| Invariants | Data nominal imutável. CONVERTED tem exatamente um destino e timestamp; retry retorna existente sob lock. Destino request permite orçamento subsequente; propagação preserva um único occurrence_id até receivable. Disable rule preserva pendentes. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família SALES de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E36 — stored_objects

| Aspecto | Contrato |
|---|---|
| Propósito | Reserva e metadata de objeto privado selado |
| Ownership | Files; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | provider_key, bucket, object_key, declared_mime, reserved_bytes, status, intended_use, visibility, expires_at, retention_policy_id, legal_hold + campos comuns |
| Campos opcionais | detected_mime, actual_bytes, checksum_sha256, uploader_membership_id, ready_at, deleted_at, replacement_of_id, retain_until |
| Relationships/cardinalidades | uploader_membership_id → memberships (0..1 pai; inverso 0..N salvo unique); replacement_of_id → stored_objects (0..1 pai; inverso 0..N salvo unique); retention_policy_id → retention_policies (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(provider_key,bucket,object_key); CHECK(reserved_bytes>0); CHECK(status IN PENDING,READY,REJECTED,DELETED); CHECK(visibility IN MANAGEMENT,ASSIGNED_OPERATIONAL,PRESENTED_QUOTE); CHECK(intended_use IN QUOTE_PDF,JOB_PDF,PAYMENT_RECEIPT,OPERATIONAL_EVIDENCE,TEXTILE_REFERENCE) |
| Lifecycle/state | PENDING → READY/REJECTED/DELETED; READY/REJECTED → DELETED por retenção |
| Commands | ReserveUpload; FinalizeUpload; RejectUpload; ReplaceObject; PurgeObject |
| Queries | AuthorizedDownload; ObjectMetadata; OrphanReservations |
| Invariants | READY exige bytes/tipo/hash validados e associação explícita única. Byte key/checksum imutáveis depois de READY. Reserva e quotas atômicas. Correção cria objeto novo; não overwrite. Financial docs MANAGEMENT; quote público só revisão da capability. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família OBJECT de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E37 — quote_attachments

| Aspecto | Contrato |
|---|---|
| Propósito | Associação explícita de objeto a quotes |
| Ownership | Files; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | quote_id, stored_object_id, purpose, attached_at + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | quote_id → quotes (1 pai; inverso 0..N salvo unique); stored_object_id → stored_objects (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,stored_object_id) |
| Lifecycle/state | Append-only |
| Commands | AttachReservedObject |
| Queries | AuthorizedAggregateAttachments |
| Invariants | Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família LINK de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E38 — job_attachments

| Aspecto | Contrato |
|---|---|
| Propósito | Associação explícita de objeto a jobs |
| Ownership | Files; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | job_id, stored_object_id, purpose, attached_at + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | job_id → jobs (1 pai; inverso 0..N salvo unique); stored_object_id → stored_objects (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,stored_object_id) |
| Lifecycle/state | Append-only |
| Commands | AttachReservedObject |
| Queries | AuthorizedAggregateAttachments |
| Invariants | Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família LINK de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E39 — visit_attachments

| Aspecto | Contrato |
|---|---|
| Propósito | Associação explícita de objeto a visits |
| Ownership | Files; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | visit_id, stored_object_id, purpose, attached_at + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | visit_id → visits (1 pai; inverso 0..N salvo unique); stored_object_id → stored_objects (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,stored_object_id) |
| Lifecycle/state | Append-only |
| Commands | AttachReservedObject |
| Queries | AuthorizedAggregateAttachments |
| Invariants | Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família LINK de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E40 — production_order_attachments

| Aspecto | Contrato |
|---|---|
| Propósito | Associação explícita de objeto a production_orders |
| Ownership | Files; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | order_id, stored_object_id, purpose, attached_at + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | order_id → production_orders (1 pai; inverso 0..N salvo unique); stored_object_id → stored_objects (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,stored_object_id) |
| Lifecycle/state | Append-only |
| Commands | AttachReservedObject |
| Queries | AuthorizedAggregateAttachments |
| Invariants | Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família LINK de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E41 — production_operation_attachments

| Aspecto | Contrato |
|---|---|
| Propósito | Associação explícita de objeto a production_operations |
| Ownership | Files; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | operation_id, stored_object_id, purpose, attached_at + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | operation_id → production_operations (1 pai; inverso 0..N salvo unique); stored_object_id → stored_objects (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,stored_object_id) |
| Lifecycle/state | Append-only |
| Commands | AttachReservedObject |
| Queries | AuthorizedAggregateAttachments |
| Invariants | Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família LINK de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E42 — payment_attachments

| Aspecto | Contrato |
|---|---|
| Propósito | Associação explícita de objeto a payments |
| Ownership | Files; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | payment_id, stored_object_id, purpose, attached_at + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | payment_id → payments (1 pai; inverso 0..N salvo unique); stored_object_id → stored_objects (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,stored_object_id) |
| Lifecycle/state | Append-only |
| Commands | AttachReservedObject |
| Queries | AuthorizedAggregateAttachments |
| Invariants | Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família LINK de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E43 — audit_events

| Aspecto | Contrato |
|---|---|
| Propósito | Trilha de operações críticas sem event sourcing |
| Ownership | Platform; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | principal_mode, command_name, target_kind, target_id, occurred_at, source, correlation_id, client_operation_id, after_summary, retention_policy_id + campos comuns |
| Campos opcionais | actor_user_id, capability_id, system_operation, before_summary, reason |
| Relationships/cardinalidades | capability_id → public_capabilities (0..1 pai; inverso 0..N salvo unique); retention_policy_id → retention_policies (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | CHECK(principal_mode IN USER,PUBLIC_CAPABILITY,SYSTEM) |
| Lifecycle/state | Append-only; redaction controlada por retenção |
| Commands | AppendAudit; RedactAuditPII |
| Queries | AuditByAggregate; SecurityAudit |
| Invariants | Actor union exata: USER user; PUBLIC capability; SYSTEM operation. target_kind/id é identificador de trilha, não relacionamento de negócio nem fonte de saldos. Sem tokens/secrets/PAN/CVV. Fatos críticos e audit no mesmo commit. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família AUDIT de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E44 — webhook_inbox

| Aspecto | Contrato |
|---|---|
| Propósito | Entrega externa durável autenticada e deduplicada |
| Ownership | Platform; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | integration_account_id, external_event_key, event_type, received_at, payload_sha256, minimal_evidence, status, available_at, attempts, retry_limit, claim_generation, correlation_id, raw_purge_after + campos comuns |
| Campos opcionais | raw_payload, claim_token, lease_until, processed_at, last_error_code, raw_purged_at |
| Relationships/cardinalidades | integration_account_id → integration_accounts (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,integration_account_id,external_event_key); CHECK(status IN READY,CLAIMED,PROCESSED,RECONCILIATION,TERMINAL); CHECK(attempts>=0 AND retry_limit>0 AND claim_generation>=0) |
| Lifecycle/state | READY → CLAIMED → PROCESSED/RECONCILIATION/READY/TERMINAL; replay controlado |
| Commands | PersistVerifiedWebhook; ClaimInbox; ApplyWebhookFacts; ReplayInbox; PurgeRawPayload |
| Queries | InboxLag; InboxEvidence; FailedInbox |
| Invariants | Persistir antes de 2xx. Tenant vem da conta autenticada. Apply facts + processed no mesmo commit e claim atual. Raw pode ser removido, event key/hash/evidência mínima continuam. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família ASYNC de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E45 — outbox_messages

| Aspecto | Contrato |
|---|---|
| Propósito | Efeito externo transacional com lease e idempotência |
| Ownership | Platform; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | scope, message_type, payload_version, payload, idempotency_key, status, available_at, attempts, retry_limit, claim_generation, correlation_id + campos comuns |
| Campos opcionais | claim_token, lease_until, completed_at, last_error_code |
| Relationships/cardinalidades | Raiz/identidade externa ou sem pai de negócio além da organization. |
| Identidades alternativas | UNIQUE(organization_id,message_type,idempotency_key); CHECK(scope=TENANT); CHECK(status IN READY,CLAIMED,DONE,RECONCILIATION,TERMINAL); CHECK(attempts>=0 AND retry_limit>0 AND claim_generation>=0 AND payload_version>0) |
| Lifecycle/state | READY → CLAIMED → DONE/READY/RECONCILIATION/TERMINAL |
| Commands | EnqueueEffect; ClaimOutbox; FinalizeOutbox; ReplayOutbox |
| Queries | ReadyOutbox; OldestReady; OutboxFailures |
| Invariants | Somente mensagens tenant-owned V1. Tick de cron busca tenants pelo helper estreito; tarefa plataforma não é row com tenant null. Futuro tipo PLATFORM exige armazenamento discriminado próprio antes de uso. Sem broker/event store. Mesma key em retry; resposta incerta exige reconciliação. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família ASYNC de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E46 — external_references

| Aspecto | Contrato |
|---|---|
| Propósito | Identidade externa tipada, incluindo identidade econômica canônica |
| Ownership | Platform; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | integration_account_id, resource_kind, external_resource_id + campos comuns |
| Campos opcionais | payment_id, attempt_id, reversal_id, restoration_id |
| Relationships/cardinalidades | integration_account_id → integration_accounts (1 pai; inverso 0..N salvo unique); payment_id → payments (0..1 pai; inverso 0..N salvo unique); attempt_id → payment_attempts (0..1 pai; inverso 0..N salvo unique); reversal_id → payment_reversals (0..1 pai; inverso 0..N salvo unique); restoration_id → payment_restorations (0..1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(organization_id,integration_account_id,resource_kind,external_resource_id); CHECK(resource_kind IN PAYMENT,ATTEMPT,REVERSAL,RESTORATION); CHECK(num_nonnulls(payment_id,attempt_id,reversal_id,restoration_id)=1) |
| Lifecycle/state | Append-only; vínculo provado, não heurístico |
| Commands | BindExternalIdentity |
| Queries | ResolveCanonicalPayment; ResolveExternalEffect |
| Invariants | Discriminador corresponde exatamente à FK preenchida. Integration account é globalmente única por ambiente/provider/account; compõe identidade canônica. Nunca ligar conta/ambiente diferente ou PSP money com amount divergente. Alias adicional para payment exige mesmo recurso econômico comprovado. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família INTEGRATION de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E47 — integration_accounts

| Aspecto | Contrato |
|---|---|
| Propósito | Vínculo autenticado de conta externa com organização recebedora |
| Ownership | Platform; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | environment, provider_key, external_account_id, status, secret_locator, connected_at + campos comuns |
| Campos opcionais | revoked_at |
| Relationships/cardinalidades | Raiz/identidade externa ou sem pai de negócio além da organization. |
| Identidades alternativas | UNIQUE(environment,provider_key,external_account_id); CHECK(environment IN TEST,LIVE); CHECK(status IN ACTIVE,DISABLED,REVOKED) |
| Lifecycle/state | ACTIVE ↔ DISABLED; ACTIVE/DISABLED → REVOKED |
| Commands | ConnectIntegration; RotateIntegrationSecret; DisableIntegration |
| Queries | ConnectedAccountMetadata; ResolveAuthenticatedWebhookAccount |
| Invariants | Secret em secret manager; secret_locator jamais em DTO MANAGER/WORKER. Conta não muda tenant. Manual não exige row fictícia. Um PSP ativo por organization na V1; conta própria sem split/custódia. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família INTEGRATION de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E48 — public_capabilities

| Aspecto | Contrato |
|---|---|
| Propósito | Token hash para ação estreita de quote público |
| Ownership | Access; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | quote_id, token_hash, action, expires_at + campos comuns |
| Campos opcionais | revoked_at, consumed_at |
| Relationships/cardinalidades | quote_id → quotes (1 pai; inverso 0..N salvo unique) |
| Identidades alternativas | UNIQUE(token_hash); CHECK(action IN VIEW_QUOTE,ACCEPT_QUOTE) |
| Lifecycle/state | Ativa → expirada/revogada/consumida |
| Commands | IssueQuoteCapability; RevokeCapability; ConsumeAcceptanceCapability |
| Queries | ResolvePresentedQuoteCapability |
| Invariants | 256 bits aleatórios, hash SHA-256 e comparison seguro no BFF. Aceite consome; leitura não consome. ACCEPT só serve à revisão exata; sem portal/conta de customer. Token nunca armazenado puro. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família CAP de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

### E49 — command_receipts

| Aspecto | Contrato |
|---|---|
| Propósito | Resultado idempotente de command sem repetir efeito |
| Ownership | Platform; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | principal_mode, principal_key, command_name, client_operation_id, request_hash, result_kind, result_ids, completed_at + campos comuns |
| Campos opcionais | Nenhum |
| Relationships/cardinalidades | Raiz/identidade externa ou sem pai de negócio além da organization. |
| Identidades alternativas | UNIQUE(organization_id,principal_mode,principal_key,command_name,client_operation_id); CHECK(principal_mode IN USER,PUBLIC_CAPABILITY,SYSTEM) |
| Lifecycle/state | Append-only no mesmo commit do efeito |
| Commands | RecordCommandResult |
| Queries | LookupCommandResult |
| Invariants | Mesma key+hash retorna mesmo resultado; mesma key diferente hash é conflito. IDs são referência de resposta mínima, não substituem FK de negócio. Sem receipt de sucesso antes do commit. Chaves comerciais únicas continuam protegendo retries com outras operation IDs. |
| Immutability | Fato append-only desde criação. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família RECEIPT de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; não há DELETE ordinário de fatos. |

### E50 — retention_policies

| Aspecto | Contrato |
|---|---|
| Propósito | Configuração versionada de retenção por classe, sem prazo jurídico inventado |
| Ownership | Platform; tenant: organization_id obrigatório; identidade: id UUID |
| Campos obrigatórios | data_class, policy_version, status + campos comuns |
| Campos opcionais | minimum_days, raw_days, basis_reference, approved_at |
| Relationships/cardinalidades | Raiz/identidade externa ou sem pai de negócio além da organization. |
| Identidades alternativas | UNIQUE(organization_id,data_class,policy_version); CHECK(status IN DRAFT,APPROVED,RETIRED); CHECK(minimum_days IS NULL OR minimum_days>=0); CHECK(raw_days IS NULL OR raw_days>0); CHECK(data_class IN FINANCIAL,AUDIT,OPERATIONAL_FILE,ISSUED_DOCUMENT,RAW_PROVIDER,TEMPORARY,EXPORT,BACKUP); CHECK(policy_version>0) |
| Lifecycle/state | DRAFT → APPROVED → RETIRED; nova versão preserva anterior |
| Commands | ApproveRetentionPolicy; RetireRetentionPolicy |
| Queries | RetentionByClass; PurgeEligibility |
| Invariants | Classes FINANCIAL,AUDIT,OPERATIONAL_FILE,ISSUED_DOCUMENT,RAW_PROVIDER,TEMPORARY,EXPORT,BACKUP. Policy sem aprovação impede purge destrutivo de fato canônico. Gate comercial valida prazo/base; não é decisão arquitetural. Raw default operacional 30 dias, temporário 24h; legal hold bloqueia purge. |
| Immutability | Aggregate mutável por commands/version; campos selados conforme invariants. Identidade/tenant sempre imutáveis. |
| Audit requirements | Contrato comum obrigatório; motivos/evidência indicados nos invariants. Modo/principal/correlation/operation ID sempre preservados. |
| Idempotency | command_receipts + identidades alternativas acima; replay sem novo fato; conflito de argumentos rejeitado. |
| Authorization expectations | Família RETENTION de 03; regras comuns OWNER/MANAGER/WORKER + escopo de aggregate. SYSTEM/capability somente casos enumerados. |
| Retention/deletion | Contrato comum: arquivo/anonimização por policy; sem cascade; DELETE apenas quando explicitamente permitido na tabela de 03. |

## Contratos transversais detalhados

### Dinheiro e números — MONEY-001 fechado

V1 aceita BRL, expoente monetário 2; `currency` continua explícita para impedir mistura. Cada montante entre 0 e 9.000.000.000.000.000 minor units (positivo onde exigido). Soma intermediária usa inteiro arbitrário/numeric, com rejeição antes de exceder limite persistido. Transporte decimal em string, sem expoente, sem separador de milhar, sem Number implícito. Quantidade tem escala 0..6 por unidade; UN=0, M/KG=3, H=2, outras unidades exigem configuração explícita 0..6, instanciada no snapshot. Rejeitar dígitos além da escala, NaN/Infinity e negativos; não arredondar silenciosamente entrada de quantidade. Preço unitário em minor units inteiro.

Único arredondamento HALF_UP para valores não negativos: subtotal de linha = floor(q×preço+0,5) minor units; desconto inteiro subtraído após arredondar; total soma linhas já arredondadas. Rateios explícitos de valor total usam quociente inteiro e maiores restos, empate por position e UUID; soma rateada deve ser exatamente original. Não calcular percentuais/fees com float. Exemplos: 0,005×100 minor = 0,5 → 1; duas linhas 0,5 minor cada totalizam 2, não 1; desconto superior ao subtotal falha.

### Finance — vínculo com 04

G é principal bruto confirmado de cada recebimento canônico; R é reversal efetivo líquido de restoration; A=Σ(allocation−allocation_reversal); U=G−R−A≥0. O=max(0,P+D−C−W−Ar). Fatos de correção são distintos: allocation_reversals é a representação física comum de uma retirada, cuja causa XOR é reversal efetivo OU financial_correction. O subtipo correção não reduz R e não aciona PSP. A definição financeira de A permanece idêntica.

VOID_DUPLICATE apenas declara que uma row interna não era um segundo recebimento econômico: preserva gross_minor original como evidência e usa fato de neutralização para G daquela row técnica=0. Não altera bruto do payment canônico. Exige prova, referência ao payment canônico, R=0 e liberação de todas suas allocations na mesma transaction. Não permite editar valor/data de dinheiro real nem inventar reversal. Realocação de allocations válidas para canônico só até seu U disponível; correções mais amplas não especificadas são recusadas.

Restoration reduz R e aumenta U; alocar de novo exige novo fato e O disponível. Reversals anteriores de allocation nunca diminuem. Write-off/credit/cancel não contam como received. Crédito sobre parcela já paga exige liberar allocation por correction primeiro, deixando U; eventual refund é decisão/evidência de dinheiro separada. DEBIT representa obrigação adicional explícita, não mutação do principal; correção de um ajuste referencia original.

### Conservação têxtil sem produção fictícia

Por item i, operação k e corte de conhecimento K, cada quantidade efetiva de evento é original menos compensações válidas. Entrada I da primeira etapa=planned−scope reductions aplicáveis; das seguintes=good efetivo da última etapa anterior não pulada, que precisa estar encerrada. Todas operações de uma order aplicam a todos itens na V1. Skip BYPASS_NO_OUTPUT não gera good nem amplia entrada. Se não houve etapa executada, pronto=0.

Para cada operação: g=GOOD+REWORK_RESOLVE; l=LOSS; p=REWORK_OPEN−REWORK_RESOLVE. REWORK_PASS não altera unidades. Exigir g,l,p≥0; g+l+p≤I; rework resolve≤pendente. Uma peça enviada a retrabalho sai do ainda-não-classificado; não é simultaneamente GOOD. Reabrir retrabalho de GOOD exige compensar GOOD não consumido primeiro. Conclusão da operação exige p=0 e g+l=I para cada item. Loss de peça já boa na última operação usa FINAL_LOSS, separado de LOSS do processamento. Próxima etapa só inicia após anterior concluída; sem transferências parciais.

Na última operação aplicável, F=g−FINAL_LOSS, delivered=DELIVERY, ready=F−delivered≥0. DELIVERY não excede ready. Correção de GOOD/LOSS/rework que afete etapa já encerrada só é permitida se estado conservado e nenhum downstream/entrega for invalidado; se necessário corrigir dependências em transaction única sob lock da order, sem apagar evento. Compensar DELIVERY exige evidência de erro de registro e nenhuma devolução física implícita. Retorno logístico não é capacidade V1.

Scope reduction é por item, motivo e quantidade; nunca reduz acordado abaixo de entregue. Antes de produção reduz entrada inicial; depois de início só reduz obrigação de entrega, sem destruir histórico produzido (estoque não é criado). Reducão após início não muda retrospectivamente I das operações: sua base é planned congelado no início. READY_FOR_DELIVERY exige operações concluídas/puladas e ready suficiente para agreed−delivered de cada item, onde agreed=planned−todas reduções. DELIVERED exige delivered=agreed. Entrega parcial mantém aberta; perda pode exigir reposição em novo compromisso ou redução explícita do escopo, não completar por falta.

### Conversões, lineage e conclusão

Accept e Convert são commands separados: aceite válido não exige criação imediata de job/order, mas permite no máximo um destino para sempre. Campo converted_at é preenchido se e somente se houver destino. Mesmo princípio para request e occurrence. Uma quote aceita gera somente Field OU Textile. Conversões obrigam customer coerente e copiam recurrence_occurrence_id determinístico; receivable derivado valida essa cadeia na emissão. Receivable manual só admite lineage de ocorrência com vínculo explícito comprovado a trabalho; caso contrário fica sem atribuição.

Job draft/ready é preparação; IN_PROGRESS exige visita criada ou exceção explícita de trabalho sem visita. Cancelar todas visitas não conclui job. Cancel job requer encerrar/cancelar visitas ainda abertas na mesma transaction; não muda dívida nem payment. Evidência de conclusão conta objetos READY com purpose de evidência, visibilidade operacional e pertencentes ao job/visitas. Um checklist obrigatório por job exige job assignment para WORKER; atribuição apenas a visita não autoriza itens gerais de outro escopo.

### Fronteiras de persistência

As seis attachment entities são associações explícitas necessárias ao Freeze, não subprodutos. integration_account, public_capability, command_receipt, retention_policy, observations e reconciliation_case concretizam autoridade/idempotência/evidência já exigidas. PSP pode permanecer desativado e suas tabelas vazias, mas o contrato está definido porque compõe o handoff solicitado. Não se criam adapters executáveis, IA, billing automatizado, AP ou event store.

### Rastreabilidade de fechamento

| Origem | Fechamento neste contrato |
|---|---|
| Freeze §§6–8; PATCH-001/003/004 | Entidades tenant-owned, papéis, contexto, revisões e completion explícita |
| Freeze §9; FIN-001/002/003; PATCH-002 | Fatos separados, G/R/A/U, identidade canônica e correções |
| Freeze §14; PATCH-005 | Item/unidade, roteiro linear, conservação e entrega |
| Freeze §7; REC-001/PATCH-006 | Nominal imutável e conversão idempotente |
| Freeze §§10–12; PATCH-007/008 | Inbox/outbox, claim, evidência e storage selado |
| Freeze §§13/21/25; PATCH-009 | Métricas derivadas; deferred permanecem excluídos |

## Fechamentos de detalhe da revisão cruzada

**Provenance e campos:** `provenance_source` é o campo técnico comum de origem do command (USER_ENTRY/IMPORT/PUBLIC_LINK/SYSTEM/PROVIDER). Não conflita com `payments.source` (MANUAL/PSP), `service_requests.source` (canal de intake) nem `audit_events.source` (origem descritiva da trilha). São conceitos distintos, não dois CHECKs incompatíveis na mesma coluna.

**Coerência de origem de cobrança:** origem de receivable derivado de execução com quote aceita sempre normaliza para QUOTE/revisão aceita. Execução sem quote aceita usa JOB ou PRODUCTION_ORDER; entrada manual usa MANUAL. A chave normalizada+installment_no impede cobrar de novo a mesma parcela por alias. Parcelamento é somente linhas explícitas acordadas, não engine automática. Receivable com lineage de recurrence exige a cadeia já comprovada até trabalho; se uma quote recorrente ainda não converteu em trabalho, completar a conversão antes de emitir obrigação atribuída à recurrence. Obrigações ordinárias por quote aceita podem existir sem PSP; nenhum número de parcelas é gerado implicitamente.

**Tempos de correção:** created_at guarda registro/conhecimento; effective_at guarda quando a correção passa a valer no saldo operacional. Para balances em T, VOID_DUPLICATE neutraliza G somente se effective_at≤T; suas retiradas de allocation da mesma transaction têm esse mesmo effective_at. Gross financeiro restated por período de confirmação pode excluir a duplicata conhecida em K no período original, mas essa variante é identificada como restated, sem converter a diferença em refund. Não misturar restatement de fluxo com saldo histórico sem a ponte de correções, conforme 04 FG-052/05. Todas novas allocations/retiradas/reversals/restorations têm effective_at≥confirmed_at do payment e ≥data da origem pertinente; não pode corrigir uma origem futura.

**Arquivos financeiros:** payment_attachments é associação estrutural explícita para recibo do payment, inclusive entrada manual sem job. PAYMENT_RECEIPT é MANAGEMENT; quote/job PDFs têm seus vínculos próprios. Essa sexta associação concretiza o recibo já previsto no Freeze §12 e não introduz faturamento fiscal ou novo módulo.

**Lifecycle/shape adicional:** terminal timestamps são registrados pelo command, não por input PATCH. READY de job exige ready_at; COMPLETED exige completed_at/entrega; CANCELLED exige cancelled_at. Visit COMPLETED exige started_at≤completed_at e closed_at=completed_at; NO_SHOW/CANCELLED exigem closed_at e completed_at null. Ordem DELIVERED exige delivered_at; READY_FOR_DELIVERY conserva guard de quantidade; perda/correção posterior só é aceita se transaction também preserva os guards do estado atual, por exemplo com redução explícita de escopo. Não introduzir transição de reabertura para contornar guard. READY/IN_PROGRESS sem visita física requer no_visit_exception conforme estado de execução.

**Filas:** retry_limit é teto cumulativo de attempts, inicial8; replay aprovado define retry_limit=attempts+8, sem zerar attempts. Essa evidência tipada evita depender de parse de audit para decidir próxima tentativa. É parâmetro do protocolo existente, não fila/worker adicional.

**Bootstrap e retenção:** criar organization inclui memberships OWNER, policies DRAFT por classe (raw30dias/temp1dia como propostas operacionais) e audit/receipt na mesma transaction. APPROVED continua requisito de purge dos fatos protegidos e gate comercial. Não exige nenhuma nova entidade. Access policy DRAFT não confere autorização ao tenant. Operações de append de audit/receipt não se auditam recursivamente.

## DEPENDENCIES ON NEXT CONTRACT

03 deve materializar todas as entidades/FKs/guards e a matriz de authority sem mudar estas semânticas. 04 fornece oráculos independentes para os fatos financeiros. 05 usa exclusivamente campos/fatos deste catálogo. O registro de validação cruzada ao final de 05 verifica as três dependências.

## NO OPEN ARCHITECTURAL DECISIONS

Nenhum FREEZE_CONFLICT identificado. Parâmetros físicos acima realizam o handoff autorizado no Freeze §25; gates de implantação e política jurídica de retenção continuam gates de realização.
