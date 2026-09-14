# 03 — PostgreSQL Schema and RLS — jabotiOS

## Derivação e âmbito

Derivado APÓS concluir 02, catálogo E01–E50. São 50 tabelas propostas, uma por entidade; nenhuma tabela de aplicação fora do modelo. Schema de domínio `app`; helpers `app_private`; views `app_read`. `auth.users` e `storage.objects` são tabelas existentes dos providers, fora da contagem. SQL versionado e Drizzle+SQL explícito; nenhum migration executável ou código de aplicação é entregue aqui.

As regras de 02 e 04 integram este contrato. Listas de constraints abaixo usam notação declarativa inequívoca: `UNIQUE partial(cols) WHERE expr` significa índice UNIQUE parcial; valores de enum em `IN A,B` são literais SQL `IN ('A','B')`; `BRL`, statuses e discriminadores isolados são strings com aspas simples no DDL. Cada CHECK descrito em prosa tem seu predicado e enforcement especificados nas seções seguintes, não é autorização para Codex escolher uma regra.

## Convenções físicas obrigatórias — DB ENFORCED

Toda tabela tem `id uuid NOT NULL PRIMARY KEY`, `organization_id uuid NOT NULL`, `created_at timestamptz NOT NULL DEFAULT transaction_timestamp()`, `provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER'))`, `correlation_id uuid NOT NULL`, `client_operation_id uuid NOT NULL`. Caso um campo seja repetido na lista específica, existe somente uma coluna, com a definição mais específica. UUID é gerado pelo backend com CSPRNG (v4); ordenabilidade é apenas recomendação do Freeze, não dependência de extensão. ID enviado pelo browser não concede autoridade. Mutáveis têm `version bigint NOT NULL DEFAULT 1 CHECK(version>0)` e `updated_at timestamptz NOT NULL DEFAULT transaction_timestamp()`; fatos F não têm update/version ordinários.

Todo pai expõe `UNIQUE(organization_id,id)`. Toda tabela exceto raiz: `FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT`. A raiz organizations tem `CHECK(organization_id=id)` e UNIQUE(organization_id,id), sem pai externo. Toda referência do catálogo `f → p` materializa exatamente `FOREIGN KEY(organization_id,f) REFERENCES app.p(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT`, salvo reforços multicoluna explicitados abaixo que substituem/adicionam essa FK. Toda FK em ciclo de conversão é `DEFERRABLE INITIALLY DEFERRED`; demais `NOT DEFERRABLE`. Não há cascades de domínio.

Campos `?` são NULL; todos outros são NOT NULL; não existem defaults de domínio implícitos além dos declarados. Textos obrigatórios têm CHECK(length(btrim(col))>0), exceto `terms`, notas e descrições quando vazio é conteúdo permitido explicitamente (terms pode ser vazio). Campos de key/id externo limitados a 512 caracteres; nomes 200; descrição/notas 10000. Hash SHA-256 tem CHECK(octet_length(col)=32). Currency CHECK(currency='BRL') em todas colunas currency. Valores monetários BIGINT têm CHECK BETWEEN 0 AND 9000000000000000, somado ao >0 específico. Quantidades NUMERIC(18,6) têm CHECK >0 e finitas; entrada não pode ser silenciosamente arredondada pelo cast: validação lexical antes de bind e CHECK(quantity=trunc(quantity,quantity_scale)) quando escala local. quantity_scale entre 0 e 6; unidades/escala iguais às snapshots de origem. Campo quantity em quantity_event valida escala do item na transaction. Tempos de fato usam timestamptz finito; datas DATE finitas; a interface serializa ISO 8601 + strings monetárias exatas. Timestamps nunca usam timezone local do servidor.

Índice de cada FK: BTREE `(organization_id,f)` salvo já coberto como prefixo de índice/unique existente. Índice de cada tabela mutável com status: `(organization_id,status,created_at,id)`. Demais índices por tabela listados abaixo são adicionais; redundantes por prefixo idêntico são omitidos. Um índice não substitui authorization ou integridade. Sem materialized views expostas ou cache adicional persistente V1.

Defaults explícitos de filas: attempts=0, retry_limit=8, claim_generation=0; claim/token/lease NULL, status READY, available_at=transaction_timestamp().

Imutabilidade — trigger BEFORE UPDATE/DELETE em toda tabela: identidade/tenant/created_at/provenance_source/correlation/client_operation imutáveis. Trigger de fato F rejeita UPDATE/DELETE ordinário; correções são inserts. Triggers de revisão/itens bloqueiam conteúdo de quote sent; job/order bloqueiam snapshot definido em 02/whitelist. Triggers de version exigem OLD.version+1 e updated_at do banco. As exceções de purge/redaction não passam por CRUD; helper estreito de retenção verifica policy/legal hold e grava audit; não remove chaves/dedupe/saldos financeiros. Sem trigger que chama rede.

## Catálogo de tabelas e colunas

### T01 — app.organizations ← E01

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| name | text | NOT NULL |
| slug | text | NOT NULL |
| timezone | text | NOT NULL |
| currency | char(3) | NOT NULL |
| status | text | NOT NULL |
| field_enabled | boolean | NOT NULL |
| textile_enabled | boolean | NOT NULL |
| plan_label | text | NOT NULL |
| access_state | text | NOT NULL |
| member_limit | integer | NOT NULL |
| object_quota_bytes | bigint | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(slug); CHECK(currency = BRL); CHECK(member_limit > 0 AND object_quota_bytes > 0).

**FKs tenant-safe:** somente raiz organization; identities externas conforme contrato. Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** name, slug, timezone, status, field_enabled, textile_enabled; plan_label, access_state, member_limit, object_quota_bytes somente PLATFORM_ACCESS. Campos não listados são imutáveis depois da criação. Pelo menos um OWNER ativo, salvo CLOSED. USER OWNER não altera plan_label/access_state/limites administrativos: somente SYSTEM PLATFORM_ACCESS. Timezone IANA validado. Habilitar Field/Textile não duplica CRM. Sem subscription/billing automático.

**RLS SELECT/INSERT/UPDATE/DELETE:** família ORG; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T02 — app.memberships ← E02

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| user_id | uuid | NOT NULL |
| role | text | NOT NULL |
| status | text | NOT NULL |
| display_name | text | NOT NULL |
| activated_at | timestamptz | NULL |
| suspended_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,user_id); CHECK(role IN OWNER,MANAGER,WORKER); CHECK(status IN ACTIVE,SUSPENDED,REVOKED).

**FKs tenant-safe:** somente raiz organization; identities externas conforme contrato. Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** role, status, display_name, activated_at, suspended_at. Campos não listados são imutáveis depois da criação. user_id referencia auth.users(id), identidade externa não tenant-owned. Last-owner guard sob lock de organization. Só OWNER gerencia equipe. Mudança de user_id/organization_id proibida. Assignment exige vínculo ativo no command.

**RLS SELECT/INSERT/UPDATE/DELETE:** família MEM; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T03 — app.invitations ← E03

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| recipient_email | text | NOT NULL |
| recipient_user_id | uuid | NULL |
| role | text | NOT NULL |
| token_hash | bytea | NOT NULL |
| expires_at | timestamptz | NOT NULL |
| status | text | NOT NULL |
| accepted_membership_id | uuid | NULL |
| accepted_at | timestamptz | NULL |
| revoked_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(token_hash); UNIQUE partial(organization_id,lower(recipient_email)) WHERE status=PENDING; CHECK(role IN MANAGER,WORKER); CHECK(status IN PENDING,ACCEPTED,REVOKED,EXPIRED).

**FKs tenant-safe:** (organization_id,accepted_membership_id) → memberships(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** status, accepted_membership_id, accepted_at, revoked_at. Campos não listados são imutáveis depois da criação. Convite não concede OWNER; transferência é command próprio. Destinatário precisa sessão verificada e email normalizado correspondente. Expiração é checada pelo relógio do banco mesmo se status ainda PENDING. Retry do aceite retorna membership; nunca reaplica role.

**RLS SELECT/INSERT/UPDATE/DELETE:** família INV; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T04 — app.customers ← E04

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| display_name | text | NOT NULL |
| kind | text | NOT NULL |
| email | text | NULL |
| phone | text | NULL |
| document_number | text | NULL |
| status | text | NOT NULL |
| anonymized_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(kind IN PERSON,BUSINESS); CHECK(status IN ACTIVE,ARCHIVED,ANONYMIZED).

**FKs tenant-safe:** somente raiz organization; identities externas conforme contrato. Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,lower(display_name),id) para busca por prefixo; sem trigram preventivo.

**Immutable/UPDATE whitelist:** display_name, kind, email, phone, document_number, status, anonymized_at. Campos não listados são imutáveis depois da criação. Não deduplicar automaticamente por telefone/documento. Anonimização não remove fatos financeiros nem altera snapshot emitido fora de policy autorizada. WORKER recebe somente nome e contato operacional autorizado.

**RLS SELECT/INSERT/UPDATE/DELETE:** família CRM; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T05 — app.contacts ← E05

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NOT NULL |
| name | text | NOT NULL |
| email | text | NULL |
| phone | text | NULL |
| operational_visible | boolean | NOT NULL |
| status | text | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(status IN ACTIVE,ARCHIVED); CHECK(email IS NOT NULL OR phone IS NOT NULL).

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** name, email, phone, operational_visible, status. Campos não listados são imutáveis depois da criação. Um contact pertence a exatamente um customer; não muda de customer após uso em trabalho. Visibilidade operacional explícita não concede acesso sem assignment.

**RLS SELECT/INSERT/UPDATE/DELETE:** família CRM; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T06 — app.service_locations ← E06

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NOT NULL |
| label | text | NOT NULL |
| address_line | text | NOT NULL |
| city | text | NOT NULL |
| region | text | NOT NULL |
| postal_code | text | NULL |
| instructions | text | NULL |
| status | text | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(status IN ACTIVE,ARCHIVED).

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** label, address_line, city, region, postal_code, instructions, status. Campos não listados são imutáveis depois da criação. Job/visit preservam endereço apresentado na execução; editar cadastro não reescreve histórico. Local precisa pertencer ao customer do trabalho.

**RLS SELECT/INSERT/UPDATE/DELETE:** família CRM; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T07 — app.service_requests ← E07

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NULL |
| description | text | NOT NULL |
| source | text | NOT NULL |
| status | text | NOT NULL |
| qualified_at | timestamptz | NULL |
| closed_at | timestamptz | NULL |
| converted_at | timestamptz | NULL |
| converted_series_id | uuid | NULL |
| converted_job_id | uuid | NULL |
| converted_order_id | uuid | NULL |
| recurrence_occurrence_id | uuid | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(status IN OPEN,QUALIFIED,CONVERTED,CLOSED); UNIQUE partial(organization_id,recurrence_occurrence_id) WHERE recurrence_occurrence_id IS NOT NULL; CHECK(source IN PHONE,IN_PERSON,EMAIL,WHATSAPP_LINK,REFERRAL,MANUAL,RECURRENCE,IMPORT).

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id); (organization_id,converted_series_id) → quote_series(organization_id,id); (organization_id,converted_job_id) → jobs(organization_id,id); (organization_id,converted_order_id) → production_orders(organization_id,id); (organization_id,recurrence_occurrence_id) → recurrence_occurrences(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** customer_id, description até conversão; status, qualified_at, closed_at, converted_at e destino em transição única. Campos não listados são imutáveis depois da criação. CONVERTED tem exatamente um destino entre série/job/order; demais estados nenhum destino. Uma demanda tem no máximo uma série comercial V1; complementar cria nova demanda/compromisso. Conversão sob lock do request retorna destino em retry. Customer obrigatório no destino comercial.

**RLS SELECT/INSERT/UPDATE/DELETE:** família SALES; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T08 — app.catalog_items ← E08

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| code | text | NOT NULL |
| name | text | NOT NULL |
| kind | text | NOT NULL |
| unit | text | NOT NULL |
| quantity_scale | smallint | NOT NULL |
| default_unit_price_minor | bigint | NULL |
| currency | char(3) | NOT NULL |
| status | text | NOT NULL |
| template_version | integer | NOT NULL |
| template_config | jsonb | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,code); CHECK(kind IN SERVICE,MATERIAL); CHECK(status IN ACTIVE,ARCHIVED).

**FKs tenant-safe:** somente raiz organization; identities externas conforme contrato. Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** name, kind, unit, quantity_scale, default_unit_price_minor, status, template_version, template_config. Campos não listados são imutáveis depois da criação. Preço default não altera quote enviada. Configuração versionada pode conter checklist/sequência; instancia colunas/linhas tipadas. Sem price book, BOM ou estoque.

**RLS SELECT/INSERT/UPDATE/DELETE:** família SALES; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T09 — app.quote_series ← E09

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NOT NULL |
| service_request_id | uuid | NULL |
| public_number | text | NOT NULL |
| recurrence_occurrence_id | uuid | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,public_number); UNIQUE partial(organization_id,service_request_id) WHERE service_request_id IS NOT NULL.

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id); (organization_id,service_request_id) → service_requests(organization_id,id); (organization_id,recurrence_occurrence_id) → recurrence_occurrences(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum campo comercial após envio; antes, customer_id; version/updated_at para coordenação. Campos não listados são imutáveis depois da criação. Uma série tem 1..N revisões desde a criação atômica. Customer e lineage imutáveis após primeiro envio. Série é o lock de Send/Accept/Reject/Convert, não uma oportunidade por revisão.

**RLS SELECT/INSERT/UPDATE/DELETE:** família SALES; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T10 — app.quotes ← E10

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| series_id | uuid | NOT NULL |
| revision_no | integer | NOT NULL |
| supersedes_id | uuid | NULL |
| status | text | NOT NULL |
| currency | char(3) | NOT NULL |
| total_minor | bigint | NOT NULL |
| terms | text | NOT NULL |
| customer_name_snapshot | text | NOT NULL |
| customer_document_snapshot | text | NULL |
| customer_address_snapshot | text | NULL |
| template_version | text | NOT NULL |
| presented_snapshot | jsonb | NULL |
| snapshot_sha256 | bytea | NULL |
| sent_at | timestamptz | NULL |
| valid_until | timestamptz | NULL |
| rejected_at | timestamptz | NULL |
| cancelled_at | timestamptz | NULL |
| superseded_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,series_id,revision_no); UNIQUE(organization_id,series_id,id); CHECK(revision_no>0); CHECK(status IN DRAFT,SENT,ACCEPTED,REJECTED,SUPERSEDED,CANCELLED).

**FKs tenant-safe:** (organization_id,series_id) → quote_series(organization_id,id); (organization_id,supersedes_id) → quotes(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,series_id,sent_at,id); UNIQUE parcial(organization_id,series_id) WHERE status=SENT; EXPIRED não altera status armazenado.

**Immutable/UPDATE whitelist:** conteúdo em DRAFT; depois somente status, sent_at/rejected_at/cancelled_at/superseded_at nas transições; snapshot/hash gravados uma vez no envio. Campos não listados são imutáveis depois da criação. Envio sela termos/identidade/itens/total/template/snapshot e exige ≥1 item. accepted é projeção do aceite. Nova revisão enviada invalida anteriores ainda elegíveis. Uma série aceita não recebe novo envio. PDF usa exatamente snapshot selado; associação PDF posterior é append-only.

**RLS SELECT/INSERT/UPDATE/DELETE:** família QUOTE; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T11 — app.quote_items ← E11

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| quote_id | uuid | NOT NULL |
| position | integer | NOT NULL |
| catalog_item_id | uuid | NULL |
| description | text | NOT NULL |
| unit | text | NOT NULL |
| quantity_scale | smallint | NOT NULL |
| quantity | numeric(18,6) | NOT NULL |
| unit_price_minor | bigint | NOT NULL |
| discount_minor | bigint | NOT NULL |
| line_total_minor | bigint | NOT NULL |
| currency | char(3) | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,quote_id,position); CHECK(position>0 AND quantity>0); CHECK(discount_minor>=0 AND line_total_minor>=0).

**FKs tenant-safe:** (organization_id,quote_id) → quotes(organization_id,id); (organization_id,catalog_item_id) → catalog_items(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** todos campos não-identidade somente enquanto revisão DRAFT. Campos não listados são imutáveis depois da criação. line_total=round_half_up(quantity×unit_price_minor)−discount_minor; desconto ≤ subtotal. Soma das linhas é quote.total_minor. Não há imposto/frete implícito: serviço explícito em linha. Currency igual à revisão.

**RLS SELECT/INSERT/UPDATE/DELETE:** família QUOTE; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T12 — app.quote_acceptances ← E12

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| series_id | uuid | NOT NULL |
| quote_id | uuid | NOT NULL |
| accepted_at | timestamptz | NOT NULL |
| channel | text | NOT NULL |
| acceptor_name | text | NOT NULL |
| acceptor_reference | text | NULL |
| snapshot_sha256 | bytea | NOT NULL |
| presented_snapshot | jsonb | NOT NULL |
| converted_job_id | uuid | NULL |
| converted_order_id | uuid | NULL |
| converted_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,series_id); UNIQUE(organization_id,quote_id); CHECK(channel IN MANUAL,PUBLIC_LINK).

**FKs tenant-safe:** (organization_id,series_id) → quote_series(organization_id,id); (organization_id,quote_id) → quotes(organization_id,id); (organization_id,converted_job_id) → jobs(organization_id,id); (organization_id,converted_order_id) → production_orders(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** converted_job_id OU converted_order_id e converted_at uma única vez; nenhum dado de aceite. Campos não listados são imutáveis depois da criação. Aceitar sob lock da série, now<valid_until, última revisão SENT, hash igual ao selado. Campos de aceite imutáveis; somente destino pode ser preenchido uma vez. Destinos Field XOR Textile; retry mesmo com command key diferente retorna o existente.

**RLS SELECT/INSERT/UPDATE/DELETE:** família ACCEPT; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T13 — app.jobs ← E13

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NOT NULL |
| service_location_id | uuid | NULL |
| public_number | text | NOT NULL |
| title | text | NOT NULL |
| description | text | NOT NULL |
| status | text | NOT NULL |
| address_snapshot | text | NULL |
| source_request_id | uuid | NULL |
| recurrence_occurrence_id | uuid | NULL |
| previous_job_id | uuid | NULL |
| return_reason | text | NULL |
| ready_at | timestamptz | NULL |
| started_at | timestamptz | NULL |
| completed_at | timestamptz | NULL |
| cancelled_at | timestamptz | NULL |
| delivery_acknowledged_at | timestamptz | NULL |
| delivery_note | text | NULL |
| no_visit_exception_reason | text | NULL |
| evidence_required_count | integer | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,public_number); CHECK(status IN DRAFT,READY,IN_PROGRESS,ON_HOLD,COMPLETED,CANCELLED); CHECK(evidence_required_count>=0).

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id); (organization_id,service_location_id) → service_locations(organization_id,id); (organization_id,source_request_id) → service_requests(organization_id,id); (organization_id,recurrence_occurrence_id) → recurrence_occurrences(organization_id,id); (organization_id,previous_job_id) → jobs(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,customer_id,completed_at,id); (organization_id,recurrence_occurrence_id).

**Immutable/UPDATE whitelist:** title, description, address_snapshot, service_location_id, evidence_required_count em DRAFT; status e timestamps por transição; delivery_acknowledged_at/note e no_visit_exception_reason por command; operational scope selado READY. Campos não listados são imutáveis depois da criação. Completar exige entrega reconhecida, ao menos uma visita COMPLETED ou exceção sem visita auditada, todas visitas encerradas e checklist/evidência satisfeitos. Sem visita física: exceção explícita autoriza Start/Complete; nunca conclusão por vacuidade. COMPLETED não reabre; retorno cria novo job sem recebível automático.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIELD; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T14 — app.visits ← E14

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| job_id | uuid | NOT NULL |
| kind | text | NOT NULL |
| status | text | NOT NULL |
| scheduled_start | timestamptz | NOT NULL |
| scheduled_end | timestamptz | NOT NULL |
| started_at | timestamptz | NULL |
| completed_at | timestamptz | NULL |
| closed_at | timestamptz | NULL |
| outcome_note | text | NULL |
| reschedule_count | integer | NOT NULL |
| address_snapshot | text | NOT NULL |
| operational_note | text | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,job_id,id); CHECK(kind IN FIRST,RETURN); CHECK(status IN SCHEDULED,IN_PROGRESS,COMPLETED,CANCELLED,NO_SHOW); CHECK(scheduled_end>scheduled_start); CHECK(reschedule_count>=0).

**FKs tenant-safe:** (organization_id,job_id) → jobs(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,scheduled_start,id); (organization_id,job_id,completed_at).

**Immutable/UPDATE whitelist:** kind somente antes de início e sob guard FIRST/RETURN; scheduled_start, scheduled_end, address_snapshot, reschedule_count só SCHEDULED; status/timestamps/outcome_note por transição; operational_note sob assignment. Campos não listados são imutáveis depois da criação. NO_SHOW não representa entrega. Kind não muda após início; primeira visita operacional do job FIRST; substituta de visita cancelada/no-show sem serviço também FIRST. Depois de serviço realizado, RETURN. Reagendar só SCHEDULED; audit guarda janelas anteriores. Não existe estado financeiro.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIELD; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T15 — app.job_assignments ← E15

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| job_id | uuid | NOT NULL |
| membership_id | uuid | NOT NULL |
| assigned_at | timestamptz | NOT NULL |
| revoked_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE partial(organization_id,job_id,membership_id) WHERE revoked_at IS NULL.

**FKs tenant-safe:** (organization_id,job_id) → jobs(organization_id,id); (organization_id,membership_id) → memberships(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** revoked_at uma vez. Campos não listados são imutáveis depois da criação. OWNER/MANAGER gerencia; WORKER não autoatribui. Revogação retira acesso em novas transactions e URLs futuras. Uma membership pode ter N assignments.

**RLS SELECT/INSERT/UPDATE/DELETE:** família ASSIGN; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T16 — app.visit_assignments ← E16

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| visit_id | uuid | NOT NULL |
| membership_id | uuid | NOT NULL |
| assigned_at | timestamptz | NOT NULL |
| revoked_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE partial(organization_id,visit_id,membership_id) WHERE revoked_at IS NULL.

**FKs tenant-safe:** (organization_id,visit_id) → visits(organization_id,id); (organization_id,membership_id) → memberships(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** revoked_at uma vez. Campos não listados são imutáveis depois da criação. Job assignment permite contexto e todas visitas daquele job; visit assignment isolado permite só visita e contexto mínimo do job. Não cria job assignment silencioso.

**RLS SELECT/INSERT/UPDATE/DELETE:** família ASSIGN; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T17 — app.checklist_items ← E17

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| job_id | uuid | NOT NULL |
| visit_id | uuid | NULL |
| position | integer | NOT NULL |
| label | text | NOT NULL |
| required | boolean | NOT NULL |
| template_version | text | NOT NULL |
| done | boolean | NOT NULL |
| done_at | timestamptz | NULL |
| done_membership_id | uuid | NULL |
| note | text | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,job_id,position); CHECK(position>0); CHECK(done = (done_at IS NOT NULL)).

**FKs tenant-safe:** (organization_id,job_id) → jobs(organization_id,id); (organization_id,visit_id) → visits(organization_id,id); (organization_id,done_membership_id) → memberships(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** label, required, template_version, position em job DRAFT; done, done_at, done_membership_id, note antes de COMPLETED/CANCELLED. Campos não listados são imutáveis depois da criação. Visit opcional precisa pertencer ao mesmo job. Mudança de template não altera linhas instanciadas. WORKER só marca itens dentro do seu assignment; não altera required/label.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIELD; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T18 — app.material_usages ← E18

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| job_id | uuid | NOT NULL |
| visit_id | uuid | NULL |
| catalog_item_id | uuid | NULL |
| description | text | NOT NULL |
| unit | text | NOT NULL |
| quantity_scale | smallint | NOT NULL |
| quantity | numeric(18,6) | NOT NULL |
| used_at | timestamptz | NOT NULL |
| cost_minor | bigint | NULL |
| currency | char(3) | NOT NULL |
| voided_at | timestamptz | NULL |
| void_reason | text | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(quantity>0); CHECK(cost_minor IS NULL OR cost_minor>=0).

**FKs tenant-safe:** (organization_id,job_id) → jobs(organization_id,id); (organization_id,visit_id) → visits(organization_id,id); (organization_id,catalog_item_id) → catalog_items(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** voided_at e void_reason uma única vez. Campos não listados são imutáveis depois da criação. Não gera estoque, payable ou custo contábil. WORKER não lê nem escreve cost_minor. Conteúdo imutável após registro; anulação auditada não apaga.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIELD; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T19 — app.production_orders ← E19

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NOT NULL |
| public_number | text | NOT NULL |
| title | text | NOT NULL |
| status | text | NOT NULL |
| due_date | date | NOT NULL |
| source_request_id | uuid | NULL |
| recurrence_occurrence_id | uuid | NULL |
| ready_at | timestamptz | NULL |
| started_at | timestamptz | NULL |
| ready_for_delivery_at | timestamptz | NULL |
| delivered_at | timestamptz | NULL |
| cancelled_at | timestamptz | NULL |
| template_version | text | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,public_number); CHECK(status IN DRAFT,READY,IN_PROGRESS,ON_HOLD,READY_FOR_DELIVERY,DELIVERED,CANCELLED).

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id); (organization_id,source_request_id) → service_requests(organization_id,id); (organization_id,recurrence_occurrence_id) → recurrence_occurrences(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,status,due_date,id).

**Immutable/UPDATE whitelist:** title, due_date, template_version em DRAFT; status e timestamps por transição. Campos não listados são imutáveis depois da criação. Criar com ≥1 item e ≥1 operação na mesma transaction. Ao READY sela item/unidade/quantidade/roteiro/prazo; redução de escopo usa evento. DELIVERED exige entrega de todos itens acordados. Cancelar não altera Finance.

**RLS SELECT/INSERT/UPDATE/DELETE:** família TEXTILE; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T20 — app.production_items ← E20

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| order_id | uuid | NOT NULL |
| position | integer | NOT NULL |
| description | text | NOT NULL |
| unit | text | NOT NULL |
| quantity_scale | smallint | NOT NULL |
| planned_quantity | numeric(18,6) | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,order_id,position); UNIQUE(organization_id,order_id,id); CHECK(position>0 AND planned_quantity>0).

**FKs tenant-safe:** (organization_id,order_id) → production_orders(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** description, position, unit, quantity_scale, planned_quantity somente DRAFT. Campos não listados são imutáveis depois da criação. UI pode ocultar item único. Não misturar itens/unidades em saldo. Todos itens percorrem roteiro da order V1; não existe matriz de routing por item.

**RLS SELECT/INSERT/UPDATE/DELETE:** família TEXTILE; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T21 — app.production_operations ← E21

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| order_id | uuid | NOT NULL |
| sequence_no | integer | NOT NULL |
| name | text | NOT NULL |
| required | boolean | NOT NULL |
| status | text | NOT NULL |
| responsible_membership_id | uuid | NULL |
| external_executor_label | text | NULL |
| started_at | timestamptz | NULL |
| completed_at | timestamptz | NULL |
| skipped_at | timestamptz | NULL |
| skip_reason | text | NULL |
| skip_effect | text | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,order_id,sequence_no); UNIQUE(organization_id,order_id,id); CHECK(sequence_no>0); CHECK(status IN PENDING,IN_PROGRESS,COMPLETED,SKIPPED).

**FKs tenant-safe:** (organization_id,order_id) → production_orders(organization_id,id); (organization_id,responsible_membership_id) → memberships(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** sequence_no, name, required, external_executor_label em DRAFT; responsible_membership_id por assignment; status/timestamps/skip_reason/skip_effect por transição. Campos não listados são imutáveis depois da criação. Responsável ativo obrigatório ao iniciar. Etapa anterior encerra antes da seguinte, sem transferência parcial. Skip OWNER/MANAGER com efeito BYPASS_NO_OUTPUT: não cria good; passa disponibilidade anterior e seleciona última etapa não pulada; todas puladas não produzem saldo. Terceirizado é texto + responsável interno, sem fornecedor/AP.

**RLS SELECT/INSERT/UPDATE/DELETE:** família TEXTILE; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T22 — app.production_quantity_events ← E22

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| order_id | uuid | NOT NULL |
| item_id | uuid | NOT NULL |
| operation_id | uuid | NOT NULL |
| unit | text | NOT NULL |
| kind | text | NOT NULL |
| quantity | numeric(18,6) | NOT NULL |
| occurred_at | timestamptz | NOT NULL |
| original_event_id | uuid | NULL |
| reason | text | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(quantity>0); CHECK(kind IN GOOD,LOSS,REWORK_OPEN,REWORK_PASS,REWORK_RESOLVE,FINAL_LOSS,DELIVERY,SCOPE_REDUCTION,COMPENSATION).

**FKs tenant-safe:** (organization_id,order_id) → production_orders(organization_id,id); (organization_id,item_id) → production_items(organization_id,id); (organization_id,operation_id) → production_operations(organization_id,id); (organization_id,original_event_id) → production_quantity_events(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,order_id,item_id,operation_id,occurred_at,id).

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. COMPENSATION referencia evento não compensatório e ≤ saldo corrigível. Item/operação mesma order/unidade. REWORK_PASS mede esforço; RESOLVE move pendente para good sem GOOD duplicado. DELIVERY/FINAL_LOSS pertencem à última operação aplicável. Correção não pode invalidar downstream já consumido/entregue.

**RLS SELECT/INSERT/UPDATE/DELETE:** família QEVENT; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T23 — app.receivables ← E23

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NOT NULL |
| public_number | text | NOT NULL |
| currency | char(3) | NOT NULL |
| principal_minor | bigint | NOT NULL |
| issued_at | timestamptz | NOT NULL |
| due_date | date | NOT NULL |
| description | text | NOT NULL |
| customer_name_snapshot | text | NOT NULL |
| customer_document_snapshot | text | NULL |
| origin_kind | text | NOT NULL |
| origin_key | text | NOT NULL |
| installment_no | integer | NOT NULL |
| source_quote_id | uuid | NULL |
| source_job_id | uuid | NULL |
| source_order_id | uuid | NULL |
| recurrence_occurrence_id | uuid | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,public_number); UNIQUE(organization_id,origin_kind,origin_key,installment_no); UNIQUE(organization_id,id,currency); CHECK(principal_minor>0 AND installment_no>0); CHECK(origin_kind IN MANUAL,QUOTE,JOB,PRODUCTION_ORDER).

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id); (organization_id,source_quote_id) → quotes(organization_id,id); (organization_id,source_job_id) → jobs(organization_id,id); (organization_id,source_order_id) → production_orders(organization_id,id); (organization_id,recurrence_occurrence_id) → recurrence_occurrences(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,due_date,id); (organization_id,issued_at,id); (organization_id,customer_id,issued_at); sem partial em status derivado.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Emissão sela principal/moeda/customer/origem/vencimento. Origem quote/job/order deve corresponder ao discriminador; MANUAL tem todos null e origin_key id opaco de comando comercial. V1 não altera vencimento emitido nem cria juros automáticos. Lineage é snapshot validado na emissão.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T24 — app.payment_attempts ← E24

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| receivable_id | uuid | NOT NULL |
| integration_account_id | uuid | NOT NULL |
| currency | char(3) | NOT NULL |
| requested_minor | bigint | NOT NULL |
| method | text | NOT NULL |
| status | text | NOT NULL |
| expires_at | timestamptz | NULL |
| external_resource_id | text | NULL |
| provider_idempotency_key | text | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,integration_account_id,provider_idempotency_key); CHECK(requested_minor>0); CHECK(status IN CREATED,PENDING,SUCCEEDED,FAILED,EXPIRED,CANCELLED); CHECK(method IN PIX,CASH,TRANSFER,BOLETO,CARD,OTHER).

**FKs tenant-safe:** (organization_id,receivable_id) → receivables(organization_id,id); (organization_id,integration_account_id) → integration_accounts(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** status, external_resource_id (uma vez); expires_at somente até primeira criação externa, depois evidência em audit. Campos não listados são imutáveis depois da criação. Nunca compõe received. Expiração não impede recebimento tardio. Chamadas PSP via outbox; criar attempt não promete execução externa. Campos originais selados; status é projeção evidenciada.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T25 — app.payments ← E25

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NOT NULL |
| currency | char(3) | NOT NULL |
| gross_minor | bigint | NOT NULL |
| confirmed_at | timestamptz | NOT NULL |
| source | text | NOT NULL |
| method | text | NOT NULL |
| payer_name_snapshot | text | NOT NULL |
| attempt_id | uuid | NULL |
| manual_reference | text | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,id,currency); CHECK(gross_minor>0); CHECK(source IN MANUAL,PSP); CHECK(method IN PIX,CASH,TRANSFER,BOLETO,CARD,OTHER).

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id); (organization_id,attempt_id) → payment_attempts(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,confirmed_at,id); (organization_id,customer_id,confirmed_at).

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Bruto confirmado, pagador, data e moeda imutáveis. Identidade PSP mora em external_references tipada. Observação adiciona fee/settlement/disputa sem reescrever dinheiro. Sem eliminar histórico; correção de duplicata é fato explícito e não refund.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T26 — app.payment_allocations ← E26

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| payment_id | uuid | NOT NULL |
| receivable_id | uuid | NOT NULL |
| currency | char(3) | NOT NULL |
| amount_minor | bigint | NOT NULL |
| effective_at | timestamptz | NOT NULL |
| third_party_reason | text | NULL |
| correction_id | uuid | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,payment_id,id,currency); CHECK(amount_minor>0).

**FKs tenant-safe:** (organization_id,payment_id) → payments(organization_id,id); (organization_id,receivable_id) → receivables(organization_id,id); (organization_id,correction_id) → financial_corrections(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,payment_id,effective_at,id); (organization_id,receivable_id,effective_at,id).

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Mesmo tenant/moeda, amount≤U e ≤O. Customer igual por default; terceiro só OWNER/MANAGER com motivo explícito e auditoria. N:N sem unique payment/receivable: várias parcelas são legítimas.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T27 — app.payment_reversals ← E27

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| payment_id | uuid | NOT NULL |
| currency | char(3) | NOT NULL |
| amount_minor | bigint | NOT NULL |
| kind | text | NOT NULL |
| effective_at | timestamptz | NOT NULL |
| evidence_reference | text | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,payment_id,id,currency); CHECK(amount_minor>0); CHECK(kind IN REFUND,CHARGEBACK,PRINCIPAL_REVERSAL).

**FKs tenant-safe:** (organization_id,payment_id) → payments(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,payment_id,effective_at,id).

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Intenção/disputa pendente não entra aqui. r≤G−R; allocation reversals atômicos respeitam x congelado. Referência do efeito externo deduplica recurso, não apenas webhook.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T28 — app.allocation_reversals ← E28

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| payment_id | uuid | NOT NULL |
| allocation_id | uuid | NOT NULL |
| currency | char(3) | NOT NULL |
| amount_minor | bigint | NOT NULL |
| effective_at | timestamptz | NOT NULL |
| payment_reversal_id | uuid | NULL |
| correction_id | uuid | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(amount_minor>0); CHECK(num_nonnulls(payment_reversal_id,correction_id)=1).

**FKs tenant-safe:** (organization_id,payment_id) → payments(organization_id,id); (organization_id,allocation_id) → payment_allocations(organization_id,id); (organization_id,payment_reversal_id) → payment_reversals(organization_id,id); (organization_id,correction_id) → financial_corrections(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Subtipo MONEY quando reversal_id presente; subtipo RECORD_CORRECTION quando correction_id presente. Somente MONEY está sujeito ao teto r de reversal. Ambos ≤ saldo da allocation e entram em A. Correção é command/fato distinto, não cria payment_reversal fictício.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T29 — app.payment_restorations ← E29

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| payment_id | uuid | NOT NULL |
| payment_reversal_id | uuid | NOT NULL |
| currency | char(3) | NOT NULL |
| amount_minor | bigint | NOT NULL |
| effective_at | timestamptz | NOT NULL |
| evidence_reference | text | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(amount_minor>0).

**FKs tenant-safe:** (organization_id,payment_id) → payments(organization_id,id); (organization_id,payment_reversal_id) → payment_reversals(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,payment_id,effective_at,id).

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Total restaurado por reversal ≤ valor original revertido. Reduz R, não aumenta G e não ressuscita allocation: U aumenta; nova allocation explícita pode reaplicar principal à dívida aberta.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T30 — app.financial_corrections ← E30

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| kind | text | NOT NULL |
| payment_id | uuid | NOT NULL |
| canonical_payment_id | uuid | NULL |
| currency | char(3) | NOT NULL |
| amount_minor | bigint | NOT NULL |
| effective_at | timestamptz | NOT NULL |
| reason | text | NOT NULL |
| evidence_reference | text | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(kind IN REALLOCATE,RELEASE_ALLOCATION,VOID_DUPLICATE); CHECK(amount_minor>0); UNIQUE partial(organization_id,payment_id) WHERE kind=VOID_DUPLICATE.

**FKs tenant-safe:** (organization_id,payment_id) → payments(organization_id,id); (organization_id,canonical_payment_id) → payments(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. REALLOCATE remove x e aplica x ao(s) destino(s) na mesma transaction; RELEASE só libera U. VOID_DUPLICATE referencia registro canônico distinto, exige R=0 no registro errado e prova de duplicidade; libera toda A, neutraliza bruto daquele registro em G e received. Não é refund. Ajuste monetário arbitrário não definido é proibido.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T31 — app.receivable_adjustments ← E31

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| receivable_id | uuid | NOT NULL |
| currency | char(3) | NOT NULL |
| kind | text | NOT NULL |
| amount_minor | bigint | NOT NULL |
| effective_at | timestamptz | NOT NULL |
| original_adjustment_id | uuid | NULL |
| reason | text | NOT NULL |
| evidence_reference | text | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(amount_minor>0); CHECK(kind IN DEBIT,CREDIT,CANCEL,WRITE_OFF,ADJUSTMENT_REVERSAL).

**FKs tenant-safe:** (organization_id,receivable_id) → receivables(organization_id,id); (organization_id,original_adjustment_id) → receivable_adjustments(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,receivable_id,effective_at,id).

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Crédito/write-off/cancel≤O após desallocation explícita quando preciso. CANCEL reduz todo saldo exigível atual. ADJUSTMENT_REVERSAL tem mesmo recebível/moeda e ≤ saldo não revertido do original; reverte sinal na fórmula original. Não é recebido nem chama PSP.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T32 — app.payment_observations ← E32

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| payment_id | uuid | NOT NULL |
| integration_account_id | uuid | NULL |
| kind | text | NOT NULL |
| observed_at | timestamptz | NOT NULL |
| effective_at | timestamptz | NOT NULL |
| fee_minor | bigint | NULL |
| available_at | timestamptz | NULL |
| dispute_reference | text | NULL |
| evidence_reference | text | NOT NULL |
| supersedes_id | uuid | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(kind IN SETTLEMENT,FEE_KNOWN,DISPUTE_OPEN,DISPUTE_CLOSED,CONFIRMATION_EVIDENCE); CHECK(fee_minor IS NULL OR fee_minor>=0); UNIQUE(organization_id,payment_id,kind,evidence_reference).

**FKs tenant-safe:** (organization_id,payment_id) → payments(organization_id,id); (organization_id,integration_account_id) → integration_accounts(organization_id,id); (organization_id,supersedes_id) → payment_observations(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. FEE_KNOWN guarda valor cumulativo conhecido, inclusive zero confirmado. Uma cadeia por payment/grupo; grupo DISPUTE reúne OPEN/CLOSED por dispute_reference, demais usam kind; atualizar exige lock payment e supersedes cabeça. Settlement não cria segundo payment. Provider status bruto não é enum do domínio.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T33 — app.reconciliation_cases ← E33

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| integration_account_id | uuid | NOT NULL |
| external_resource_id | text | NOT NULL |
| candidate_payment_id | uuid | NULL |
| resolved_payment_id | uuid | NULL |
| status | text | NOT NULL |
| reason_code | text | NOT NULL |
| evidence_summary | text | NOT NULL |
| resolved_at | timestamptz | NULL |
| resolution_note | text | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,integration_account_id,external_resource_id); CHECK(status IN PENDING,LINKED,DISTINCT,REJECTED).

**FKs tenant-safe:** (organization_id,integration_account_id) → integration_accounts(organization_id,id); (organization_id,candidate_payment_id) → payments(organization_id,id); (organization_id,resolved_payment_id) → payments(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** candidate_payment_id antes da resolução; status, resolved_payment_id, resolved_at, resolution_note uma vez; evidence_summary preserva histórico em audit. Campos não listados são imutáveis depois da criação. Heurística customer/valor/data abre caso, não funde nem cria recebido. LINKED exige prova e liga external_reference ao mesmo manual; DISTINCT cria payment só após evidência de dinheiro distinto. Provider/account mismatch bloqueia.

**RLS SELECT/INSERT/UPDATE/DELETE:** família FIN; aplicada individualmente na matriz ao final. **Transaction:** L-FIN. **Idempotency:** command_receipts e uniques indicados.

### T34 — app.recurrence_rules ← E34

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| customer_id | uuid | NOT NULL |
| service_location_id | uuid | NULL |
| catalog_item_id | uuid | NULL |
| description | text | NOT NULL |
| interval_unit | text | NOT NULL |
| interval_count | integer | NOT NULL |
| anchor_date | date | NOT NULL |
| timezone | text | NOT NULL |
| status | text | NOT NULL |
| revision_no | integer | NOT NULL |
| effective_from | date | NOT NULL |
| generated_through | date | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(interval_unit IN DAY,WEEK,MONTH); CHECK(interval_count>0); CHECK(status IN ACTIVE,DISABLED).

**FKs tenant-safe:** (organization_id,customer_id) → customers(organization_id,id); (organization_id,service_location_id) → service_locations(organization_id,id); (organization_id,catalog_item_id) → catalog_items(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** description, interval_unit, interval_count, anchor_date, timezone, status, revision_no, effective_from, generated_through; customer/local/catalog não mudam após primeira occurrence. Campos não listados são imutáveis depois da criação. Sem RRULE/assinatura. MONTH usa dia âncora com clamp no último dia do mês sem drift; WEEK=7 dias civis. Edição não muda ocorrências persistidas; timezone snapshot próprio. Cursor de geração avança mesmo quando identity já existe.

**RLS SELECT/INSERT/UPDATE/DELETE:** família SALES; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T35 — app.recurrence_occurrences ← E35

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| rule_id | uuid | NOT NULL |
| rule_revision_no | integer | NOT NULL |
| customer_id | uuid | NOT NULL |
| nominal_due_date | date | NOT NULL |
| timezone | text | NOT NULL |
| description_snapshot | text | NOT NULL |
| status | text | NOT NULL |
| snoozed_until | date | NULL |
| converted_at | timestamptz | NULL |
| dismissed_at | timestamptz | NULL |
| dismiss_reason | text | NULL |
| converted_request_id | uuid | NULL |
| converted_job_id | uuid | NULL |
| converted_order_id | uuid | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,rule_id,nominal_due_date); CHECK(status IN DUE,SNOOZED,CONVERTED,DISMISSED).

**FKs tenant-safe:** (organization_id,rule_id) → recurrence_rules(organization_id,id); (organization_id,customer_id) → customers(organization_id,id); (organization_id,converted_request_id) → service_requests(organization_id,id); (organization_id,converted_job_id) → jobs(organization_id,id); (organization_id,converted_order_id) → production_orders(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,nominal_due_date,id); (organization_id,snoozed_until,id) WHERE status=SNOOZED.

**Immutable/UPDATE whitelist:** status, snoozed_until, converted_at, dismissed_at, dismiss_reason e um destino conforme transição. Campos não listados são imutáveis depois da criação. Data nominal imutável. CONVERTED tem exatamente um destino e timestamp; retry retorna existente sob lock. Destino request permite orçamento subsequente; propagação preserva um único occurrence_id até receivable. Disable rule preserva pendentes.

**RLS SELECT/INSERT/UPDATE/DELETE:** família SALES; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T36 — app.stored_objects ← E36

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| provider_key | text | NOT NULL |
| bucket | text | NOT NULL |
| object_key | text | NOT NULL |
| declared_mime | text | NOT NULL |
| detected_mime | text | NULL |
| reserved_bytes | bigint | NOT NULL |
| actual_bytes | bigint | NULL |
| checksum_sha256 | bytea | NULL |
| status | text | NOT NULL |
| uploader_membership_id | uuid | NULL |
| intended_use | text | NOT NULL |
| visibility | text | NOT NULL |
| expires_at | timestamptz | NOT NULL |
| ready_at | timestamptz | NULL |
| deleted_at | timestamptz | NULL |
| replacement_of_id | uuid | NULL |
| retention_policy_id | uuid | NOT NULL |
| retain_until | timestamptz | NULL |
| legal_hold | boolean | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(provider_key,bucket,object_key); CHECK(reserved_bytes>0); CHECK(status IN PENDING,READY,REJECTED,DELETED); CHECK(visibility IN MANAGEMENT,ASSIGNED_OPERATIONAL,PRESENTED_QUOTE); CHECK(intended_use IN QUOTE_PDF,JOB_PDF,PAYMENT_RECEIPT,OPERATIONAL_EVIDENCE,TEXTILE_REFERENCE).

**FKs tenant-safe:** (organization_id,uploader_membership_id) → memberships(organization_id,id); (organization_id,replacement_of_id) → stored_objects(organization_id,id); (organization_id,retention_policy_id) → retention_policies(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,status,expires_at,id) WHERE status=PENDING.

**Immutable/UPDATE whitelist:** detected_mime, actual_bytes, checksum_sha256, ready_at em finalize; status/deleted_at por lifecycle; retain_until/legal_hold só command de retenção; key/uploader/use/visibility imutáveis. Campos não listados são imutáveis depois da criação. READY exige bytes/tipo/hash validados e associação explícita única. Byte key/checksum imutáveis depois de READY. Reserva e quotas atômicas. Correção cria objeto novo; não overwrite. Financial docs MANAGEMENT; quote público só revisão da capability.

**RLS SELECT/INSERT/UPDATE/DELETE:** família OBJECT; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T37 — app.quote_attachments ← E37

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| quote_id | uuid | NOT NULL |
| stored_object_id | uuid | NOT NULL |
| purpose | text | NOT NULL |
| attached_at | timestamptz | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,stored_object_id).

**FKs tenant-safe:** (organization_id,quote_id) → quotes(organization_id,id); (organization_id,stored_object_id) → stored_objects(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK.

**RLS SELECT/INSERT/UPDATE/DELETE:** família LINK; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T38 — app.job_attachments ← E38

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| job_id | uuid | NOT NULL |
| stored_object_id | uuid | NOT NULL |
| purpose | text | NOT NULL |
| attached_at | timestamptz | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,stored_object_id).

**FKs tenant-safe:** (organization_id,job_id) → jobs(organization_id,id); (organization_id,stored_object_id) → stored_objects(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK.

**RLS SELECT/INSERT/UPDATE/DELETE:** família LINK; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T39 — app.visit_attachments ← E39

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| visit_id | uuid | NOT NULL |
| stored_object_id | uuid | NOT NULL |
| purpose | text | NOT NULL |
| attached_at | timestamptz | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,stored_object_id).

**FKs tenant-safe:** (organization_id,visit_id) → visits(organization_id,id); (organization_id,stored_object_id) → stored_objects(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK.

**RLS SELECT/INSERT/UPDATE/DELETE:** família LINK; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T40 — app.production_order_attachments ← E40

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| order_id | uuid | NOT NULL |
| stored_object_id | uuid | NOT NULL |
| purpose | text | NOT NULL |
| attached_at | timestamptz | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,stored_object_id).

**FKs tenant-safe:** (organization_id,order_id) → production_orders(organization_id,id); (organization_id,stored_object_id) → stored_objects(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK.

**RLS SELECT/INSERT/UPDATE/DELETE:** família LINK; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T41 — app.production_operation_attachments ← E41

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| operation_id | uuid | NOT NULL |
| stored_object_id | uuid | NOT NULL |
| purpose | text | NOT NULL |
| attached_at | timestamptz | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,stored_object_id).

**FKs tenant-safe:** (organization_id,operation_id) → production_operations(organization_id,id); (organization_id,stored_object_id) → stored_objects(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK.

**RLS SELECT/INSERT/UPDATE/DELETE:** família LINK; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T42 — app.payment_attachments ← E42

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| payment_id | uuid | NOT NULL |
| stored_object_id | uuid | NOT NULL |
| purpose | text | NOT NULL |
| attached_at | timestamptz | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,stored_object_id).

**FKs tenant-safe:** (organization_id,payment_id) → payments(organization_id,id); (organization_id,stored_object_id) → stored_objects(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Cada stored_object tem exatamente um vínculo entre as seis famílias, validado sob lock do objeto; copiar arquivo para outra finalidade cria novo objeto. purpose distingue PDF/evidência/referência. Não usar entity_type+entity_id sem FK.

**RLS SELECT/INSERT/UPDATE/DELETE:** família LINK; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T43 — app.audit_events ← E43

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| principal_mode | text | NOT NULL |
| actor_user_id | uuid | NULL |
| capability_id | uuid | NULL |
| system_operation | text | NULL |
| command_name | text | NOT NULL |
| target_kind | text | NOT NULL |
| target_id | uuid | NOT NULL |
| occurred_at | timestamptz | NOT NULL |
| source | text | NOT NULL |
| correlation_id | uuid | NOT NULL |
| client_operation_id | uuid | NOT NULL |
| before_summary | jsonb | NULL |
| after_summary | jsonb | NOT NULL |
| reason | text | NULL |
| retention_policy_id | uuid | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e CHECK(principal_mode IN USER,PUBLIC_CAPABILITY,SYSTEM).

**FKs tenant-safe:** (organization_id,capability_id) → public_capabilities(organization_id,id); (organization_id,retention_policy_id) → retention_policies(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,target_kind,target_id,occurred_at,id); (organization_id,correlation_id).

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Actor union exata: USER user; PUBLIC capability; SYSTEM operation. target_kind/id é identificador de trilha, não relacionamento de negócio nem fonte de saldos. Sem tokens/secrets/PAN/CVV. Fatos críticos e audit no mesmo commit.

**RLS SELECT/INSERT/UPDATE/DELETE:** família AUDIT; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T44 — app.webhook_inbox ← E44

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| integration_account_id | uuid | NOT NULL |
| external_event_key | text | NOT NULL |
| event_type | text | NOT NULL |
| received_at | timestamptz | NOT NULL |
| raw_payload | jsonb | NULL |
| payload_sha256 | bytea | NOT NULL |
| minimal_evidence | jsonb | NOT NULL |
| status | text | NOT NULL |
| available_at | timestamptz | NOT NULL |
| attempts | integer | NOT NULL |
| retry_limit | integer | NOT NULL |
| claim_token | uuid | NULL |
| claim_generation | bigint | NOT NULL |
| lease_until | timestamptz | NULL |
| processed_at | timestamptz | NULL |
| last_error_code | text | NULL |
| correlation_id | uuid | NOT NULL |
| raw_purge_after | timestamptz | NOT NULL |
| raw_purged_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,integration_account_id,external_event_key); CHECK(status IN READY,CLAIMED,PROCESSED,RECONCILIATION,TERMINAL); CHECK(attempts>=0 AND retry_limit>0 AND claim_generation>=0).

**FKs tenant-safe:** (organization_id,integration_account_id) → integration_accounts(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,available_at,id) WHERE status=READY; (organization_id,lease_until,id) WHERE status=CLAIMED.

**Immutable/UPDATE whitelist:** status, available_at, attempts, retry_limit, claim_token, claim_generation, lease_until, processed_at, last_error_code; raw_payload somente NULL por purge; raw_purged_at. Campos não listados são imutáveis depois da criação. Persistir antes de 2xx. Tenant vem da conta autenticada. Apply facts + processed no mesmo commit e claim atual. Raw pode ser removido, event key/hash/evidência mínima continuam.

**RLS SELECT/INSERT/UPDATE/DELETE:** família ASYNC; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T45 — app.outbox_messages ← E45

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| scope | text | NOT NULL |
| message_type | text | NOT NULL |
| payload_version | integer | NOT NULL |
| payload | jsonb | NOT NULL |
| idempotency_key | text | NOT NULL |
| status | text | NOT NULL |
| available_at | timestamptz | NOT NULL |
| attempts | integer | NOT NULL |
| retry_limit | integer | NOT NULL |
| claim_token | uuid | NULL |
| claim_generation | bigint | NOT NULL |
| lease_until | timestamptz | NULL |
| completed_at | timestamptz | NULL |
| last_error_code | text | NULL |
| correlation_id | uuid | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,message_type,idempotency_key); CHECK(scope=TENANT); CHECK(status IN READY,CLAIMED,DONE,RECONCILIATION,TERMINAL); CHECK(attempts>=0 AND retry_limit>0 AND claim_generation>=0 AND payload_version>0).

**FKs tenant-safe:** somente raiz organization; identities externas conforme contrato. Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,available_at,id) WHERE status=READY; (organization_id,lease_until,id) WHERE status=CLAIMED.

**Immutable/UPDATE whitelist:** status, available_at, attempts, retry_limit, claim_token, claim_generation, lease_until, completed_at, last_error_code; payload nunca editado. Campos não listados são imutáveis depois da criação. Somente mensagens tenant-owned V1. Tick de cron busca tenants pelo helper estreito; tarefa plataforma não é row com tenant null. Futuro tipo PLATFORM exige armazenamento discriminado próprio antes de uso. Sem broker/event store. Mesma key em retry; resposta incerta exige reconciliação.

**RLS SELECT/INSERT/UPDATE/DELETE:** família ASYNC; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T46 — app.external_references ← E46

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| integration_account_id | uuid | NOT NULL |
| resource_kind | text | NOT NULL |
| external_resource_id | text | NOT NULL |
| payment_id | uuid | NULL |
| attempt_id | uuid | NULL |
| reversal_id | uuid | NULL |
| restoration_id | uuid | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,integration_account_id,resource_kind,external_resource_id); CHECK(resource_kind IN PAYMENT,ATTEMPT,REVERSAL,RESTORATION); CHECK(num_nonnulls(payment_id,attempt_id,reversal_id,restoration_id)=1).

**FKs tenant-safe:** (organization_id,integration_account_id) → integration_accounts(organization_id,id); (organization_id,payment_id) → payments(organization_id,id); (organization_id,attempt_id) → payment_attempts(organization_id,id); (organization_id,reversal_id) → payment_reversals(organization_id,id); (organization_id,restoration_id) → payment_restorations(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; UNIQUE parcial(organization_id,resource_kind,attempt_id) WHERE attempt_id IS NOT NULL; igual para reversal_id/restoration_id; payment pode ter aliases comprovados na mesma conta.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Discriminador corresponde exatamente à FK preenchida. Integration account é globalmente única por ambiente/provider/account; compõe identidade canônica. Nunca ligar conta/ambiente diferente ou PSP money com amount divergente. Alias adicional para payment exige mesmo recurso econômico comprovado.

**RLS SELECT/INSERT/UPDATE/DELETE:** família INTEGRATION; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T47 — app.integration_accounts ← E47

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| environment | text | NOT NULL |
| provider_key | text | NOT NULL |
| external_account_id | text | NOT NULL |
| status | text | NOT NULL |
| secret_locator | text | NOT NULL |
| connected_at | timestamptz | NOT NULL |
| revoked_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(environment,provider_key,external_account_id); CHECK(environment IN TEST,LIVE); CHECK(status IN ACTIVE,DISABLED,REVOKED).

**FKs tenant-safe:** somente raiz organization; identities externas conforme contrato. Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** status, secret_locator, revoked_at. Campos não listados são imutáveis depois da criação. Secret em secret manager; secret_locator jamais em DTO MANAGER/WORKER. Conta não muda tenant. Manual não exige row fictícia. Um PSP ativo por organization na V1; conta própria sem split/custódia.

**RLS SELECT/INSERT/UPDATE/DELETE:** família INTEGRATION; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T48 — app.public_capabilities ← E48

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| quote_id | uuid | NOT NULL |
| token_hash | bytea | NOT NULL |
| action | text | NOT NULL |
| expires_at | timestamptz | NOT NULL |
| revoked_at | timestamptz | NULL |
| consumed_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(token_hash); CHECK(action IN VIEW_QUOTE,ACCEPT_QUOTE).

**FKs tenant-safe:** (organization_id,quote_id) → quotes(organization_id,id). Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs; (organization_id,quote_id,expires_at).

**Immutable/UPDATE whitelist:** revoked_at, consumed_at uma vez. Campos não listados são imutáveis depois da criação. 256 bits aleatórios, hash SHA-256 e comparison seguro no BFF. Aceite consome; leitura não consome. ACCEPT só serve à revisão exata; sem portal/conta de customer. Token nunca armazenado puro.

**RLS SELECT/INSERT/UPDATE/DELETE:** família CAP; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T49 — app.command_receipts ← E49

Campos comuns obrigatórios conforme convenção; modo F.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| principal_mode | text | NOT NULL |
| principal_key | text | NOT NULL |
| command_name | text | NOT NULL |
| client_operation_id | uuid | NOT NULL |
| request_hash | bytea | NOT NULL |
| result_kind | text | NOT NULL |
| result_ids | uuid[] | NOT NULL |
| completed_at | timestamptz | NOT NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,principal_mode,principal_key,command_name,client_operation_id); CHECK(principal_mode IN USER,PUBLIC_CAPABILITY,SYSTEM).

**FKs tenant-safe:** somente raiz organization; identities externas conforme contrato. Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** nenhum UPDATE de conteúdo; append-only. Campos não listados são imutáveis depois da criação. Mesma key+hash retorna mesmo resultado; mesma key diferente hash é conflito. IDs são referência de resposta mínima, não substituem FK de negócio. Sem receipt de sucesso antes do commit. Chaves comerciais únicas continuam protegendo retries com outras operation IDs.

**RLS SELECT/INSERT/UPDATE/DELETE:** família RECEIPT; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.

### T50 — app.retention_policies ← E50

Campos comuns obrigatórios conforme convenção; modo M.

| Coluna | PostgreSQL type | Nullability |
|---|---|---|
| data_class | text | NOT NULL |
| policy_version | integer | NOT NULL |
| status | text | NOT NULL |
| minimum_days | integer | NULL |
| raw_days | integer | NULL |
| basis_reference | text | NULL |
| approved_at | timestamptz | NULL |

**PK/uniques/checks:** PK(id), UNIQUE(organization_id,id), FK organization e UNIQUE(organization_id,data_class,policy_version); CHECK(status IN DRAFT,APPROVED,RETIRED); CHECK(minimum_days IS NULL OR minimum_days>=0); CHECK(raw_days IS NULL OR raw_days>0); CHECK(data_class IN FINANCIAL,AUDIT,OPERATIONAL_FILE,ISSUED_DOCUMENT,RAW_PROVIDER,TEMPORARY,EXPORT,BACKUP); CHECK(policy_version>0).

**FKs tenant-safe:** somente raiz organization; identities externas conforme contrato. Reforços abaixo são obrigatórios.

**Indexes:** índices comuns/FKs.

**Immutable/UPDATE whitelist:** campos de configuração somente DRAFT; status/approved_at por aprovação; APPROVED nunca altera prazo/base. Campos não listados são imutáveis depois da criação. Classes FINANCIAL,AUDIT,OPERATIONAL_FILE,ISSUED_DOCUMENT,RAW_PROVIDER,TEMPORARY,EXPORT,BACKUP. Policy sem aprovação impede purge destrutivo de fato canônico. Gate comercial valida prazo/base; não é decisão arquitetural. Raw default operacional 30 dias, temporário 24h; legal hold bloqueia purge.

**RLS SELECT/INSERT/UPDATE/DELETE:** família RETENTION; aplicada individualmente na matriz ao final. **Transaction:** lock organization + aggregate pai; guards específicos abaixo. **Idempotency:** command_receipts e uniques indicados.
## FKs reforçadas e cardinalidades — DB ENFORCED

Além do tenant, estes relacionamentos impedem associação ao pai errado dentro do mesmo tenant:

| Filho | FK exata adicional/substituta | Chave do pai |
|---|---|---|
| quotes.supersedes_id | (organization_id,series_id,supersedes_id) → quotes(organization_id,series_id,id) | UNIQUE já declarado |
| quote_acceptances | (organization_id,series_id,quote_id) → quotes(organization_id,series_id,id) | UNIQUE já declarado |
| checklist_items, material_usages | (organization_id,job_id,visit_id) → visits(organization_id,job_id,id) | UNIQUE já declarado |
| production_quantity_events | (organization_id,order_id,item_id) → production_items(organization_id,order_id,id); (organization_id,order_id,operation_id) → production_operations(organization_id,order_id,id) | UNIQUEs já declarados |
| payment_allocations | (organization_id,payment_id,currency) → payments(organization_id,id,currency); (organization_id,receivable_id,currency) → receivables(organization_id,id,currency) | UNIQUEs já declarados |
| payment_reversals, payment_restorations, financial_corrections | (organization_id,payment_id,currency) → payments(organization_id,id,currency) | UNIQUE já declarado |
| allocation_reversals | (organization_id,payment_id,allocation_id,currency) → payment_allocations(organization_id,payment_id,id,currency) | UNIQUE já declarado |
| allocation_reversals, payment_restorations | (organization_id,payment_id,payment_reversal_id,currency) → payment_reversals(organization_id,payment_id,id,currency) | UNIQUE já declarado |
| receivable_adjustments, payment_attempts | (organization_id,receivable_id,currency) → receivables(organization_id,id,currency) | UNIQUE já declarado |
| financial_corrections.canonical_payment_id | (organization_id,canonical_payment_id,currency) → payments(organization_id,id,currency) | UNIQUE já declarado |
| allocation_reversals.correction_id; payment_allocations.correction_id | (organization_id,payment_id,correction_id,currency) → financial_corrections(organization_id,payment_id,id,currency) | adicionar UNIQUE(organization_id,payment_id,id,currency) em financial_corrections |
| production_quantity_events.original_event_id | (organization_id,order_id,item_id,operation_id,original_event_id) → production_quantity_events(organization_id,order_id,item_id,operation_id,id) | adicionar UNIQUE com essas cinco colunas |
| receivable_adjustments.original_adjustment_id | (organization_id,receivable_id,original_adjustment_id,currency) → receivable_adjustments(organization_id,receivable_id,id,currency) | adicionar UNIQUE com essas quatro colunas |
| payment_observations.supersedes_id | (organization_id,payment_id,supersedes_id) → payment_observations(organization_id,payment_id,id) | adicionar UNIQUE(organization_id,payment_id,id) |

MATCH SIMPLE nas FKs com campo opcional: CHECKs de discriminador abaixo fecham null bypass. Sem FK parcial e sem FK para target_kind/target_id de audit ou IDs de recibo de command: estes são provenance/resposta, nunca referência usada para saldos/autorização.

CHECKs de shape — DB ENFORCED:

* service_requests: status CONVERTED ⇔ converted_at não null e num_nonnulls(converted_series_id,converted_job_id,converted_order_id)=1; demais estados exigem todos null.
* quote_acceptances: converted_at não null ⇔ num_nonnulls(converted_job_id,converted_order_id)=1; nunca ambos. Cada destino também UNIQUE parcial `(organization_id,converted_job_id)` / order. O inverso entre tabelas de origem/destino é validado na transaction.
* recurrence_occurrences: CONVERTED ⇔ converted_at e exatamente um dos três destinos; DISMISSED exige dismissed_at/reason; SNOOZED exige snoozed_until≥nominal_due_date; restantes não têm destino. Datas nominais/identity sempre imutáveis.
* quotes: DRAFT exige sent_at/hash/snapshot null; demais exigem não null. valid_until não null ao enviar e >sent_at; hash corresponde ao snapshot canônico validado pelo command. Total/itens somados não é CHECK de row.
* receivables: origin_kind MANUAL exige três source IDs null; QUOTE somente source_quote_id; JOB somente source_job_id; PRODUCTION_ORDER somente source_order_id. origin_key igual UUID textual da fonte para origens não manuais, por CHECK com cast seguro. recurrence_occurrence não pode ser fornecida arbitrariamente.
* financial_corrections: VOID_DUPLICATE exige canonical_payment_id não null e distinto de payment_id; demais exigem canonical_payment_id null.
* production_quantity_events: COMPENSATION ⇔ original_event_id não null; exceções COMPENSATION,FINAL_LOSS,SCOPE_REDUCTION exigem reason não vazio.
* receivable_adjustments: ADJUSTMENT_REVERSAL ⇔ original_adjustment_id não null; original não pode ser ADJUSTMENT_REVERSAL (checagem de relação na transaction).
* payment_observations: FEE_KNOWN exige fee_minor não null e available_at null; SETTLEMENT exige available_at não null e fee_minor null; outras ambos null. DISPUTE_OPEN/CLOSED exigem dispute_reference; closed não implica reversal/restoration. Todos têm evidence_reference.
* external_references: enum resource_kind escolhe a única FK do mesmo nome sem ambiguidade. Um external_resource_id de PAYMENT identifica o recebimento, ATTEMPT identifica instrumento; não compartilhar namespace erroneamente.
* organizations: status/access_state válidos; access_state IN ENABLED,SUSPENDED,CLOSED; não há trial automático. Membership ativa requer activated_at; REVOKED/SUSPENDED não apaga identidade.
* stored_objects READY exige actual_bytes>0, actual_bytes≤reserved_bytes, detected_mime/checksum/ready_at não null; DELETED exige deleted_at. Claim status CLAIMED exige token/lease não null; outros estados têm token/lease null (generation preservada). attempts e generation não decrescem.
* audit actor: USER tem somente actor_user_id; PUBLIC_CAPABILITY somente capability_id; SYSTEM somente system_operation. Correlation/client_operation reais obrigatórios. actor_user_id e invitations.recipient_user_id, se presentes, referenciam auth.users(id) ON DELETE RESTRICT; não confundir com tenant FK.

APPLICATION TRANSACTION ENFORCED: local/contact pertence ao customer do trabalho; customer da série/revisão/receivable/lineage coerente; supersedes é revisão imediatamente anterior e nunca self; escala/unidade de quantity event igual ao item; ciclo de correção/restoration impossível (sempre original existente, nunca self/compensação de compensação); comparação de amount/data/account PSP com evidência autoritativa; autorização de terceiro; regras agregadas de quantidade e dinheiro. Snapshot JSONB não substitui colunas monetárias/quantidades/estados/data de analytics.

## Modelo SQL de autoridade e RLS

### Roles e contexto

Roles SQL distintas no mesmo monólito: `app_user_runtime`, `app_public_runtime`, `app_system_runtime`, todas LOGIN ou credencial de conexão mapeada, NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS, não owners nem membros da migration role. Uma role `app_migrator` separada possui objetos/aplica migrations, sem uso em requests. Default privileges revogam PUBLIC; nenhum grant direto aos roles Supabase anon/authenticated para tabelas app. RLS ENABLE e FORCE em todas as 50 tabelas. Views `WITH(security_invoker=true)`; acesso a view requer grants/RLS nas tabelas base. RLS não é column-level: DTO seguro é obrigatório e campos secretos não entram em views operacionais.

Cada transaction no MESMO handle define por bind parameters `set_config('app.mode',mode,true)`, `app.organization_id`, `app.user_id` OU `app.capability_id` OU `app.system_operation`, `app.claim_id`, `app.claim_token`, `app.claim_generation`, `app.command_name`. Campos inaplicáveis são string vazia, nunca reaproveitados. Helpers de parse retornam NULL para ausente/vazio/formato inválido; não lançam fallback permissivo. Authorization base sempre `context_is_valid() AND organization_id=context_org()`. Um modo válido tem exatamente um principal e role SQL correspondente; `session_user`/role de conexão não pode virar outro modo por SET LOCAL. Runtime não tem SET ROLE para roles superiores.

USER: BFF valida sessão Supabase no servidor, resolve tenant explícito e revalida membership ativa e role na transaction; current_role vem de membership, nunca valor de client/JWT role não verificado. Policies repetem lookup de membership via helper seguro. PUBLIC_CAPABILITY: BFF valida token, extrai quote+tenant da row resolvida e confere validade/revogação; nenhuma organization do request vira autoridade. SYSTEM: route autenticada mapeia conta de integração ou faz claim de row durável; contexto deriva desse resultado, não payload do PSP.

SQL contratual de uma policy (substituir `P` exatamente pelo predicado da família/row):

```sql
CREATE POLICY t_select ON app.t FOR SELECT TO app_user_runtime, app_public_runtime, app_system_runtime
 USING (app_private.context_is_valid() AND organization_id=app_private.context_org() AND P_SELECT);
CREATE POLICY t_insert ON app.t FOR INSERT TO app_user_runtime, app_public_runtime, app_system_runtime
 WITH CHECK (app_private.context_is_valid() AND organization_id=app_private.context_org() AND P_INSERT);
CREATE POLICY t_update ON app.t FOR UPDATE TO app_user_runtime, app_public_runtime, app_system_runtime
 USING (app_private.context_is_valid() AND organization_id=app_private.context_org() AND P_UPDATE_OLD)
 WITH CHECK (app_private.context_is_valid() AND organization_id=app_private.context_org() AND P_UPDATE_NEW);
```

DELETE só tem policy para quote_items DRAFT e comando RemoveDraftQuoteItem com O/M; nas outras tabelas sem policy DELETE e sem grant DELETE. `P_UPDATE_NEW` repete autorização/shape da row nova; trigger imutável impede mover IDs/pais. Todas condições de modos são OR de branches explicitamente listados, cada branch começa com modo e role SQL corretos. Ausência de branch = FALSE. Policy permite classe de comando; application service valida argumentos/guard e coluna permitida. Não existe policy USING(true) de runtime.

### Helpers estreitos sem recursão RLS

`context_org/context_user/context_mode` apenas parseiam GUC, SECURITY INVOKER. Helpers SECURITY DEFINER necessários têm owner NOLOGIN `app_authz_reader`, NOBYPASSRLS e não owner de tabelas; `search_path=pg_catalog` e todas referências qualificadas; EXECUTE revogado de PUBLIC. Role reader tem SELECT só colunas necessárias e policies separadas `TO app_authz_reader`, sem chamar helpers recursivos. Predicado dessas policies: tenant=context_org e identidade/contexto relevante; membership lookup pode ler somente current user no tenant, assignments somente membership desse user, capability somente context_capability, inbox/outbox somente claim_id+token+generation, integration account somente ID autenticado. ORGANIZATION lê apenas tenant atual. Isso elimina membership→membership recursion, sem bypass global.

Helpers autorizadores definidos, com resultado booleano/dados mínimos e sem SQL dinâmico:

| Helper | Inputs/resultado | Predicado obrigatório |
|---|---|---|
| active_role() | nenhum; OWNER/MANAGER/WORKER ou NULL | membership(organization_id=context_org,user_id=context_user,status=ACTIVE), organization não CLOSED e acesso permitido |
| assigned_job(job_id) | boolean | membership ativa; job_assignment ativo OU visit_assignment ativo em visita do job; contexto completo de job somente via job_assignment, contexto mínimo via visita |
| assigned_visit(visit_id) | boolean | visit_assignment ativo OU job_assignment ativo para o job exato |
| assigned_operation(operation_id) | boolean | responsible_membership_id igual à membership ativa do usuário |
| capability_allows(quote_id,action) | boolean | ID da capability, hash previamente validado pelo BFF, quote exata, action, now<expires_at, revoked_at null; ACCEPT consumed null exceto receipt idempotente |
| system_claim_allows(target_id,command) | boolean | operação allowlisted, claim atual em inbox/outbox, tenant exato e lineage/conta do target; recebíveis relacionados validados pelas FKs/command |

Para CRM/Field, SQL row selectors são EXISTS com FKs tenant-safe: customer visível a W quando existe job atribuído desse customer OU operation atribuída em order desse customer; contact ainda exige operational_visible; service_location somente local do job atribuído. Job assignment permite todas visits do job; visit-only permite job header mínimo, aquela visit, materiais/checklist/anexos da própria visit. Produção: order/items somente das operações atribuídas; W não recebe toda fila de operações de terceiros. `assigned_job` não autoriza automaticamente material/checklist de outras visitas para visit-only. O predicado distingue as duas rotas, sem boolean genérico que amplie escopo.

Bootstrap é estreito e não altera o fail-closed de queries tenant-owned comuns: três funções com owner NOLOGIN `app_bootstrap`, não bypass, grants/policies específicos ao nome da função/contexto de bootstrap controlado. `list_my_organizations(verified_user)` retorna SOMENTE IDs/nome/role de memberships desse usuário após sessão validada, sem arbitrary tenant scan. `create_organization(verified_user,validated_settings,operation_id)` insere nova raiz e OWNER do mesmo usuário atomicamente e audit; limites administrativos iniciais vêm de configuração do servidor, nunca de args do cliente. `accept_invitation(token_hash,verified_user,verified_email)` resolve uma única row por hash e identidade, bloqueia invitation/organization, revalida expiração e insere/reativa membership sem escalonar role de membro já ativo. EXECUTE somente app_user_runtime; validadores ficam no BFF confiável, fronteira admitida pelo Freeze §8. Sem função de impersonação, role switch ou SQL genérico. Tais funções não retornam hashes/secrets.

Bootstrap de PUBLIC: resolver hash só retorna ID/tenant/revisão/action se não expirada/revogada; EXECUTE apenas app_public_runtime. Descoberta SYSTEM: helper só lista/claim filas vencidas com limite e leases, retornando tenant/id/token/generation, sem dados de negócio. Role helper `app_queue_claim` NOLOGIN/NOBYPASSRLS, grants em inbox/outbox e policies específicas por status/lease; não pode consultar Finance. Conta autenticada de webhook é resolvida por identidade global environment/provider/account e autenticação do adapter; sem enumerar secrets em função pública. Operação SYSTEM não depende de owner humano inventado.

### Allowlist SYSTEM

| Operação | Linhas/commands permitidos |
|---|---|
| WEBHOOK_INGEST | uma integration_account autenticada e INSERT inbox, sem Finance |
| PAYMENT_APPLY / RECONCILE | claim inbox/outbox da conta, referências/attempt/payment e fatos relacionados, audit/receipt; nenhuma alteração CRM/membership |
| RECURRENCE | rule ativa identificada por mensagem durável, inserir occurrences e avançar cursor, audit/receipt; sem criar payment |
| PDF / IMAGE | objeto reservado e aggregate da mensagem, finalize/link, audit; sem alterar conteúdo comercial selado |
| OUTBOX_DELIVER | mensagem claimada, mark status; nenhum comando financeiro arbitrário |
| RETENTION | policy aprovada e objetos/raw elegíveis, redaction auditável; nenhum deletion de fatos financeiros |
| PLATFORM_ACCESS / PLATFORM_RETENTION | organização explicitamente selecionada por operação administrativa autenticada e auditada; somente configuração administrativa/policy, sem recebimentos |

Cada query/mutation reassenta contexto local após BEGIN; pooling nunca reutiliza sessão/claims. Prepared statements persistentes incompatíveis com transaction pooling desabilitados, mantendo binds seguros. Acesso a tenant suspenso restringe a OWNER/SYSTEM leitura de configuração/recuperação administrativa, sem operação financeira até reativação; USER ativo não implica autorização em CLOSED. P/S não contornam bloqueio administrativo salvo reconciliation de fatos já ocorridos e retenção autorizada.

## Famílias RLS e aplicação por tabela

O/M/W/P/S = OWNER/MANAGER/WORKER/PUBLIC_CAPABILITY/SYSTEM, sempre submetidos aos predicados anteriores. Esta matriz contém 20 famílias sem criar roles de produto adicionais. Matriz por tabela abaixo aplica exatamente uma família primária; condições de pai/objeto são conjunções, não policies permissivas adicionais.

| Família | SELECT | INSERT | UPDATE (USING + WITH CHECK) | DELETE |
|---|---|---|---|---|
| ORG | O/M; W somente DTO nome/timezone/perfis; SYSTEM escopo autorizado | bootstrap estreito | O configuração; S PLATFORM_ACCESS acesso/plano | DENY |
| MEM | O/M equipe mínima; W própria membership; helper bootstrap lista somente memberships próprias | O ou AcceptInvitation validado | O com last-owner guard | DENY |
| INV | O; destinatário somente resolver token verificado | O | O revoga; USER destinatário aceita por helper estreito | DENY |
| CRM | O/M; W contexto mínimo via assignment ativo | O/M | O/M | DENY |
| SALES | O/M | O/M; S RECURRENCE apenas occurrences/geração | O/M; S RECURRENCE apenas cursor/status de ocorrência vencida | DENY |
| QUOTE | O/M; P revisão/itens da capability VIEW_QUOTE ou ACCEPT_QUOTE | O/M | O/M sob série e selagem | O/M apenas quote_items de DRAFT |
| ACCEPT | O/M; P somente recibo do próprio aceite | O/M ou P ACCEPT_QUOTE válida | O/M preenche destino uma vez | DENY |
| FIELD | O/M; W rows atribuídas + projeção sem custo | O/M; W somente material_usages no próprio escopo, nunca cria job/visit/checklist definition | O/M; W Start/CompleteVisit, checklist, operational_note/material próprio autorizado | DENY |
| ASSIGN | O/M; W próprio assignment | O/M | O/M somente revogação | DENY |
| TEXTILE | O/M; W operação própria e contexto mínimo da order/item | O/M | O/M; W Start/CompleteOperation própria, sem skip/assignment/escopo | DENY |
| QEVENT | O/M; W evento da operação própria | O/M; W GOOD/LOSS/REWORK_OPEN/REWORK_PASS/REWORK_RESOLVE próprios; sem DELIVERY/SCOPE_REDUCTION/COMPENSATION/FINAL_LOSS | DENY | DENY |
| FIN | O/M; S PAYMENT_APPLY/RECONCILE apenas escopo validado | O/M; S PAYMENT_APPLY/RECONCILE com conta/claim | O/M ou S somente tabelas mutáveis/colunas permitidas | DENY |
| OBJECT | O/M dentro visibilidade; W somente READY ou reserva própria atribuída; P PDF READY da revisão autorizada | O/M; W reserva operacional atribuída; S PDF/IMAGE com origem comprovada | S finalize/purge; O/M/W somente comandos de lifecycle autorizados | DENY |
| LINK | conjunção acesso ao objeto E ao aggregate | O/M; W vínculo operacional atribuído; S PDF/IMAGE | DENY | DENY |
| AUDIT | O; M trilha operacional sem secrets; W/P sem leitura ampla | S append ou USER/P para audit do próprio command no mesmo commit | DENY ordinário; S RETENTION somente redaction PII autorizada | DENY |
| ASYNC | S claim autorizado; O/M DTO de status sem raw; W/P DENY | produtor USER O/M de commands permitidos; P side effect do aceite; S escopo específico | S com claim atual; O replay via command gera audit e troca status sem novo identity | DENY |
| INTEGRATION | O configuração; M somente metadata status provider sem secret_locator; S conta autorizada | O em contas; O/M/S bind identity após evidência | O em contas; external_references append-only | DENY |
| CAP | O/M metadata sem token_hash; P somente própria capability por resolver | O/M | O/M revoga; P ACCEPT consome própria capability | DENY |
| RECEIPT | somente mesmo modo/principal; O/M não vê receipt de outro principal por default | mesmo principal e tenant do command | DENY | DENY |
| RETENTION | O; S RETENTION; M somente label/status de policy | S PLATFORM_RETENTION; O pode registrar draft | S PLATFORM_RETENTION aprova; O só draft | DENY |

### Matriz por tabela (policies tenant-owned)

Em cada célula, `família.op` é substituição exata pela matriz acima e pelos selectors de row; DENY tem nenhum grant/policy. UPDATE ainda exige whitelist da tabela.

| Tabela | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| organizations | ORG.SELECT | ORG.INSERT | ORG.UPDATE | DENY |
| memberships | MEM.SELECT | MEM.INSERT | MEM.UPDATE | DENY |
| invitations | INV.SELECT | INV.INSERT | INV.UPDATE | DENY |
| customers | CRM.SELECT | CRM.INSERT | CRM.UPDATE | DENY |
| contacts | CRM.SELECT | CRM.INSERT | CRM.UPDATE | DENY |
| service_locations | CRM.SELECT | CRM.INSERT | CRM.UPDATE | DENY |
| service_requests | SALES.SELECT | SALES.INSERT | SALES.UPDATE | DENY |
| catalog_items | SALES.SELECT | SALES.INSERT | SALES.UPDATE | DENY |
| quote_series | SALES.SELECT | SALES.INSERT | SALES.UPDATE | DENY |
| quotes | QUOTE.SELECT | QUOTE.INSERT | QUOTE.UPDATE | DENY |
| quote_items | QUOTE.SELECT | QUOTE.INSERT | QUOTE.UPDATE | QUOTE.DELETE_DRAFT_ITEM |
| quote_acceptances | ACCEPT.SELECT | ACCEPT.INSERT | ACCEPT.UPDATE | DENY |
| jobs | FIELD.SELECT | FIELD.INSERT | FIELD.UPDATE | DENY |
| visits | FIELD.SELECT | FIELD.INSERT | FIELD.UPDATE | DENY |
| job_assignments | ASSIGN.SELECT | ASSIGN.INSERT | ASSIGN.UPDATE | DENY |
| visit_assignments | ASSIGN.SELECT | ASSIGN.INSERT | ASSIGN.UPDATE | DENY |
| checklist_items | FIELD.SELECT | FIELD.INSERT | FIELD.UPDATE | DENY |
| material_usages | FIELD.SELECT | FIELD.INSERT | FIELD.UPDATE | DENY |
| production_orders | TEXTILE.SELECT | TEXTILE.INSERT | TEXTILE.UPDATE | DENY |
| production_items | TEXTILE.SELECT | TEXTILE.INSERT | TEXTILE.UPDATE | DENY |
| production_operations | TEXTILE.SELECT | TEXTILE.INSERT | TEXTILE.UPDATE | DENY |
| production_quantity_events | QEVENT.SELECT | QEVENT.INSERT | DENY | DENY |
| receivables | FIN.SELECT | FIN.INSERT | DENY | DENY |
| payment_attempts | FIN.SELECT | FIN.INSERT | FIN.UPDATE | DENY |
| payments | FIN.SELECT | FIN.INSERT | DENY | DENY |
| payment_allocations | FIN.SELECT | FIN.INSERT | DENY | DENY |
| payment_reversals | FIN.SELECT | FIN.INSERT | DENY | DENY |
| allocation_reversals | FIN.SELECT | FIN.INSERT | DENY | DENY |
| payment_restorations | FIN.SELECT | FIN.INSERT | DENY | DENY |
| financial_corrections | FIN.SELECT | FIN.INSERT | DENY | DENY |
| receivable_adjustments | FIN.SELECT | FIN.INSERT | DENY | DENY |
| payment_observations | FIN.SELECT | FIN.INSERT | DENY | DENY |
| reconciliation_cases | FIN.SELECT | FIN.INSERT | FIN.UPDATE | DENY |
| recurrence_rules | SALES.SELECT | SALES.INSERT | SALES.UPDATE | DENY |
| recurrence_occurrences | SALES.SELECT | SALES.INSERT | SALES.UPDATE | DENY |
| stored_objects | OBJECT.SELECT | OBJECT.INSERT | OBJECT.UPDATE | DENY |
| quote_attachments | LINK.SELECT | LINK.INSERT | DENY | DENY |
| job_attachments | LINK.SELECT | LINK.INSERT | DENY | DENY |
| visit_attachments | LINK.SELECT | LINK.INSERT | DENY | DENY |
| production_order_attachments | LINK.SELECT | LINK.INSERT | DENY | DENY |
| production_operation_attachments | LINK.SELECT | LINK.INSERT | DENY | DENY |
| payment_attachments | LINK.SELECT | LINK.INSERT | DENY | DENY |
| audit_events | AUDIT.SELECT | AUDIT.INSERT | AUDIT.REDACT_ONLY | DENY |
| webhook_inbox | ASYNC.SELECT | ASYNC.INSERT | ASYNC.UPDATE | DENY |
| outbox_messages | ASYNC.SELECT | ASYNC.INSERT | ASYNC.UPDATE | DENY |
| external_references | INTEGRATION.SELECT | INTEGRATION.INSERT | DENY | DENY |
| integration_accounts | INTEGRATION.SELECT | INTEGRATION.INSERT | INTEGRATION.UPDATE | DENY |
| public_capabilities | CAP.SELECT | CAP.INSERT | CAP.UPDATE | DENY |
| command_receipts | RECEIPT.SELECT | RECEIPT.INSERT | DENY | DENY |
| retention_policies | RETENTION.SELECT | RETENTION.INSERT | RETENTION.UPDATE | DENY |
## Transações, locks e enforcement de invariants

### Protocolo financeiro único L-FIN — APPLICATION TRANSACTION ENFORCED

Isolation READ COMMITTED com locks explícitos. TODOS os writers financeiros adquirem primeiro `organizations(id) FOR UPDATE` do tenant. É uma serialização deliberadamente simples do financeiro por tenant no baixo volume V1, impedindo phantoms/novas allocations e descoberta incompleta de linhas. Em seguida `integration_accounts` envolvidas em ordem UUID; `payments` em ordem UUID; `receivables` em ordem UUID; facts de origem (reversal/allocation/adjustment) em ordem tipo fixo e UUID. Account row não é obtida previamente em transaction longa; lookup autenticado externo é leitura e se revalida depois do lock raiz. Nenhuma chamada de rede sob esses locks.

Após lock raiz, resolver conjunto completo de payments/receivables/fatos afetados, reler estado e valores, validar idempotência/identidade, adquirir locks na ordem e calcular todas as invariants com aritmética exata. Escrever fatos+audit+receipt+outbox e marca PROCESSED do inbox claimado no mesmo commit. Revalidar G/R/A/U, O, limites das origens, conta/moeda e versão antes do commit. Todos os commands financeiros, inclusive write-off/cancel/correção/reconciliação, usam a mesma raiz. Lock em payment isolado não basta. Deadlock/serialization failure faz rollback completo e retry com a mesma operation key; erro de guard não é retry automático com argumentos alterados.

Claims de fila são transactions curtas separadas: não segurar lock inbox/outbox ao entrar em L-FIN. Finalização relê token/generation; se claim mudou, rollback dos fatos. Organização bloqueada protege writes novas; condição de claim impede worker obsoleto. Lock de fila para marcar processado é adquirido por último, nenhum outro processo mantém lock de fila esperando organization. Requisições de efeitos PSP são outbox; observar resultado confirmado é transaction distinta, sem promessa exactly-once remoto.

| Invariant | DB ENFORCED | APPLICATION TRANSACTION ENFORCED |
|---|---|---|
| FIN-01 G,R,A,U e U≥0 | amounts/types positivos e precisos, FKs, append-only | L-FIN soma fatos; R≤G, A≥0, U≥0; correção duplicata com G efetivo=0 |
| FIN-02 allocation≤U e≤O | mesma moeda/tenant por FK composta | L-FIN calcula saldos de payment e dívida imediatamente antes |
| FIN-03 reversal r e faixa x | reversal/allocation links mesmo payment/moeda, causa XOR | 0<r≤G−R; max(0,r−U)≤x≤min(r,A); atomicidade |
| FIN-04 limite allocation reversal | valor positivo e origem FK | Σretiradas de cada allocation≤original; por reversal MONEY Σretiradas≤r |
| FIN-05 restoration | reversal FK no mesmo payment/moeda | Σrestorations≤reversal original; aumenta U, não altera G nem antigas allocations |
| FIN-06 O e ajustes/write-off | amount>0; tipo/origem FK | crédito/baixa≤O; reversal de ajuste≤saldo original; O=P+D−C−W−Ar≥0 antes de clamp |
| FIN-07 identidade canônica | account UNIQUE global; external_reference UNIQUE por conta/recurso; receipt unique | mesmo evento econômico vincula payment único; heurística somente caso pendente |
| FIN-08 correção sem cash | tabela distinta, causa XOR, VOID_DUPLICATE único e FK canônico | amount≤origem; invalidado R=0 e A=0 ao commit; REALLOCATE release=novas allocations=x; sem outbox refund |
| FIN-09 confirmação/fee/settlement/dispute | tabelas/fields distintos, observações append-only | mapper valida recurso, fee não afeta principal/O; pending dispute sem R |
| FIN-10 provider/event/claim | inbox/external_reference uniques; CAS de token/generation | prova autenticada ambiente/conta, revalidação de amount/currency, fora de ordem sem regressão |
| FIN-11 origem receivable | unique origem/parcelamento + discriminador | impedir emissão duplicada do mesmo compromisso por trocar tipo: definir origem comercial escolhida uma vez no command receipt e validar quote→job chain |
| QUOTE-01 aceite/conversão | unique series acceptance; uniques de destino; conteúdo selado | lock série, eligibility, valid_until, mesmo customer, conversão XOR idempotente |
| FIELD-01 completion | estados/shape/FKs de visitas | lock job; visitas encerradas+entrega/checklist/evidência; sem conclusão vazia; cancel não mexe Finance |
| TEXTILE-01 conservação | positivo, mesma order/item/op, append-only | lock order, equações 02, todos itens, compensação limitada e downstream preservado |
| REC-01 nominal | unique rule/nominal, nominal immutable | lock rule para geração/edição; lock occurrence conversão; lineage exata |
| ACCESS-01 isolamento | RLS FORCE, tenant FKs, grants | BFF valida sessão/mode, DTO mínimo; Storage/cache independentes |
| ACCESS-02 owner/convite | unique membership/token, roles enum | lock organization e convite; last owner e destinatário verificados |
| STORAGE-01 quota/selagem | status/bytes/hash, immutable key, FKs de vínculo | lock org→job/order→object, reserva atômica, inspeção bytes e associação única |

Somas entre linhas NÃO são descritas como CHECK. Os invariants agregados dependem do application transaction service único e de impedir writers paralelos fora dele. Banco rejeita formatos/relações/updates ilegais, mas SQL arbitrário no BFF totalmente comprometido está fora da garantia, como reconhece o Freeze. Testes de integração usam roles runtime reais; não afirmar que testes de unit substituem prova de RLS/pooler.

Outras boundaries: organização → quote_series → quote/acceptance para Send/Accept/Convert; organização → job → visits/checklist para transições; organização → production_order → items/operations/events para quantidade; organização → rule → occurrence para geração/conversão. Se um command toca execução e finanças, L-FIN ocorre antes dos locks de execução, nunca ordem inversa. Command de execução não emite receivable automaticamente. Mínimos 1..N (quote_series/revisão, order/items/operations) usam constraint triggers DEFERRABLE INITIALLY DEFERRED contando filhos no commit sob lock pai — DB ENFORCED para mínimo estrutural; critérios de release/conclusão continuam application.

### Defaults async fechados

Batch máximo 20, orçamento de invocation 45s, chamada externa timeout 10s, lease 90s, no máximo uma renovação de 90s com token atual. Retry transitório máximo 8 tentativas, atrasos base 15s,30s,60s,120s,240s,480s,900s com jitter uniforme 0–20%; próxima available_at persistida. Falha permanente/schema inválido → TERMINAL; efeito financeiro externo incerto → RECONCILIATION sem resend cego. Replay mantém identidade/key/generation crescente, mantém attempts cumulativo; retry_limit inicial=8. Replay autorizado define retry_limit=attempts+8, preservando contador e audit. attempts incrementa no claim e novo claim exige attempts<retry_limit, salvo takeover de lease da mesma tentativa que também consome nova tentativa. Cache de dashboards desabilitado inicialmente; se habilitado TTL≤30s e permission key completa.

### Storage independente

Policies de `storage.objects` não recebem GUC da conexão Drizzle. Em cada INSERT/SELECT/UPDATE/DELETE, derivam user de JWT validado por Storage e consultam metadata+vínculo+membership/assignment atual via helper estreito com RLS própria. Não usar service_role como data layer/upload proxy irrestrito. Prefixo organizacional da key só organiza; não autoriza.

| Operação de bytes | Predicado independente |
|---|---|
| INSERT | reserva PENDING existente, key/bucket exatos, uploader=auth.uid por membership, aggregate atribuído/role, não expirada, limites reservados; sem upsert |
| SELECT | stored_object READY, vínculo explícito e visibilidade permitida; W só assignment atual; capability pública usa URL assinada emitida pelo BFF após validação da revisão |
| UPDATE | FALSE para bytes; substituição sempre nova reserva/key; metadata técnica de provider só processo delimitado que não muda bytes READY |
| DELETE | somente rotina retention/purge autenticada com policy/hold validado; nenhum delete ordinário de OWNER/MANAGER/WORKER |

Signed URL de download TTL 120s, upload até 300s limitado pela expiração da reserva (15min); já emitida pode valer até TTL. Uso server-side delimitado para assinatura não permite servir key recebida arbitrariamente: helper resolve stored_object autorizado e cria URL só para essa key. Se provider não consegue impor grant exato em operação administrativa, adapter recusa caminho geral e exige wrapper estreito revisado. PAYMENT_RECEIPT exige payment_attachments e visibility MANAGEMENT; JOB_PDF exige job_attachments. Capability pública só lê QUOTE_PDF da sua revisão, nunca comprovante financeiro. Associações reservadas são criadas junto à reserva antes do upload para viabilizar policy; READY não pode ficar sem vínculo. Contagem quota inclui PENDING+READY não removidos, no máximo 50 por job/order (inclui vínculos em visitas/operações filhos). Limites entrada: imagem 12 MiB, PDF 15 MiB; demais documentos não habilitados inicialmente; image decode≤40MP e saída≤2048px, orçamento 10s. PDF servido como attachment. bytes/raw purge não apaga metadata/dedupe mínimos; audit e DB↔object manifest preservados conforme Freeze.

## Views contratuais e autorização de campos

Views security_invoker propostas (não são tabelas adicionais): `payment_balances`, `receivable_balances`, `canonical_payment_facts`, `quote_opportunities`, `production_item_balances`, `recurrence_lineage`. Cada uma agrupa fatos antes de joins; financial views O/M somente. Sem uso de security_definer views para contornar RLS.

Para WORKER, BFF usa SELECT de colunas nomeadas: customer nome/contato operacional; job título/endereço/descrição operacional sem origens financeiras; visit agenda/notas; material descrição/unidade/quantidade sem cost_minor; production operação/item/quantidade/prazo. O banco filtra rows; servidor é responsável por não selecionar/serializar campos fora do DTO. Providers/secrets/token_hash/raw payload nunca entram em DTO de operação. Views invoker não substituem grants de coluna, pois runtime confiável compartilha requests de várias roles de produto; isso é limite explícito, não alegação de column-RLS.

## Verificação contratual exigida para futuras migrations

Isolamento: A/B e usuário com dois tenants; falta/vazio/valor inválido de contexto; troca de modo; conexão reutilizada/rollback/savepoint; membership revogada; FK cross-tenant e intra-tenant pai errado; quote público e storage/caches; W visit-only não ganha job inteiro; MANAGER financeiro permitido e secret negado. Todos com pooler/roles reais. Finance: goldens 04 e corridas allocation/refund/write-off/restoration sob L-FIN. Imutabilidade: update/delete de facts, alteração do snapshot e overwrite READY recusados. Claim antigo não pode finalizar ou gravar fato; raw purge preserva dedupe.

## Precisões finais da revisão cruzada

### Checks e guards de estados

DB ENFORCED: jobs.status=READY exige ready_at; IN_PROGRESS/COMPLETED exige started_at e ready_at; ON_HOLD exige ready_at e started_at pode ser null se pausado ainda em preparação; COMPLETED exige completed_at e delivery_acknowledged_at; CANCELLED exige cancelled_at; tempos presentes obedecem ready_at≤started_at≤completed_at. visits.COMPLETED exige started_at/completed_at/closed_at presentes, started_at≤completed_at e closed_at=completed_at; NO_SHOW/CANCELLED exige closed_at e completed_at NULL. production_orders fora DRAFT/CANCELLED exige ready_at; IN_PROGRESS/ON_HOLD/READY_FOR_DELIVERY/DELIVERED exige started_at; READY_FOR_DELIVERY/DELIVERED exige ready_for_delivery_at; DELIVERED exige delivered_at; cancelled exige cancelled_at. operations COMPLETED exige started_at/completed_at; SKIPPED exige skipped_at/skip_reason/skip_effect=BYPASS_NO_OUTPUT; IN_PROGRESS exige started_at/responsible_membership_id. Campos mutuamente exclusivos de terminal são checked; casos não terminais não podem carregar timestamps de conclusão. Invitation ACCEPTED exige accepted_at e accepted_membership_id; demais não aceitas exigem ambos NULL. Retention APPROVED exige approved_at/basis_reference. Texto/enum de members/estado administrativo usa os valores fechados de 02.

APPLICATION TRANSACTION ENFORCED: cronológica entre tabelas de fatos (allocation após payment/receivable, reversal após confirmação, restoration após reversal, adjustment reversal após original, correção após origem); shape de estado não substitui graph de transição listado em 02. Conclusão de job exige guards completos, e StartVisit requer job IN_PROGRESS: V1 não inicia job automaticamente por WORKER. O/M StartJob ocorre antes. Membership owner transfer promove alvo ativo primeiro e só depois rebaixa origem no mesmo lock/transaction, evitando perder autoridade no meio da operação. Há pelo menos um OWNER ativo ao commit.

FIRST/RETURN: sob lock de job, ScheduleVisit usa FIRST quando ainda não houve serviço e não existe outra FIRST não encerrada; demais são RETURN. Depois de NO_SHOW/CANCELLED sem serviço, uma substituta pode ser FIRST. StartVisit revalida e pode ajustar kind ainda SCHEDULED antes de selar. Criar UNIQUE parcial em visits `(organization_id,job_id) WHERE kind='FIRST' AND status IN ('SCHEDULED','IN_PROGRESS','COMPLETED')` protege uma FIRST ativa/realizada por job. Visita de retorno em novo job de garantia é FIRST do novo compromisso.

Money CHECK exato geral: `(amount_col BETWEEN 0 AND 9000000000000000)` e `amount_col>0` onde declarado; NULL só quando permitido. Quantity CHECK exclui explicitamente NaN: `(q <> 'NaN'::numeric AND q>0)`; NUMERIC(18,6) não comporta infinities, e a aplicação rejeita NaN/infinities antes de cast. Date/time finitos usam `isfinite(col)` quando não null. Quantidade acima da escala é rejeitada ANTES do cast que arredondaria: row CHECK não detecta sozinho uma entrada já truncada. VARCHAR limites viram `CHECK(length(col)≤N)` sobre TEXT, sem truncamento.

### Cadeias de observação e unicidade semântica

Em payment_observations, além de UNIQUE(organization_id,payment_id,kind,evidence_reference), criar UNIQUE parcial `(organization_id,payment_id,supersedes_id) WHERE supersedes_id IS NOT NULL`, impedindo fork da cadeia. Criar UNIQUE parcial para raiz: `(organization_id,payment_id,(CASE WHEN kind IN ('DISPUTE_OPEN','DISPUTE_CLOSED') THEN 'DISPUTE' ELSE kind END),(COALESCE(dispute_reference,''))) WHERE supersedes_id IS NULL`. DB garante uma raiz e um sucessor por nó; L-FIN exige supersedes da cabeça atual do MESMO grupo/dispute_reference. IDs externos de versão/recurso no evidence_reference são validados no adapter e normalizados como prova do mesmo efeito, não apenas event key. Não inferir a cabeça por maior status textual nem last webhook arrival.

### Compatibilidade entre row locks e append-only/RLS

`SELECT ... FOR UPDATE` exige privilégios de UPDATE no PostgreSQL. Portanto, o runtime não executa esse SQL diretamente em facts F sem UPDATE grant, nem na raiz organization quando o ator é MANAGER/WORKER/SYSTEM sem permissão de editar configuração. L-FIN e os demais protocolos mantêm os MESMOS row locks e ordem, obtidos por helpers estreitos de locking; não se concede UPDATE financeiro ao runtime para viabilizar locks.

Criar role NOLOGIN `app_row_locker`, NOBYPASSRLS, sem ownership/membership da migration, com SELECT e UPDATE(id) SOMENTE em organizations, integration_accounts, payments, receivables, payment_allocations, payment_reversals, payment_restorations, financial_corrections, receivable_adjustments e stored_objects. Policies SELECT/UPDATE `TO app_row_locker` exigem contexto válido e organization atual, mais autorização do command: organization/root para USER ativo em command operacional autorizado, P aceite próprio ou S allowlisted; tabelas financeiras somente O/M ou S PAYMENT_APPLY/RECONCILE da conta/claim validada; objeto somente escopo de uso autorizado. Papel NÃO pode ser assumido pelo runtime. Triggers de imutabilidade continuam rejeitando qualquer UPDATE/DELETE real em facts; possuir UPDATE(id) para row lock não permite mudar o id.

Helpers SECURITY DEFINER `lock_organization()` sem organization arbitrária e `lock_financial_rows(kind,ids uuid[])` com enum de tipo FECHADO (ACCOUNT,PAYMENT,RECEIVABLE,ALLOCATION,REVERSAL,RESTORATION,CORRECTION,ADJUSTMENT) possuem queries estáticas por CASE, sem nome de tabela/SQL fornecido pelo caller. Uma terceira função `lock_stored_object(id)` trata metadata selada. Retornam somente IDs efetivamente bloqueados; falham se algum ID não for elegível no tenant/command. ORDER BY id é aplicado dentro de cada SELECT FOR UPDATE. Uma chamada não pode adquirir classes fora da sequência do protocolo; a aplicação coordena essa ordem no mesmo handle de transaction. Caller só usa helper depois da validação do modo/command; `session_user` identifica o runtime de origem mesmo dentro de definer.

Owner das funções é app_row_locker; search_path=pg_catalog, nomes qualificados, EXECUTE revogado de PUBLIC e concedido apenas aos runtimes correspondentes. Essas funções não fazem mutations, chamadas externas nem impersonação e não expõem outros tenants. Locks duram até o commit da transaction chamadora; não usar outra conexão. Onde o runtime já tem UPDATE permitido (por exemplo quote draft/job sob O/M), row lock direto é possível. Inbox/outbox claim helpers têm grants delimitados de estado separados, conforme especificação anterior. Esse detalhe físico é obrigatório para tornar compatíveis os locks congelados e os grants append-only.

A contagem de 20 famílias RLS refere-se às famílias primárias de acesso às tabelas por modos de runtime. Policies auxiliares das roles NOLOGIN de bootstrap/authz/claim/row-lock realizam essas fronteiras estreitas; não constituem roles de produto nem acesso genérico adicional.

### Grants e manutenção delimitada

SELECT/INSERT/UPDATE são concedidos por role SQL somente nas tabelas com branch permitida da matriz; fatos F não têm grant UPDATE/DELETE ao runtime. Roles helper NOLOGIN recebem apenas privilégios declarados, sem membership concedida aos runtimes. A tabela de families é a especificação dos branches, não autorização para conceder todos os grants indiscriminadamente. Family cap/invitation lê hashes apenas em helpers resolvers; DTO comum nunca os retorna. Auditoria de redaction usa helper com UPDATE estritamente em before_summary/after_summary/reason para PII sob policy aprovada, preservando valores monetários/provenance/ids/dedupe; gravar nova audit redaction sem recursão.

O helper de bootstrap insere as policies DRAFT de retenção antes de audit que as referencia, ainda na mesma transaction. A função não recebe role/limites de plano arbitrários do cliente. Claim helper tem finalidade única: detectar rows READY available_at≤now ou CLAIMED lease_until<now, attempts<retry_limit; bloquear SKIP LOCKED, incrementar attempts/generation, trocar token/lease e retornar id/tenant/token/generation. O processor só acessa payload em outra transaction autorizada pelo claim retornado. Falta de contexto no runtime permanece default-deny.

Consultas analíticas usam transaction read-only REPEATABLE READ, um único snapshot consistente, Z/P/T/K fixados no início. created_at é tempo de registro da transaction, não commit timestamp; filtro K histórico reconstitui facts registrados, não garante recuperar o snapshot MVCC exato de uma consulta feita no passado. Para reprodução de um relatório exportado, preservar parâmetros e conteúdo emitido; não alegar time travel de estados mutáveis. Não se cria event store para esse propósito.

### Lista de campos alteráveis complementar

`retry_limit` só cresce por ReplayInbox/ReplayOutbox autorizado; não é alterado pelo worker para contornar limite. `provenance_source` comum é imutável, separado de `payments.source`. `audit_events.source` é string descritiva de origem do command e não sofre o CHECK técnico do campo comum. Snapshot de income/receivable guarda paid/cancel reason como projeção em 04, não status atualizado à mão. `quote_acceptances` possui conteúdo imutável e campos de conversão com write-once; não recebe marca de fato F para bloquear sua conversão autorizada.

## DEPENDENCIES ON NEXT CONTRACT

04 aplica FIN-01…FIN-11 com valores independentes; 05 lê somente estas tabelas e views derivadas. Schema não depende de Implementation Plan nem de provider específico. Gate de retenção/restore e validação do PSP é realização operacional posterior, já congelada.

## NO OPEN ARCHITECTURAL DECISIONS

Nenhum FREEZE_CONFLICT identificado. Uma entidade corresponde a uma tabela; mapeamento E/T e enforcement estão explícitos. Não há migration executada nem claim de RLS testada em banco real nesta entrega documental.
