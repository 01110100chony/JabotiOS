# CONTRACT ERRATA 03/04 v1 — jabotiOS

**Status:** `ADOPTED_NARROW_CONTRACT_ERRATA`
**Data:** 14/09/2026
**Escopo:** correção estritamente local de um conflito de locking/RLS em `03_DATABASE_SCHEMA_AND_RLS.md` e de uma referência cruzada em `04_FINANCIAL_INVARIANTS_AND_GOLDENS.md`
**Baseline Git:** `7e48d414ba35037456a9a1290fa80ad7d797866a`

**Natureza:** `ERRATA-03-001` é correção normativa pós-Freeze explícita; `ERRATA-04-001` corrige somente referência cruzada. A adoção documental não altera o Freeze nem implica integração no repositório sem autorização.

## 1. Autoridade e limites

Esta errata é parte do handoff pós-Freeze. Quando adotada no repositório junto do plano consolidado, ela prevalece somente sobre as passagens expressamente identificadas abaixo. Todo o restante de `03` e `04` permanece inalterado.

Ela não reabre o `ARCHITECTURE_FREEZE_v1.md`, não cria entidade ou tabela, não altera os 50 E, 50 T, 20 RLS families, 52 FG ou 44 MC, não adiciona authority mode e não amplia o escopo do MVP.

Fontes confrontadas:

- `ARCHITECTURE_FREEZE_v1.md`, SHA-256 `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3`;
- `03_DATABASE_SCHEMA_AND_RLS.md`, SHA-256 `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b`;
- `04_FINANCIAL_INVARIANTS_AND_GOLDENS.md`, SHA-256 `b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4`;
- `AGENTS.md`, especialmente §§2–3, 8–9 e 16.

## 2. ERRATA-03-001 — lock de `quote_series` no aceite público

### 2.1 Conflito confirmado

`03`, em `QUOTE-01` e em “Outras boundaries”, exige que `AcceptQuote` coordene a aceitação sob row lock de `quote_series`. A família `SALES` não concede acesso público à série, e a whitelist de `app_row_locker` não inclui `quote_series`. Portanto, `app_public_runtime` não consegue realizar o lock exigido sem violar o menor privilégio.

### 2.2 Resolução normativa mínima

A role auxiliar NOLOGIN `app_row_locker` passa a receber, adicionalmente:

- `SELECT` e `UPDATE(id)` somente em `app.quote_series`;
- `SELECT` somente nas colunas mínimas de `app.quotes` e `app.public_capabilities` necessárias para provar a cadeia `capability → quote → series`;
- policies auxiliares `TO app_row_locker` que retornam somente a série da capability corrente e somente quando todas as condições abaixo forem verdadeiras.

Condições cumulativas:

1. contexto SQL íntegro em modo `PUBLIC_CAPABILITY`, com `organization_id`, `capability_id` e `command_name` derivados pelo BFF de fonte confiável;
2. `session_user = app_public_runtime`;
3. `command_name = 'AcceptQuote'`;
4. capability T48 existente no mesmo tenant, `action = 'ACCEPT_QUOTE'`, não revogada, não consumida e `expires_at > transaction_timestamp()`;
5. capability ligada exatamente à T10 derivada da própria row T48, e essa quote ligada à T09 bloqueada;
6. nenhuma identidade de série, quote ou tenant recebida do cliente é tratada como autoridade.

Criar o helper estreito:

```text
app_private.lock_quote_series_for_public_acceptance()
```

Contrato do helper:

- `SECURITY DEFINER`, owner `app_row_locker`, `search_path = pg_catalog`, referências totalmente qualificadas e `EXECUTE` revogado de `PUBLIC`;
- sem argumento de tenant, quote, series, nome de tabela ou SQL; toda identidade deriva do contexto da capability já resolvida;
- query estática e sem SQL dinâmico;
- adquire `SELECT ... FOR UPDATE OF quote_series` e retorna apenas os IDs de organization, capability, quote e series efetivamente coordenados;
- falha sem revelar existência cross-tenant se qualquer predicado não for satisfeito;
- executável apenas por `app_public_runtime`; a role runtime não recebe membership em `app_row_locker` e não recebe grant direto em `quote_series`;
- não altera linha, não consome capability e não insere aceite; os locks duram até o commit da transação chamadora.

### 2.3 Protocolo corrigido de `AcceptQuote` público

Na mesma conexão e transação:

1. validar token em comparação segura e derivar organization/capability/quote sem confiar em IDs do request;
2. configurar o contexto transaction-local completo;
3. chamar `lock_quote_series_for_public_acceptance()`;
4. reler capability, quote elegível, snapshot/hash, expiração e aceite existente;
5. se um aceite compatível já existir, retornar o mesmo resultado idempotente; se houver conflito, falhar;
6. inserir T12, marcar T10 conforme o contrato, consumir T48 e inserir T43/T49 no mesmo commit;
7. em rollback, não deixar capability consumida, aceite, audit ou receipt de sucesso parcial.

`RevokeCapability` para `ACCEPT_QUOTE` deve coordenar a mesma série antes de gravar `revoked_at`. Assim, revogação e aceitação concorrentes têm um único vencedor observável. `VIEW_QUOTE` continua read-only e não usa este helper.

### 2.4 Proibições preservadas

- nenhum `SELECT` ou `UPDATE` amplo de `SALES` para `app_public_runtime`;
- nenhum `SECURITY DEFINER` que receba organization/series arbitrários;
- nenhum uso de `USER` ou `SYSTEM` para simular o ator público;
- nenhum advisory lock como substituto silencioso do row lock congelado;
- nenhum consumo de token fora do commit do aceite;
- nenhum token puro persistido em T48, logs, audit ou evidence.

### 2.5 Prova obrigatória

M5.4 somente passa com testes em PostgreSQL real, FORCE RLS e roles reais que demonstrem:

- VIEW não pode ACCEPT;
- capability A não acessa quote/série B;
- revoked, expired, consumed, hash inválido e action incorreta falham;
- falta/vazio/formato inválido de contexto falha;
- conexão reutilizada e rollback não carregam contexto;
- duas capabilities de revisões distintas da mesma série não criam dois aceites;
- accept versus revoke tem um único resultado válido;
- retry igual retorna T12 existente e hash divergente falha;
- tentativa de UPDATE real em `quote_series` pela role auxiliar é rejeitada pelos triggers/whitelist.

### 2.6 Resultado

`FREEZE_CONFLICT-001 = RESOLVED_BY_ERRATA_03_001`

## 3. ERRATA-04-001 — referência cruzada de FIN-08

Em `04`, na seção “Matriz de cobertura e execução futura”, substituir apenas:

```text
| FIN-08 correction | FG-026/027/028/047 |
```

por:

```text
| FIN-08 correction | FG-026/027/028/052 |
```

Justificativa: FG-052 é o golden de cutoff temporal de `VOID_DUPLICATE`; FG-047 é o golden de conflito de idempotency key e continua corretamente coberto por FIN-10. Os textos normativos e os oráculos individuais de FG-047 e FG-052 não mudam.

`FINANCIAL_GOLDEN_COUNT = 52` permanece inalterado.

## 4. Impacto documental

Na consolidação final:

1. versionar esta errata junto do Implementation Plan;
2. inserir a errata na hierarquia de autoridade imediatamente após o contrato afetado, sem alterar a autoridade do Freeze;
3. atualizar `POST_FREEZE_CONTRACT_VALIDATION.md` para registrar `FREEZE_CONFLICTS: NONE_AFTER_ERRATA_03_001` e os hashes adotados;
4. atualizar em `AGENTS.md` somente a lista/hashes de fontes, mantendo todas as regras existentes;
5. não editar migrations aplicadas — o repositório ainda é greenfield, mas a regra permanece.

## 5. Veredito

As duas correções são locais, monotônicas e preservam as decisões congeladas. Após a adoção conjunta desta errata e do Implementation Plan consolidado:

```text
CONTRACT_BLOCKERS = 0
ARCHITECTURE_REOPENED = NO
READY_FOR_IMPLEMENTATION_PLAN_FINAL_AUDIT = YES
```
