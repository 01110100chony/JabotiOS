# ARCHITECTURE CROSS-AUDIT v1 — jabotiOS

**Data:** 14/09/2026  
**Objeto:** `ARCHITECTURE_CANDIDATE_v1(2).md`, cujo título interno é `ARCHITECTURE CANDIDATE v1 — jabotiOS`.  
**SHA-256 do objeto auditado:** `fee4ac25a5c3c40530f81b241539be4b2325edfe67ebc9cd015905629eb6f154`  
**Natureza:** auditoria documental adversarial de arquitetura; não é pentest, auditoria de código nem homologação de produção.

## 1. Executive Verdict

**READY_FOR_FREEZE_WITH_PATCHES**

A topologia e as escolhas de stack são defensáveis; nenhuma troca de stack é necessária.
Há **um BLOCKER localizado**, na conservação financeira de reversals/allocations/write-offs.
Os demais findings pedem contratos mínimos, correções de escopo ou decisões de implementação delimitadas.
O veredito é condicional: o Candidate atual ainda não deve receber o selo de freeze.
Aplicar o patch financeiro bloqueante e os ajustes conceituais marcados `FIX DURING FREEZE` permite congelar.
DDL, parâmetros de execução e provas de integração permanecem no Detailed Schema/implementation gates.
Não há fundamento para retornar a um desenho do zero, adotar microservices ou substituir Supabase/Vercel.

### Base de evidência e limites

| Código | Documento efetivamente consultado | Autoridade nesta auditoria |
|---|---|---|
| T | `TESE_CONGELADA_FIELD_SERVICE_TEXTIL_OS_APUCARANA.md` | Produto, público, escopo, exclusões e prioridades |
| C | `ARCHITECTURE_CANDIDATE_v1(2).md` | Objeto contestado; referências `C §n` seguem suas seções |
| R | `deep-research-saas_jabotiOS.md` | Apoio; recuperado e lido integralmente; não impõe requisitos |
| P | `01_ARCHITECTURE_DOMAIN_PRE_SKETCH.md` | Comparação histórica direcionada; não é autoridade |

R declara não ter acessado T/P na pesquisa original. C reconhece essa limitação. Isso não invalida automaticamente C, e esta auditoria não trata citações internas de R como verificações próprias. Os nove relatórios auxiliares mencionados em R não foram considerados lidos nem auditados. As verificações externas desta auditoria estão identificadas em E01–E18 ao final.

Cada finding distingue **SOURCE-DERIVED**, **EXTERNAL VERIFICATION** e **INFERENCE**. Cenários são contraexemplos documentais, não incidentes observados. Ausência de DDL ou de um campo final não é, por si só, falha arquitetural. `BLOCKER` não significa necessariamente redesign: aqui significa uma invariant financeira que precisa ser corrigida antes de autorizar o freeze.

`FIX DURING FREEZE` significa incorporar a decisão conceitual no próprio artefato congelado. `CAN DEFER TO DETAILED SCHEMA` significa que o contrato detalhado pode ser fechado na etapa seguinte, antes de implementar ou ativar a capacidade correspondente. Não se exige construir o sistema para aprovar sua arquitetura.

## 2. Finding Summary

| ID | Area | Severity | Finding | Freeze impact |
|---|---|---|---|---|
| FIN-001 | Financeiro | BLOCKER | Limites de reversals e conservação entre devolução, allocation e baixa não estão fechados | MUST FIX BEFORE FREEZE |
| TENANT-001 | RLS/conexões | MAJOR | Falta explicitar identidade SQL e autoridade restrita de workers, webhooks e links públicos | FIX DURING FREEZE |
| TENANT-002 | Storage/RBAC | MAJOR | Membership/prefixo não asseguram escopo de assignment nem imutabilidade dos bytes | FIX DURING FREEZE |
| TENANT-003 | Cache/PWA | MAJOR | Filtro por tenant não define isolamento de cache por usuário/permissão | FIX DURING FREEZE |
| FIN-002 | Pagamentos | MAJOR | Dedupe de evento não identifica recebimento único entre manual, webhook e reconciliação | FIX DURING FREEZE |
| FIN-003 | PSP/caixa | MAJOR | Confirmação, disponibilidade de caixa e resolução de disputa não têm semântica suficiente | FIX DURING FREEZE |
| QUOTE-001 | Comercial | MAJOR | Superseding, escopo imutável e conversão única precisam de contrato explícito | FIX DURING FREEZE |
| FIELD-001 | Field | MAJOR | Encerramento/no-show/retorno após conclusão admitem interpretações incompatíveis | CAN DEFER TO DETAILED SCHEMA |
| TEXTILE-001 | Têxtil | MAJOR | Quantidade boa por etapa não define quantidade final disponível nem conservação por item | FIX DURING FREEZE |
| REC-001 | Recorrência | MAJOR | Data usada como identidade pode mudar com snooze; edição/conversão não têm contrato | CAN DEFER TO DETAILED SCHEMA |
| ASYNC-001 | Async | MAJOR | Lease sem ownership de claim e política terminal não fecha recuperação de falhas | FIX DURING FREEZE |
| ANALYTICS-001 | Métricas | MAJOR | Período, coorte e fontes de algumas métricas ainda permitem resultados contraditórios | CAN DEFER TO DETAILED SCHEMA |
| OPS-001 | Recuperação | MAJOR | Export/restore ensaiado não garante RPO contínuo nem replay externo seguro após restore | FIX DURING FREEZE |
| DOC-001 | Consistência | MINOR | Cardinalidades e classificação de roles precisam de consolidação editorial | CAN DEFER TO DETAILED SCHEMA |
| MONEY-001 | Tipos monetários | MINOR | Falta contrato de arredondamento e transporte de inteiros exatos em TypeScript | CAN DEFER TO DETAILED SCHEMA |
| SCOPE-001 | Despesas | OVERENGINEERED | Expense realizado/planejado foi elevado a V1 sem necessidade demonstrada na tese | FIX DURING FREEZE |
| BILLING-001 | Platform Billing | OVERENGINEERED | Separação necessária não justifica antecipar subscription/event tables | FIX DURING FREEZE |
| STORAGE-001 | Uploads | UNDERENGINEERED | Validar MIME não sustenta a promessa de bloquear conteúdo executável em PDFs | FIX DURING FREEZE |
| PRIVACY-001 | Retenção | UNDERENGINEERED | Imutabilidade/vedação de exclusão de eventos PSP conflita com purge de payloads | FIX DURING FREEZE |

**Contagem:** 19 findings: 1 BLOCKER, 12 MAJOR, 2 MINOR, 2 OVERENGINEERED, 2 UNDERENGINEERED. As decisões `ACCEPTED` e `DEFER CORRECTLY` constam da seção 8 e não são infladas como defeitos. As seções 9–12 referenciam estes mesmos IDs; não representam findings adicionais.

## 3. Blockers

### FIN-001 — Conservação financeira incompleta

**Severity:** BLOCKER  
**Architecture claim:** C §§7, 9.3–9.4: allocations líquidas limitadas pelo pagamento menos reversals e pelo recebível menos write-off; `allocation_reversal` devolve parte da allocation; correções são append-only.

**Problem:** As duas desigualdades publicadas não limitam a soma dos allocation reversals ao valor do reversal que os originou, nem explicitam os limites inferiores e por registro. Tampouco distinguem redução da dívida de devolução do dinheiro. O objetivo está correto, mas o conjunto apresentado como invariants aceita resultados financeiramente incompatíveis.

**Failure scenario:** Payment de R$1.000 integralmente alocado a um receivable de R$1.000. Registra-se refund de R$300 e allocation reversal de R$600. A allocation líquida passa a R$400. Ambas as desigualdades de C continuam verdadeiras: `400 ≤ 1.000−300` e `400 ≤ 1.000`. Entretanto, reabriram-se R$600 de dívida por uma devolução de R$300, sem um command distinto de realocação. Outro caso: R$400 recebidos e R$600 baixados por incobrável não equivalem a R$1.000 pagos.

**Evidence:**

- **SOURCE-DERIVED:** C §9.4 enuncia apenas os limites superiores globais; §9.3 relaciona allocation reversal a payment reversal. §7 diz que saldo/paid derivam de allocations e apresenta `WRITTEN_OFF` junto de estados de pagamento. O write-off é usado nas fórmulas, mas seu fato compensatório não recebe contrato próprio.
- **EXTERNAL VERIFICATION:** Não necessária para o contraexemplo aritmético. A observação de C sobre `CHECK` não resolver somas entre linhas está correta.
- **INFERENCE:** Locks serializam operações, mas não corrigem uma regra de conservação incompleta. Este é o único finding cuja correção conceitual é tratada como bloqueante, porque o documento já se propõe a congelar o modelo financeiro e suas invariants.

**Impact:** data integrity e cobrança incorreta; saldo indevidamente reaberto, valor pago confundido com perdão de dívida e dificuldade de reconciliação.

**Required remediation:** Completar o contrato do modelo existente, sem ledger contábil ou event sourcing:

1. Principal confirmado `G ≥ 0`; reversals efetivos acumulados `0 ≤ R ≤ G`; allocation original positiva e seus reversals acumulados entre zero e seu valor original.
2. `A = soma(allocations − allocation_reversals)`; `U = G − R − A ≥ 0`. `U` é saldo não alocado do recebimento, não carteira custodial.
3. Para um novo reversal de valor `r`, antes da operação com saldo não alocado `U`, o montante `x` retirado de allocations deve satisfazer `max(0, r−U) ≤ x ≤ min(r, A)`, com seleção explícita das allocations. Reversal e desallocations correspondentes são atômicos.
4. Allocation reversal referencia allocation do **mesmo payment**, tenant e currency que o reversal. Corrigir uma alocação sem devolver dinheiro deve ser command distinto; pode ser adiado, mas não deve fingir um refund.
5. Saldo exigível do receivable: principal ajustado por fatos comerciais menos write-offs líquidos e allocations líquidas, nunca negativo. Write-off não é recebimento; cancelamento reduz/extingue obrigação segundo command próprio. Refund não perdoa automaticamente dívida.
6. Todos os writers, inclusive reversal, baixa, cancelamento e reconciliação, bloqueiam os mesmos aggregates em ordem determinística e revalidam na transaction. Permitir retorno derivado de `PAID` para saldo aberto após reversal.

O DDL desses fatos, os nomes dos estados e a distribuição da baixa entre registros seguem para Detailed Schema. Proibir por enquanto operações de ajuste não especificadas é um default válido.

**Freeze impact:** MUST FIX BEFORE FREEZE.

## 4. Major Findings

### TENANT-001 — Identidade SQL e acessos sem usuário

**Severity:** MAJOR  
**Architecture claim:** C §8: todas as queries tenant-owned usam `withTenantContext(user_id, organization_id)`, membership válida, `SET LOCAL` e role sem bypass; §§10–12 também incluem webhook, cron e link público.

**Problem:** O padrão é viável, mas faltam duas decisões: quem autentica a identidade inserida no contexto SQL e qual autoridade permite acessar um aggregate quando não há usuário membro. Ter sessão Supabase no browser não injeta automaticamente seu JWT numa conexão PostgreSQL Drizzle. Um link público de aceite e uma reconciliação não têm a mesma autoridade de um membro.

**Failure scenario:** Uma policy baseada em `auth.uid()` é copiada do Storage para SQL direto, sem preencher claims, e passa a negar tudo. Para fazer cron e aceite funcionarem, a implementação amplia uma função privilegiada que recebe livremente tenant/quote ID. Um consumidor autenticado só pelo token de A consegue indicar B se a função não vincular token, recurso e tenant. É um caminho de implementação insegura plausível, não uma vulnerabilidade comprovada do Candidate.

**Evidence:**

- **SOURCE-DERIVED:** C §8 corretamente proíbe owner/BYPASSRLS e exige revalidar membership; testes de background pedem organization no payload, mas não definem principal nem claim global. §12 permite `organization_id?` no outbox. §11 admite quote público por token.
- **EXTERNAL VERIFICATION:** E01/E02 confirmam escopo transacional e custom role no pooler; E04 documenta os contextos de JWT preparados pelo PostgREST; E05 descreve execução com privilégios do owner em `SECURITY DEFINER`.
- **INFERENCE:** Exigir membership de usuário para todo processamento e, simultaneamente, suportar processos sem usuário requer uma exceção **estreita e explícita**. A falta desse contrato é MAJOR, não prova de que RLS ou Supabase estejam errados.

**Impact:** security, operações bloqueadas ou bypass amplo criado como correção improvisada.

**Required remediation:** Definir três modos: usuário validado pelo BFF; capacidade pública vinculada à revisão/ação; sistema com commands permitidos e tenant obtido de registro confiável. No SQL direto, adotar identidade local própria ou claims explicitamente preenchidas pelo BFF; escolher uma convenção e negar contexto ausente/vazio. O job usa organization da outbox persistida; webhook usa conta de integração autenticada mapeada ao tenant, nunca tenant declarado no corpo como autoridade. O claim global da fila recebe grant/function estreito; depois, handlers operam no tenant determinado. Row tenant-owned da outbox não pode ter organization nula; tarefas de plataforma têm tipo/escopo distinto e produtor controlado.

Helpers privilegiados, se necessários, usam nomes qualificados, `search_path` seguro, grants de EXECUTE explícitos, revogação de PUBLIC e retorno mínimo. Não criar uma API genérica de SQL ou de impersonação. O runtime não ganha membership na role de migrations. A prova com driver/pooler/role reais é gate de Foundation, antes de dados reais, conforme já pretendido por C §24.

**Freeze impact:** FIX DURING FREEZE.


### TENANT-002 — Autorização de objetos e selagem dos bytes

**Severity:** MAJOR  
**Architecture claim:** C §§8,11: browser usa JWT e Storage RLS; membership/prefixo/metadata autorizam objetos; WORKER acessa assignments e não recebe visão financeira ampla; snapshots são preservados.

**Problem:** Membership isolada concede mais acesso que a regra de WORKER. Além disso, metadata imutável não impede substituir ou apagar bytes com uma policy de UPDATE/DELETE ampla. O BFF deixa de ser ponto obrigatório quando o browser acessa Storage diretamente.

**Failure scenario:** Um worker conhece a key de PDF financeiro de outra OS do mesmo tenant e a baixa pela API de Storage, embora a tela não exponha o botão. Ou um usuário substitui o objeto já associado ao orçamento aceito, mantendo key e metadata: o documento histórico muda.

**Evidence:**

- **SOURCE-DERIVED:** C §8 limita WORKER, mas a regra resumida do Storage é membership + prefixo; §11 preserva checksums/snapshots sem definir proibição de overwrite pós-finalização.
- **EXTERNAL VERIFICATION:** E06 distingue INSERT de SELECT/UPDATE para upsert. E07 afirma que ownership sozinho não fornece autorização.
- **INFERENCE:** O acesso direto deve aplicar também role/assignment/visibilidade do anexo e estado READY; checks do BFF não interceptam uma chamada direta posterior.

**Impact:** exposição financeira intratenant, quebra de least privilege e alteração de evidência aceita.

**Required remediation:** Storage autoriza operações separadamente; downloads exigem READY e permissão equivalente ao aggregate/documento. Upload exige reserva de key, uploader e tenant válidos; finalização revalida tamanho/tipo/checksum e associação. Após selagem, negar overwrite/upsert comum: correção gera objeto novo. Delete/purge segue command de retenção. Política deve funcionar com JWT do Storage sem depender do `SET LOCAL` de outra conexão. Associações novas não podem tornar um documento confidencial visível acidentalmente. Signed URL é capacidade temporária; limitar TTL e não prometer revogação imediata de uma URL já emitida sem mecanismo específico.

**Freeze impact:** FIX DURING FREEZE.

### TENANT-003 — Cache pode contornar autorização já correta no banco

**Severity:** MAJOR  
**Architecture claim:** C §§4,13,22 admite cache transitório, cache de aplicação e leitura recente na PWA; §13 diz que caches mantêm filtro tenant.

**Problem:** O filtro aplicado quando o dado foi produzido não define quem poderá reutilizá-lo. Cache compartilhado não protegido por tenant e contexto de permissão pode servir resultado sem executar novamente a query/RLS. Cache local pode sobreviver à troca de usuário/organization.

**Failure scenario:** Resultado do dashboard de OWNER é reutilizado para WORKER na mesma organization porque a chave contém apenas tenant e período. Num dispositivo compartilhado, o usuário B vê a última agenda/foto persistida pela sessão A offline. Acesso a B por cache sem tenant também seria cross-tenant, mas o Candidate já proíbe essa intenção.

**Evidence:**

- **SOURCE-DERIVED:** C exige filtro tenant e membership por request, mas não fornece contrato de identidade/invalidação do cache local ou servidor.
- **EXTERNAL VERIFICATION:** E10 sustenta autorização por operação e DTO mínimo; a análise dos caches aqui é inferência técnica, não afirmação de que Next.js automaticamente compartilha dados privados.
- **INFERENCE:** RLS só participa de acessos ao banco; não corrige entrega de bytes anteriormente armazenados.

**Impact:** security/privacy e stale authorization.

**Required remediation:** Default V1: páginas e respostas privadas fora de cache público/CDN; autenticar antes de consultar cache. Quando houver cache compartilhado, chave e autorização incluem tenant e escopo relevante de usuário/role/assignment, com invalidação definida. Na PWA, manter app shell sem dados pessoais como default; namespace local por usuário + organization; limpar dados/drafts no logout e troca conforme política. Não prometer revogação remota imediata de dados offline já baixados. Leitura offline sensível pode ser adiada sem retirar retry e drafts visíveis.

**Freeze impact:** FIX DURING FREEZE.

### FIN-002 — Dedupe de notificação não deduplica dinheiro

**Severity:** MAJOR  
**Architecture claim:** C §§6.3,10,12: referências externas e event keys únicas por provider/account; manual-first; webhook/reconciliation criam payment idempotentemente.

**Problem:** A arquitetura protege repetição do mesmo evento, mas não explicita uma identidade canônica do recebimento entre eventos diferentes, reconciliação e lançamento manual. Idempotency keys de requests independentes também não são identidade econômica.

**Failure scenario:** O usuário registra Pix de R$1.000 manualmente e liquida a OS; depois o webhook cria outro payment de R$1.000. A allocation adicional pode ser negada, mas o dashboard de received já dobra. Dois eventos diferentes do mesmo pagamento podem provocar problema semelhante se o unique estiver apenas no inbox.

**Evidence:**

- **SOURCE-DERIVED:** C prevê unique external reference e origem manual/PSP, porém não descreve associação de evidência PSP a payment manual existente.
- **EXTERNAL VERIFICATION:** E11 confirma reentrega por event ID. Não afirma que um único recebimento tenha apenas um tipo de evento; E12 apresenta múltiplos eventos do mesmo ciclo.
- **INFERENCE:** Event ID, attempt ID e identidade do recebimento são coisas distintas. Mesmo cliente/valor/data não prova duplicidade.

**Impact:** caixa superestimado, crédito não alocado fictício, refunds aplicados ao registro errado.

**Required remediation:** Congelar identidade externa por `(environment, provider, account, resource/transaction identity)` adequada ao PSP e permitir vincular evidência a um payment canônico existente. Em match ambíguo, persistir evento e abrir pendência de reconciliação sem contabilizar duas vezes; não fundir por valor/data automaticamente. Para lançamento manual relativo a attempt conhecido, pedir vinculação explícita. Sobretudo, definir correção de duplicidade como correção de registro, sem chamada de devolução ao PSP nem falsa saída de caixa. Mapeamento exato e tela podem aguardar o adapter, mas a estratégia deve preceder a coexistência manual+PSP.

**Freeze impact:** FIX DURING FREEZE.

### FIN-003 — Confirmação não é disponibilidade de caixa; disputa não é refund terminal

**Severity:** MAJOR  
**Architecture claim:** C §§7,9–10,13: payment é recebimento confirmado; estados internos `CONFIRMED/PARTIALLY_REVERSED/REVERSED`; gross/net e net cash derivados; Asaas é candidato.

**Problem:** Falta decidir o instante econômico representado por payment e como recuperar valor de chargeback revertido. Um único timestamp/status genérico não deve representar pagamento do cliente, saldo disponível e todos os estados de disputa.

**Failure scenario:** Cartão confirmado hoje, valor disponível depois: mostrar net cash hoje comunica caixa inexistente. Alternativamente, esperar disponibilidade para liquidar a dívida pode mostrar inadimplência de um cliente que já pagou. Numa disputa vencida pela empresa, tratar o retorno a confirmação como evento antigo ou criar um segundo pagamento também produz saldo incorreto.

**Evidence:**

- **SOURCE-DERIVED:** C não define `confirmed_payment_amount` como bruto ou líquido disponível nem contrato de restauração após disputa; a state machine de payment é unidirecional.
- **EXTERNAL VERIFICATION:** E12 diferencia confirmação de disponibilidade e apresenta retorno a confirmado/recebido após disputa vencida. E13 confirma essa distinção no fluxo de cartão.
- **INFERENCE:** Não basta ordenar todos os estados por uma escala crescente. Reversal efetivo, disputa pendente e restauração de principal são eventos semanticamente diferentes.

**Impact:** integridade financeira, informação de caixa incorreta, conciliação que descarta restauração legítima.

**Required remediation:** Definir confirmação da liquidação do cliente separadamente de disponibilidade/settlement do PSP. Principal alocável é bruto devido pelo cliente; fees não recriam dívida. Se V1 não observar settlement, não publicar “caixa disponível” nem net cash bancário: usar recebimentos registrados e taxas conhecidas. Preservar referência/data de confirmação e, quando o PSP entrar, de disponibilidade. Disputa pendente não vira refund automático; reversão efetiva e restauração exigem fatos compensatórios auditados, sem novo dinheiro duplicado. Cancelamento/expiração de attempt não autoriza ignorar pagamento tardio confirmado: registrar e reconciliar.

**Freeze impact:** FIX DURING FREEZE.

### QUOTE-001 — Revisão aceita precisa ser elegível e converter uma única vez

**Severity:** MAJOR  
**Architecture claim:** C §§6.2–6.3,7,11,22: quote row é revisão; `supersedes_id`; uma revisão aceita por série; itens/totais imutáveis após envio; link revogável.

**Problem:** “Uma aceita por série” não decide qual revisão permanece elegível nem impede criar dois trabalhos a partir do mesmo aceite. Imutabilidade de itens/totais também precisa abranger os termos e referências efetivamente apresentados.

**Failure scenario:** Q1 é enviada e Q2 a substitui com escopo corrigido. Cliente abre link antigo e aceita Q1 antes de Q2; a regra de uma aceita não é violada. Duas sessões convertem a revisão aceita em jobs distintos com chaves de request diferentes. Um PDF regenerado consulta endereço, prazo ou anexo atual em vez do snapshot enviado.

**Evidence:**

- **SOURCE-DERIVED:** C §7 não apresenta semântica de superseding; §6.3 já exige snapshots relevantes e §12 template versionado, pontos positivos. C não fixa unicidade de conversão por origem aceita; request convertido é idempotente, mas isso não define a cardinalidade do aceite para execução.
- **EXTERNAL VERIFICATION:** Não necessária; trata-se de coerência do domínio.
- **INFERENCE:** Snapshot é a solução já escolhida. Falta fechar seu escopo e os guards de aceite/conversão; não criar outro subdomínio de versionamento.

**Impact:** compromisso comercial incorreto, execução/cobrança duplicada e dificuldade de reproduzir o aceito.

**Required remediation:** Nova revisão enviada torna anteriores inelegíveis para novo aceite, salvo política comercial explícita; aceitar verifica expiração e elegibilidade dentro da mesma transaction/lock da série. Snapshot inclui todos os termos mostrados, identificação relevante, itens/totais, referências imutáveis e artefato/template utilizado. PDF emitido é preservado; não exigir regeneração binária idêntica por renderers futuros. Definir conversão V1 única para um destino Field **ou** Textile, com vínculo exclusivo e retry que retorna o destino existente. Adições pós-aceite podem virar orçamento complementar separado; não reabrir silenciosamente a mesma revisão.

**Freeze impact:** FIX DURING FREEZE.

### FIELD-001 — Conclusão operacional ainda precisa de defaults

**Severity:** MAJOR  
**Architecture claim:** C §§6.2,7,14: job com 0..N visits; conclusão explícita; visitas não canceladas encerradas e obrigações satisfeitas.

**Problem:** “Encerrada” pode incluir NO_SHOW; job sem visitas pode satisfazer a condição vacuamente. A arquitetura permite retorno técnico, mas não diz o comportamento após job COMPLETED. Não há falha no split job/visit, apenas regras importantes ainda abertas.

**Failure scenario:** A única visita termina NO_SHOW e um command conclui o job porque não há visita pendente. Ou se adiciona retorno a job COMPLETED, deixando trabalho aberto sob status e métricas de conclusão.

**Evidence:**

- **SOURCE-DERIVED:** C §7 enumera NO_SHOW terminal na visita e não define reabertura do job; §14 distingue corretamente compromisso e deslocamento.
- **EXTERNAL VERIFICATION:** Não necessária.
- **INFERENCE:** Ausência desses guards não exige nova entidade; pode ser resolvida no catálogo de commands do Detailed Schema.

**Impact:** agenda, produtividade, histórico e UX inconsistentes.

**Required remediation:** No schema/commands, concluir exige entrega operacional explícita, checklist obrigatório e evidência exigida; NO_SHOW não conta como serviço realizado. Definir exceção auditada para job sem visita física, se admitido. Menor default para retorno pós-conclusão: novo job vinculado ao anterior, com indicação de garantia/retorno, sem cobrança automática; ou reabertura auditada com política de métricas. Escolher um, não implementar ambos por antecipação. Mudança de template não altera checklist histórico; material utilizado não movimenta estoque.

**Freeze impact:** CAN DEFER TO DETAILED SCHEMA.

### TEXTILE-001 — Conservação por item e unidade não está definida

**Severity:** MAJOR  
**Architecture claim:** C §§7,14,22: operações sequenciais; quantity events good/loss/rework positivos; delivered limitado ao good disponível; granularidade por item ou ordem ainda pode ser validada.

**Problem:** “Good disponível” não diferencia produção intermediária de produto final. Rework pode ser quantidade pendente ou número de passagens; compensações positivas precisam de semântica. Agregar itens/unidades heterogêneos torna o limite de entrega insuficiente.

**Failure scenario:** Pedido de 100 peças: Corte registra good=100 e Costura registra good=100. Somar good da ordem permite anunciar 200 peças. Dez peças em retrabalho são registradas como good novamente após correção e elevam o saldo indevidamente. Num pedido de dois modelos, bom do modelo A cobre entrega do B se a regra for só por order.

**Evidence:**

- **SOURCE-DERIVED:** C §14 já exige item/operation corretos e entrega não superior ao bom disponível, mas não define o cálculo. §22.4 ainda admite validar apontamento por ordem. T §§7–8 exige quantidade, entrega e operação simples, não MRP.
- **EXTERNAL VERIFICATION:** Não necessária para o contraexemplo. R apoia operações/eventos, mas seu benchmark industrial não impõe BOM ou rastreabilidade unitária.
- **INFERENCE:** O nível persistido precisa permitir conservação por item; a UI pode preencher o único item automaticamente. A soma indiscriminada de eventos entre operações não representa unidades distintas.

**Impact:** data integrity, promessa de entrega impossível, WIP e desempenho falsos.

**Required remediation:** Congelar item + unidade como unidade mínima de saldo; eventos referenciam operação e item da mesma ordem. Good por operação mede saída dessa operação; pronto para entregar deriva da última operação aplicável, com correções/perdas finais e entregas anteriores. Separar retrabalho pendente de esforço/passagens de retrabalho; reprocessar a mesma peça não cria unidade adicional. Compensação aponta evento original e não pode exceder seu saldo corrigível. Uma etapa obrigatória só pode ser pulada mediante exceção auditada; resultado da exceção sobre saldo precisa ser definido. Entrega parcial usa eventos por item e não marca pedido integralmente DELIVERED; encerramento com falta demanda ajuste explícito de quantidade/escopo. Não introduzir lote, serialização de peças, WMS ou MRP.

**Freeze impact:** FIX DURING FREEZE.

### REC-001 — Identidade da ocorrência versus data de lembrete

**Severity:** MAJOR  
**Architecture claim:** C §7: unique `(recurrence_rule_id, due_date)`; occurrence pode SNOOZE e CONVERT; §26 usa intervalo simples.

**Problem:** Se snooze altera `due_date`, o cron recria o vencimento original. Edição/desativação de regra e conversão ainda não têm política definida para ocorrências existentes.

**Failure scenario:** Ocorrência de 14/09 é adiada para 21/09. O gerador procura a chave de 14/09, não encontra e cria outra. Dois usuários convertem a mesma ocorrência em dois jobs, embora tenham client_operation_ids distintos.

**Evidence:**

- **SOURCE-DERIVED:** C define estados/unique, mas não distingue data nominal e snoozed-until. P §11 admitia next-followup simples; T §10 dá prioridade à recorrência.
- **EXTERNAL VERIFICATION:** Não necessária.
- **INFERENCE:** Rule + occurrence continua proporcional porque há snooze/dismiss/conversion e recuperação de cron; o problema é identidade mutável, não excesso de tabelas.

**Impact:** follow-ups duplicados, cobrança indevida e métrica de recompra inflada.

**Required remediation:** No Detailed Schema: data nominal imutável na identidade, `snoozed_until` separado, geração única concorrente, conversão atômica e vínculo exclusivo ao destino. Edição afeta somente futuro por default; ocorrências convertidas não mudam. Desativação para novas gerações; escolher tratamento explícito das pendentes. Definir âncora de intervalo e dia civil no timezone da organização. Preservar lineage occurrence→trabalho→receivable para analytics; não chamar isso de assinatura financeira.

**Freeze impact:** CAN DEFER TO DETAILED SCHEMA.

### ASYNC-001 — Falta terminar o protocolo de processamento

**Severity:** MAJOR  
**Architecture claim:** C §12: claim com lease/SKIP LOCKED, execução fora da transaction longa, retry/backoff/jitter, handler idempotente e cron como wake-up.

**Problem:** A escolha é correta, mas `locked_until` sozinho não estabelece quem pode finalizar o claim, como tratar resultado externo desconhecido nem como encerrar poison messages. “Verificar se o efeito ocorreu” precisa de comportamento quando isso não pode ser determinado.

**Failure scenario:** Worker A perde lease durante chamada lenta; B assume a mensagem. A retorna e sobrescreve o status/erro de B. Outro caso: PSP aceita refund e a função morre antes de persistir; um retry com chave nova devolve novamente. Uma task inválida é repetida indefinidamente e impede a percepção de falha definitiva.

**Evidence:**

- **SOURCE-DERIVED:** C já proíbe exactly-once entre redes e possui `attempts/last_error`, mas não fixa token de claim, terminal state, retry ceiling, prazo de idempotência externa nem replay operacional.
- **EXTERNAL VERIFICATION:** E08 confirma invocações duplicadas, execução concorrente e ausência de retry pelo Cron; E09 confirma duração limitada da função.
- **INFERENCE:** Lease precisa de ownership/fencing de finalização, e idempotência local não resolve, sozinha, resultado externo desconhecido. Nenhuma dessas correções exige broker.

**Impact:** duplicidade de efeitos, lost updates de processamento, backlog e operações financeiras incertas.

**Required remediation:** Persistir claim token/generation e finalizar condicionalmente ao claim corrente. Definir timeout externo e orçamento de lote inferiores à duração da função; renovar lease ou recuperar com segurança. Reusar a mesma chave persistida em todas as tentativas. Resultado externo incerto vira reconciliação/pendência antes de novo efeito financeiro, especialmente após expirar a janela de idempotência do provider. Retry limitado por classe; estado terminal de falha, alerta e replay auditado com a identidade original. Isso cabe na mesma tabela, sem DLQ externa. Inbox usa o mesmo protocolo e marca processed atomicamente com a transação de domínio, ou preserva dedupe semântico independente suficiente para reprocessar.

**Freeze impact:** FIX DURING FREEZE.

### ANALYTICS-001 — Fórmulas precisam de relógio e denominador

**Severity:** MAJOR  
**Architecture claim:** C §13: métricas versionadas, faturado por receivable, recebido líquido de reversals no período, conversão e receita de recorrência; queries/views como fonte.

**Problem:** O documento lista métricas e parte das definições, mas deixa aberta a dimensão temporal: refund de hoje contra payment antigo altera o mês antigo ou o mês atual? Conversão por revisão ou por série? WIP soma ou separa itens/etapas? Não há evidência de mecanismo errado; falta contrato antes das queries finais.

**Failure scenario:** Janeiro recebe R$1.000 e fevereiro devolve R$300. Uma query subtrai o refund da coorte de janeiro; outra subtrai de fevereiro. Três revisões enviadas e um aceite produzem 33% ou 100% de conversão dependendo do denominador.

**Evidence:**

- **SOURCE-DERIVED:** C §13 usa “no período escolhido”, quotes sent/accepted, recurrence revenue e quantidade, sem definir essas bases. C §24 já pede contrato de métricas como precondição.
- **EXTERNAL VERIFICATION:** Não necessária; FIN-003 cobre o fato externo de confirmação/disponibilidade.
- **INFERENCE:** É refinamento necessário do contrato SQL, não motivo para warehouse ou event sourcing.

**Impact:** decisões gerenciais divergentes, indicadores não reproduzíveis e suporte oneroso.

**Required remediation:** Definir métrica, data do fato, timezone, coorte, estados elegíveis e exclusões. Separar fluxo de um período de saldo numa data. Revisions não devem multiplicar oportunidades; recurrence revenue requer origem rastreável e regra de atribuição sem duplicação. Recebimento não soma allocations nem attempts. Despesas/net cash seguem o corte SCOPE-001/FIN-003. A seção 11 desta auditoria sugere contratos mínimos; SQL e exemplos ficam no Detailed Schema.

**Freeze impact:** CAN DEFER TO DETAILED SCHEMA.

### OPS-001 — Restore ensaiado precisa virar política contínua

**Severity:** MAJOR  
**Architecture claim:** C §§11,17: backup diário do DB, export/restore de objetos críticos antes do pagante, RPO 24h/RTO 8h; automação de objetos quando volume/RPO exigir.

**Problem:** Um export realizado uma vez satisfaz a redação do gate, mas não o RPO prometido continuamente. Restore do DB também rebobina inbox/outbox enquanto efeitos externos não são rebobinados. Falta definir consistência entre snapshot de metadata, bytes e reativação de integrações.

**Failure scenario:** Fotos coletadas durante uma semana após o ensaio não possuem cópia. Após restauração, o banco referencia objetos inexistentes. Um refund que ocorreu após o ponto restaurado reaparece como pendente e é tentado novamente.

**Evidence:**

- **SOURCE-DERIVED:** C reconhece corretamente que DB backup não inclui objetos; não fixa frequência, responsável, catálogo de objetos críticos nem protocolo de retomada externa.
- **EXTERNAL VERIFICATION:** E14 confirma bytes de Storage fora do backup e ausência de passwords de custom roles nos backups diários.
- **INFERENCE:** RPO é limite de perda ao longo da operação, não existência de um ensaio. Replay após restore precisa reconciliar efeitos já executados externamente.

**Impact:** perda de evidências, RTO irreal, duplicação de mensagens ou dinheiro.

**Required remediation:** Antes do pagante, definir catálogo de dados cobertos, frequência efetiva de cópia compatível com RPO, responsável e alerta de falha; manifest com key/checksum e metadata recuperável; retenção de bytes que permita restaurar os pontos de DB disponíveis. Procedimento de restore reconstitui roles/secrets/configuração, valida policies, mantém efeitos externos suspensos até reconciliar operações ambíguas e testa amostras DB↔objeto. Processo manual frequente pode servir em baixo volume, desde que demonstravelmente cumpra RPO; não exigir outro cloud/cluster como dogma. O prazo 24h/8h pode permanecer candidato, condicionado ao drill.

**Freeze impact:** FIX DURING FREEZE.

## 5. Minor Findings

### DOC-001 — Pequenas divergências internas de nomenclatura e classe

**Severity:** MINOR  
**Architecture claim:** C §§1,6.2,14 apresentam job `1:N` e `0..N` visits; ADR-007 classifica três roles como FREEZE NOW, enquanto §21 as coloca em RECOMMENDED; `QuoteSeries/Revision` aparece no diagrama e cada row de quote é a revisão.

**Problem:** Há ambiguidade editorial capaz de orientar DDL diferente, sem conflito fundamental do modelo.

**Failure scenario:** Implementador cria uma tabela de série adicional por interpretar o diagrama literalmente, ou exige uma visita já no DRAFT. Outra pessoa reabre roles por considerá-las ainda recomendação.

**Evidence:** **SOURCE-DERIVED:** C §§1,6.1–6.2,14,20/ADR-007,21. **EXTERNAL VERIFICATION:** Não necessária. **INFERENCE:** O texto detalhado oferece solução plausível; não há motivo para BLOCKER.

**Impact:** maintainability, retrabalho documental e comportamento inicial inconsistente.

**Required remediation:** Registrar que job permite zero visitas em preparação; guard de conclusão é decisão separada. Consolidar três roles como corte funcional inicial, sem congelar provider Auth. Explicar se série é identidade lógica ou registro persistido escolhido para coordenar unicidade/lock. Não inventar uma contradição porque o diagrama resumido omite uma entidade descrita em tabela.

**Freeze impact:** CAN DEFER TO DETAILED SCHEMA.

### MONEY-001 — Dinheiro exato precisa atravessar a aplicação

**Severity:** MINOR  
**Architecture claim:** C §6.3: BIGINT em minor units, currency e proibição de float; quantidades NUMERIC.

**Problem:** Falta contrato de serialização e arredondamento quando quantidade fracionária, preço, desconto ou taxa produz fração de centavo. BIGINT no DB não define isso por si só.

**Failure scenario:** Duas camadas arredondam um desconto em momentos diferentes e PDF diverge do recebível em centavos; um valor agregado convertido sem limite para `number` perde precisão.

**Evidence:** **SOURCE-DERIVED:** C define armazenamento exato, mas não algoritmo de arredondamento/transportes. **EXTERNAL VERIFICATION:** Não necessária para definir a exigência; a compatibilidade concreta do driver será verificada na implementação. **INFERENCE:** É lacuna de contrato numérico, não defeito de PostgreSQL/Drizzle.

**Impact:** pequenas divergências financeiras e reconciliação difícil.

**Required remediation:** Fixar regra de arredondamento e local de aplicação, unidade/escala de quantidades e limites de entrada. Transportar minor units com codificação exata e validação; conversão para número somente sob limite seguro. V1 pode restringir moeda a BRL mantendo o campo e rejeitando operações entre moedas. Não acrescentar câmbio.

**Freeze impact:** CAN DEFER TO DETAILED SCHEMA.

## 6. Overengineering Findings

### SCOPE-001 — Despesas: deferir o fluxo financeiro próprio

**Severity:** OVERENGINEERED  
**Architecture claim:** C §§5,9.3–9.4,13,22 inclui expense com ocorrência/competência/pagamento e default realizado/planejado; justifica por pedido arquitetural e possível necessidade de caixa líquido.

**Problem:** T §8 exige contas a receber/recebido e dashboard operacional; não exige despesas planejadas ou apuração de caixa líquido. A hipótese do pre-sketch foi promovida a escopo sem benefício V1 suficientemente demonstrado. Despesas simples não são proibidas pela tese; o problema é torná-las obrigatórias agora.

**Failure scenario:** Para entregar uma agenda/OS funcional, a equipe implementa estados de despesa, permissões, competência, pagamento parcial, filtros e métricas que o primeiro piloto nem utiliza. Custos de material e expenses são contados em duplicidade.

**Evidence:** **SOURCE-DERIVED:** T §§6,8–9,25 e C §9.4; P §12.5 propõe expenses como hipótese. **EXTERNAL VERIFICATION:** Não necessária. **INFERENCE:** Dashboard de cobrança funciona com emitido, recebido e saldo aberto; net cash não precisa ser promessa inicial.

**Impact:** prazo, escopo, manutenção e testes desproporcionais.

**Required remediation:** **Decisão recomendada: DEFERIR `expense` e net cash completo.** Manter materiais utilizados e custo opcional como dado operacional, sem afirmar lucro. Se houver caso real prioritário, simplificar para saída realizada auditada, sem competência/planejado/AP e com métrica rotulada como cobertura parcial. Não exigir entrevistas adicionais para continuar a arquitetura: default é deferir.

**Freeze impact:** FIX DURING FREEZE.

### BILLING-001 — Separar o billing não obriga a automatizá-lo

**Severity:** OVERENGINEERED  
**Architecture claim:** C §5 lista `saas_subscription` e `saas_billing_event`; §9.1 separa o contexto, mas apenas a integração sofisticada é explicitamente adiada.

**Problem:** Não está claro se essas duas entidades devem entrar no primeiro Detailed Schema mesmo com cobrança manual da plataforma. Separação semântica é necessária; máquina de assinatura e catálogo de eventos não são demonstrados como necessários.

**Failure scenario:** Antes do primeiro usuário operacional, o build passa a depender de checkout, trial, inadimplência da assinatura, grace periods e eventos que não têm fluxo comercial decidido.

**Evidence:** **SOURCE-DERIVED:** C §§5,9.1,21; T §12 apresenta planos como hipóteses comerciais, não contrato de implementação. **EXTERNAL VERIFICATION:** Não necessária. **INFERENCE:** Vender o SaaS não exige automatizar imediatamente seu faturamento.

**Impact:** prazo, dependência prematura de PSP e superfície de suporte.

**Required remediation:** Congelar a separação de contexto; **deferir subscription/event tables até cobrança automatizada**, salvo necessidade concreta já escolhida. V1 manual mantém estado administrativo mínimo de acesso/plano/limites, com alteração auditada, sem misturar com receivables operacionais. Nunca permitir ao tenant ativar seu próprio acesso pago ou alterar limites. Nem toda verificação de plano precisa de um sistema completo de billing.

**Freeze impact:** FIX DURING FREEZE.

## 7. Underengineering Findings

### STORAGE-001 — PDF permitido não é PDF inofensivo

**Severity:** UNDERENGINEERED  
**Architecture claim:** C §11: validar MIME/magic bytes, bloquear conteúdo executável em PDF e servir como attachment; antivírus adiado com tipos restritos.

**Problem:** Assinatura de arquivo e MIME verificam formato, não ausência de conteúdo ativo, estruturas maliciosas ou exaustão de recursos do parser. O verbo “bloquear” sugere uma garantia que o mecanismo descrito não oferece.

**Failure scenario:** PDF válido com ações/objetos ativos passa na inspeção de tipo. Uma imagem comprimida dentro de 12 MB exige memória desproporcional ao decodificar e derruba repetidamente a task. Quota por job sem reserva agregada permite várias autorizações simultâneas excederem limite do tenant.

**Evidence:** **SOURCE-DERIVED:** C §11 inclui processamento server-side e apenas limites de bytes/objetos. **EXTERNAL VERIFICATION:** E15 descreve defesa em camadas e limitações de checagem de tipo/assinatura. **INFERENCE:** Ameaça existe mesmo sem Office/ZIP; não obriga contratar uma suíte enterprise.

**Impact:** security, disponibilidade do processor, custo e disseminação de arquivo perigoso.

**Required remediation:** Limitar pixels/dimensões, bytes, tempo/memória e concorrência do processamento; reservar quota por organization antes do upload e reconciliar no finalize/cleanup. Tratar anexos externos como não confiáveis: sem execução/preview ativo na origem do app; download como attachment com headers adequados. Se prometer remover conteúdo ativo, definir sanitização/CDR verificável; caso contrário, retirar essa promessa e documentar o risco residual. PDF gerado internamente usa template e recursos controlados, sem buscar URLs arbitrárias fornecidas pelo cliente. Antivirus externo pode continuar DEFER, com justificativa de risco e sem fingir que MIME o substitui.

**Freeze impact:** FIX DURING FREEZE.

### PRIVACY-001 — Payload imutável não significa retenção infinita

**Severity:** UNDERENGINEERED  
**Architecture claim:** C §§9.4,10,12 preserva payload bruto e proíbe exclusão física de eventos PSP após confirmação; §§11,16 prevê purge, minimização e retenção definida.

**Problem:** Preservação do fato financeiro foi estendida de modo absoluto ao envelope bruto do provider. Ele pode conter dados que não precisam do mesmo prazo e até tokens. Logs redigidos não protegem um inbox bruto acessível por export/admin.

**Failure scenario:** Webhook com token de cartão e dados do cliente permanece integralmente em inbox por prazo indefinido, porque apagar o evento foi proibido. Rotina de titular não consegue distinguir prova financeira de payload transitório; restore recupera conteúdo previamente purgado sem reaplicar a política.

**Evidence:** **SOURCE-DERIVED:** C §9.4 inclui eventos PSP na proibição; §§11/16 exigem ciclo de retenção. **EXTERNAL VERIFICATION:** E12 mostra exemplo de payload com `creditCardToken`, ilustrando que payload bruto pode incluir credencial de uso específico. Não se infere daí que todo webhook conterá esse campo. **INFERENCE:** A arquitetura deve distinguir fatos canônicos, chave de dedupe e conteúdo sensível; não é conclusão jurídica sobre prazo legal.

**Impact:** privacy/security, aumento do impacto de incidente e conflito interno de políticas.

**Required remediation:** Preservar facts/audit financeiros e identidade mínima de dedupe; definir retenção independente e acesso restrito ao payload bruto. Após verificação de origem, permitir redaction de secrets e registrar versão da política aplicada; se bytes exatos forem estritamente necessários, armazenamento protegido e prazo próprio. Purge do payload não apaga a dedupe key nem a evidência mínima do processamento. Incluir exports, anexos, logs, inbox/outbox e backups na política, com reaplicação de exclusões quando cabível após restore. Prazo/base legal fica para validação jurídico-operacional, sem inventar retenção universal.

**Freeze impact:** FIX DURING FREEZE.

## 8. Accepted Architecture Decisions

| ID | Classificação | Decisão tentada/contestada | Por que permanece defensável |
|---|---|---|---|
| ACCEPT-001 | ACCEPTED | Monólito modular, um deploy | Commands locais e transactions compartilhadas atendem os invariants com pouca operação. Boundaries não exigem packages próprios. |
| ACCEPT-002 | ACCEPTED | PostgreSQL/shared schema | Relações, constraints e locks servem ao produto; não há requisito de DB por tenant. |
| ACCEPT-003 | ACCEPTED | organization_id + FKs compostas + backend + RLS | Corrige classes distintas de erro. TENANT-001 fecha autoridade, sem substituir o desenho. |
| ACCEPT-004 | ACCEPTED | Runtime sem owner/BYPASSRLS | É controle explícito real, não ausente. Não recomendar service role comum. FORCE RLS não neutraliza superuser/BYPASSRLS. |
| ACCEPT-005 | ACCEPTED | Next.js/TypeScript/Drizzle | Nenhum fluxo V1 demonstrado exige outro framework/ORM. Driver/pooling devem respeitar o contrato. |
| ACCEPT-006 | ACCEPTED | Supabase Auth/Storage/Postgres | Reduz operação; lock-in operacional é reconhecido, e SQL/domínio permanecem separáveis. |
| ACCEPT-007 | ACCEPTED | Vercel serverless | Requests curtos, uploads diretos e tarefas limitadas são compatíveis. Não usar upload via Action para os limites de 10–15 MB. |
| ACCEPT-008 | ACCEPTED | Job separado de visit | Compromisso comercial e deslocamento têm cardinalidade/estado diferentes. Retorno não exige duplicar financeiro. |
| ACCEPT-009 | ACCEPTED | Execução têxtil distinta | Conservação de quantidade é diferente de agenda. C justifica a exceção à preferência de T por configuração; o core não foi duplicado. |
| ACCEPT-010 | ACCEPTED | Intake comum | Uma demanda pré-venda opcional preserva origem sem obrigar todos a começar por lead. |
| ACCEPT-011 | ACCEPTED | Uma row de quote por revisão | Solução pequena para preservar o aceito; não necessita event store. |
| ACCEPT-012 | ACCEPTED | Receivable/payment/allocation/reversal | Necessário para parcialidade, N:N e correções. FIN-001 completa o modelo existente. |
| ACCEPT-013 | ACCEPTED | Manual-first e um PSP opcional | Piloto não depende de KYC/integração. PSP por conta do tenant evita misturar recebimentos da plataforma. |
| ACCEPT-014 | ACCEPTED | Inbox/outbox em PostgreSQL | Primitive adequada; atomicidade local, retry e dedupe não dependem de broker. |
| ACCEPT-015 | ACCEPTED | Cron como wake-up | Correto se o trabalho e o progresso persistem no DB. Perder um tick não deve perder tarefas. |
| ACCEPT-016 | ACCEPTED | Recurrence rule + occurrence simples | Justificadas por snooze/dismiss/conversion/idempotência e prioridade expressa de T. Sem RRULE completo. |
| ACCEPT-017 | ACCEPTED | OWNER/MANAGER/WORKER | Suficientes para o ICP inicial, condicionado ao consentimento de que MANAGER vê financeiro e a projeções mínimas para WORKER. |
| ACCEPT-018 | ACCEPTED | Views security_invoker e queries operacionais | Evitam segunda verdade. Não há requisito de warehouse. |
| ACCEPT-019 | ACCEPTED | Audit + outbox, sem domain-event store | Auditoria e entrega de efeitos não exigem event sourcing. |
| ACCEPT-020 | ACCEPTED | PWA mobile-first | Alinha-se à tese e limita número de codebases. Retry/idempotência pode existir sem sincronização offline completa. |
| DEFER-001 | DEFER CORRECTLY | WhatsApp/IA executáveis, embeddings | Boundary preservado; tabelas/packages vazios não são necessários. Modelo propõe, humano aprova command validado. |
| DEFER-002 | DEFER CORRECTLY | Redis, broker, worker separado, Realtime | Ausência não demonstrou inviabilidade. ASYNC-001 requer protocolo, não infraestrutura nova. |
| DEFER-003 | DEFER CORRECTLY | MRP/BOM/WMS/PCP/capacidade | Não exigidos para quantidade/etapas/entrega simples; explicitamente fora da tese. |
| DEFER-004 | DEFER CORRECTLY | Marketplace/split/custódia | Fora da V1. Não modelar antecipadamente rede pública como extensão das memberships privadas. |
| DEFER-005 | DEFER CORRECTLY | SAML/SCIM/custom RBAC/FINANCE antecipado | Sem demanda demonstrada. Se falta separação agenda-financeiro, avaliar papel de operações sem financeiro; FINANCE sozinho não resolve esse caso. |
| DEFER-006 | DEFER CORRECTLY | Native/full offline/multi-region | Nenhum requisito atual demonstra necessidade. Dados locais precisam de política mesmo assim. |
| DEFER-007 | DEFER CORRECTLY | PITR obrigatório universal | RPO pode justificar daily backup no início. Deve antecipar PITR quando valor da perda justificar, sem usar tenant count como regra automática. |

**Freeze impact das decisões acima:** NO CHANGE REQUIRED quanto à escolha fundamental, observadas as remediações específicas já identificadas. Ausência de Kafka, Kubernetes, Redis, microsserviços, CQRS completo, Elasticsearch ou warehouse não gerou finding.

## 9. Domain Integrity Review

### Field Service

| Cenário | Resultado adversarial | Contrato suficiente |
|---|---|---|
| Quote sem request | Defensável; C não exige request obrigatório explicitamente | `service_request_id` opcional; não criar lead fictício |
| Job sem quote | Defensável para demanda direta/emergência | Command autorizado com escopo/customer; origem opcional e criação financeira explícita |
| Job com múltiplas visits | Bem modelado | IDs distintos; estado do job não colapsa no estado da última visita |
| Retorno antes de concluir | Bem suportado | Nova visit no mesmo job sem gerar recebível automaticamente |
| Cancelamento de visita | Bem suportado | Cancelar visita não cancela job/dívida; nova visita se reagendado |
| No-show | Estado existe; guard incompleto | Não satisfaz entrega operacional por si só; FIELD-001 |
| Job completed com pending visit | C já deve negar | Testar command explícito contra todas as visitas relevantes e checklists |
| Retorno/reabertura após completed | Decisão pendente legítima | Default de job de retorno vinculado; eventual reopen precisa semântica histórica |
| Assignment | Estrutura suficiente | Worker só altera tarefas atribuídas; membro desativado deixa de atuar; histórico preservado |
| Materiais | Correto como consumo descritivo | Não criar saldo de estoque/AP silenciosamente; custos não são receita/lucro |
| Recorrência | Adequada ao pós-venda | Nova oportunidade/trabalho, não extensão financeira automática do anterior |

O valor final pode diferir do orçamento somente mediante ajuste comercial explícito e auditado; não sobrescrever o que foi aceito. Guards de checklist/assignment são da execução, não devem depender de um controller específico.

### Textile

**Resultado:** arquitetura proporcional, com TEXTILE-001 para fechar invariants. Não há evidência de manufatura industrial disfarçada nas quatro entidades propostas.

| Conceito/caso | Resultado |
|---|---|
| Planned | Quantidade por item/unidade; versão aceita/pedida preservada; mudanças auditadas |
| Good | Saída boa por operação, sem somar passagens como peças finais |
| Loss | Perda efetiva reduz o saldo aplicável; perdas em etapas sucessivas não podem consumir unidades inexistentes |
| Rework | Definir pendência versus passagens; peça reprocessada não cria produção nova |
| Delivered | Evento por item e data; líquido de correções; limitado ao pronto disponível |
| Multiple items | Cada evento identifica item; mesma ordem pode conter modelos/unidades diferentes sem total artificial |
| Sequencing | Linear é suficiente; não introduzir grafo |
| Skipped | Motivo não basta se etapa é obrigatória; override autorizado e efeito no fluxo precisam ser claros |
| Partial production | Apontamentos parciais são compatíveis; próxima etapa pode esperar conclusão, como default conservador da V1 |
| Partial transfer entre etapas | Não está prometido; pode ser DEFER explicitamente. Se um piloto exigir, validar antes de expandir, sem presumir MRP |
| Outsourced operation | Responsável interno de acompanhamento + executor externo descritivo/referência simples; não precisa cadastro de fornecedor/AP ou acesso ao tenant de terceiro |
| Order cancellation | Bloqueia novos apontamentos/entregas ordinárias, preserva histórico; cancelamento não apaga caixa/dívida automaticamente |
| Encerramento com perda/falta | Entrega total exige quantidade acordada; falta aceita pede ajuste explícito de escopo, não produção fictícia |

Para uma oficina de etapa única, uma operação default evita fluxo industrial desnecessário. A UI pode registrar quantidade da ordem quando há um único item, mantendo item explícito no domínio. Materiais fornecidos pelo cliente podem ser descrição/referência operacional; não derivar estoque que a V1 não pretende controlar.

### Shared Core

| Entidade/capacidade | Compartilhar? | Limite semântico |
|---|---|---|
| Customer/contact | Sim | Cliente da organization, sem identidade global cross-tenant ou dedupe global obrigatório |
| Service location | Sim, opcional | Não obrigar endereço de visita para pedido têxtil sem atendimento em campo |
| Service request | Sim, opcional | Demanda comercial; não agenda nem ordem produtiva |
| Service/catalog | Sim | Item/serviço comercial, não recurso fabril ou BOM |
| Quote/revision | Sim | Conteúdo comercial e aceite; conversão escolhe execução |
| Receivable/payment | Sim | Obrigação e recebimento independem do vertical |
| Recurrence | Sim | Oportunidade de retorno/recompra; não assinatura de produção ou PSP |
| Files/audit | Sim | Compartilhar infraestrutura; associação/autorização de aggregate é específica |
| Analytics | Sim, como infraestrutura | Fórmulas de produtividade Field e WIP Textile permanecem distintas |
| Visit/operation | Não colapsar | Calendário e conservação de quantidade são semânticas diferentes |

Uma organization pode habilitar ambos os perfis sem duplicar CRM/financeiro. Para quote híbrida, o default V1 de destino único deve ser explícito; separar comercialmente pedidos se necessário. Não criar aggregate genérico de execução por antecipação nem exigir suporte a split complexo de uma quote entre várias execuções.

### Financial

O núcleo proposto suporta parcialidade e N:N sem banco adicional. O problema é completar a conservação e a identidade econômica, não escolher outro modelo de dados. A ausência de contabilidade de partidas dobradas é defensável para um controle operacional de recebíveis; não apresentar seus dashboards como DRE, livro fiscal ou saldo bancário reconciliado.

Write-off, adjustment e allocation reversal já são citados por C: formalizá-los não introduz um novo requisito de produto. Sua UI pode ser limitada a commands administrativos essenciais; operações avançadas não especificadas devem falhar explicitamente.

## 10. Multi-Tenancy Security Review

**TENANCY_DESIGN_ACCEPTED_WITH_PATCHES**

**Resposta adversarial:** há caminhos plausíveis de implementação insegura nas bordas de autoridade, caches e Storage. Não foi demonstrado um vazamento cross-tenant no código, porque não há código/runtime sob auditoria. O desenho central já prevê controles fortes. Com TENANT-001–003, a combinação proposta permanece adequada.

### RLS + connection strategy: verificação explícita

A combinação `Next.js/serverless → Supabase transaction pooler → transaction explícita → SET LOCAL → RLS` é semanticamente válida. E01 explica que SET LOCAL dura até COMMIT/ROLLBACK; E02 oferece transaction pooling para conexões transitórias e custom roles. A aplicação deve usar **o mesmo handle transacional** para contexto e todas as queries protegidas. Não usar um `db` global fora do callback nem depender de estado entre transactions.

| Aspecto | Resultado/contrato |
|---|---|
| Connection role | Login customizado sem owner, superuser ou BYPASSRLS; credentials de migration separadas |
| Pooler real | Usar endpoint/username de projeto fornecidos pelo Supabase; custom role no formato documentado; não inferir hostname só da região |
| Auth JWT vs SQL | JWT validado no BFF; SQL direto recebe identidade local confiável explicitamente. `auth.uid()` não surge automaticamente do login PostgreSQL |
| Tenant ativo | ID/slug é alvo, não autoridade. Membership ativa deve ser consultada na operação |
| SET LOCAL | Contexto dentro do BEGIN até COMMIT/ROLLBACK, usando parâmetros, sem interpolação de SQL |
| Contexto ausente/vazio | Negar; helpers não devem transformar ausência em “todos os tenants” |
| Reutilização de conexão | Sem SET de sessão; repetir contexto em toda transaction. Testar também erro/rollback/savepoint |
| Prepared statements | Supavisor transaction mode não suporta prepared statements persistentes como no modo session/direct. Drizzle com postgres.js: `prepare: false`; driver alternativo precisa configuração equivalente (E03) |
| Parametrização SQL | Continua obrigatória; desabilitar prepared statements persistentes não significa interpolar valores ou abandonar bind parameters |
| Grants | USAGE no schema e permissões de tabela/função mínimas; USING/WITH CHECK coerentes; default privileges em migrations |
| Owner/FORCE RLS | C já exclui owner do runtime. FORCE pode reforçar tabelas, mas não resolve BYPASSRLS/superuser e não substitui separação de roles |
| Membership em policies | Evitar recursão de policy consultando a própria membership; helper de leitura estreita e revisado se necessário |
| SECURITY DEFINER | Exceção auditada, EXECUTE restrito, sem search_path gravável, sem parâmetro de SQL arbitrário |
| Views | security_invoker para consultas tenant-facing; grants e funções chamadas também devem respeitar fronteira |
| Data API | Schema privado e grants fechados, conforme C. Storage/Auth são entradas separadas e não podem reabrir mutations de domínio |
| Service/admin | Não usar segredo privilegiado como data layer comum. Operações excepcionais com finalidade, escopo e audit |
| Pool/transactions | Pool pequeno por instância e orçamento global; DB timeout/lock timeout definidos; nenhuma chamada PSP/PDF dentro de transaction financeira |
| TLS | Verificação adequada ao driver/endpoint; não desabilitar validação de certificado como solução de conexão |

**Limite de confiança:** custom tenant GUC não é uma identidade assinada pelo banco. Um processo BFF que pode preencher contexto é confiável; RLS nessa configuração protege contra filtros esquecidos e associações indevidas, não contra comprometimento total desse processo com execução de SQL arbitrário. Isso é uma limitação aceita do padrão, não razão para substituir a stack.

### Superfícies fora da query comum

| Superfície | Guard esperado | Situação |
|---|---|---|
| Criar/editar/apagar aggregate | Sessão + membership + role + tenant-safe FKs | Bem definido em C |
| Worker | Assignment corrente e DTO mínimo | C prevê; refletir também nos anexos |
| Claim global de fila | Função/role restrita a claim e metadata necessária | TENANT-001 |
| Handler de task | Tenant derivado da row durável; tipo permitido; sem ator humano fictício | TENANT-001 |
| Webhook | Autenticar integração, resolver account→organization, validar IDs/amount/currency | FIN-002/TENANT-001 |
| Link público | Token de alta entropia armazenado de forma segura, ação/revisão/tenant vinculados, expiração e revogação | QUOTE-001/TENANT-001 |
| Storage list/read/write/delete | Policy específica, READY, assignment/visibilidade e upload reservado | TENANT-002 |
| Analytics | Query RLS e DTO por permissão; cache não serve além desse escopo | TENANT-003 |
| Export | Autorização no pedido, processamento e entrega; artifact privado com expiração; não confiar apenas em link antigo | TENANT-001–003 |
| Erros/constraints | Mensagem externa mínima; não expor detalhes de registros de outro tenant | Detalhe de implementação |
| Migrations | Testes de grants/policies a cada tabela/view/function nova | C prevê gates; manter |

Fks podem confirmar existência por erro se forem expostas sem tratamento; não usar erro bruto do banco como resposta pública. Não há promessa de eliminar todo canal lateral temporal de um banco compartilhado; há obrigação de impedir acesso/inferência direta por interfaces do produto.

### Prova mínima antes de dados reais

Não executada nesta auditoria. Deve cobrir: contexto A/B alternado no mesmo pool; rollback e ausência de contexto; membership suspensa; tentativa de FK cross-tenant; query esquecendo filtro; runtime sem bypass; worker versus owner em Storage/cache; token público de A com IDs de B; task forjada/inbox de conta diferente; export após revogação; view/function recém-migrada. Esses testes validam a estratégia **escolhida**, sem benchmark de stacks alternativas.

## 11. Financial Integrity Review

**FINANCIAL_MODEL_ACCEPTED_WITH_PATCHES**

O modelo de entidades é aceito. O conjunto atual de invariants precisa de FIN-001 antes do freeze, e os contratos FIN-002/003 devem constar do freeze antes de qualquer adapter. Não recomendar event sourcing, ERP financeiro, contabilidade completa ou custodiar saldo de clientes.

### Cenários adversariais obrigatórios

Os números abaixo são expectativas derivadas do modelo, não testes executados contra software.

| Cenário | Resultado correto | Avaliação do Candidate |
|---|---|---|
| Receivable 1.000; payments 400 + 600 | Allocations 400/600; saldo 600 após primeiro e zero após segundo; received total 1.000 | Estrutura e locks suportam |
| Payment 1.500 → A 1.000 + B 500 | Payment único, duas allocations; nenhum received duplicado por join | Estrutura N:N correta |
| Dois requests disputam os últimos 100 do receivable | Um compromete o saldo; outro revalida e falha/retorna conflito explícito | C prevê lock; todos os writers precisam usar o protocolo |
| Mesmo payment alocado simultaneamente a receivables diferentes | Total líquido não excede principal disponível | Bloquear payment também; lock só no receivable é insuficiente |
| Mesmo webhook repetido | Uma inbox identity; nenhum novo fato financeiro após o primeiro processamento | C prevê; FIN-002 fecha identidade econômica |
| Eventos diferentes do mesmo pagamento | Atualizam evidência do payment canônico, não criam pagamentos independentes | FIN-002 |
| PAID chega antes de PENDING | Registrar fato confirmado após validação; evento tardio não regride pagamento | Não percorrer mecanicamente a state machine do attempt para cada evento; FIN-003 |
| Refund parcial: payment 1.000 totalmente alocado, refund 300 | Reversal 300; allocation reversal 300; saldo do receivable reabre 300; principal retido 700 | FIN-001 fecha os limites |
| Refund sobre saldo não alocado: G=1.000, A=700, U=300, refund=200 | Pode devolver 200 de U sem reabrir receivable; U final 100 | Modelo permite; não exigir allocation reversal igual ao refund em todos os casos |
| Mesmo caso anterior, refund=400 | Pelo menos 100 de allocations precisam ser revertidos; distribuição explícita | FIN-001 |
| Chargeback efetivo após allocation | Preservar payment; registrar reversão efetiva e desallocation; atualizar dívida conforme obrigação comercial | FIN-001/003 |
| Disputa pendente | Estado/evidência de disputa; não presumir refund final | FIN-003 |
| Disputa vencida pela empresa após débito | Registrar restauração ligada à reversão, recompor capacidade e saldo conforme vínculo; não criar novo pagamento independente | FIN-003 |
| Manual + PSP para a mesma operação | Um recebimento econômico; evidência adicional ou pendência de reconciliação | FIN-002; não fazer merge automático por valor/data |
| Currency mismatch | Rejeitar allocation; preservar evento para análise sem converter moeda | C já exige mesma moeda |
| Provider/account mismatch | Conta autenticada resolve tenant; evento de conta A não associa recurso de B | TENANT-001/FIN-002 |
| Receivable 1.000, payment bruto 1.000, fee 30 | Dívida liquidada em 1.000; taxa não reabre 30; líquido econômico observado 970 quando aplicável | FIN-003 explicita base alocável |
| Payment com multa/juros/valor diferente | Persistir valor observado; alocar apenas obrigação existente, com ajuste comercial explícito ou saldo não alocado/pendência | Nunca truncar payment para caber no receivable |
| Receivable 1.000, recebido 400, write-off 600 | Saldo exigível zero; received 400 e write-off 600; não rotular tudo PAID | FIN-001 |
| Receivable pago e cancelamento do serviço | Cancelar execução não devolve dinheiro; ajuste da obrigação e refund são commands distintos | C já separa trabalho e dinheiro; fechar guard |
| Refund comercial com perdão da obrigação | Reversal reabre allocation; ajuste/baixa comercial reduz obrigação correspondente | Não deixar cobrança indevida após acordo de cancelamento |
| Reversal duplicado ou superior ao principal | Dedupe e limites impedem repetir/superar principal; fees separados | FIN-001/002 |
| Gerar cobrança da quote e depois do mesmo job | Identificar a obrigação comercial já emitida; parcelas/adiantamentos legítimos têm vínculos próprios; não cobrar duas vezes só porque há duas origens de command | Fechar a identidade de emissão no Detailed Schema |
| Payment de cliente X alocado à dívida de Y | Default: mesmo customer; pagamento por terceiro só com escolha explícita e registro de pagador/beneficiário | Decisão de Detailed Schema, não requer novo módulo |

### Contrato mínimo de concorrência

- Bloquear os aggregates de payment e receivable afetados em ordem determinística; recalcular dentro da transaction. Refund/chargeback/write-off não podem usar um caminho paralelo sem esses locks.
- Unique no DB assegura identidade e vínculo exclusivo; idempotency key de request não substitui unique de negócio.
- Na retry de uma transaction abortada, preservar a identidade do command e não repetir efeito externo dentro da transaction.
- Proibir update/delete ordinário de fatos confirmados; correções auditadas explicitam motivo e relação com fato corrigido.
- Reversão solicitada ao PSP ainda não concluída não reduz principal como se fosse refund efetivo. Guardar intenção/evidência e reconciliar resultado.
- Resultados desconhecidos não são falhas confirmadas. Não fabricar reversal compensatório externo para “desfazer” timeout.

### Contratos de métricas a levar ao Detailed Schema

| Métrica | Contrato mínimo recomendado |
|---|---|
| Billed / faturado operacional | Valor de obrigações emitidas no período, com ajustes/cancelamentos identificados; não reconhecimento de receita fiscal/contábil |
| Received gross | Principal de recebimentos reconhecidos pela política, por data do fato; sem somar attempts ou replicar payments por allocations |
| Refunds/reversals | Principal efetivamente revertido no período, por data do fato; separar devolução, chargeback e correção de registro |
| Received após reversals | Received gross do período menos reversões do período, mais restaurações quando aplicáveis; pode ser negativo num período |
| Received net de fees | Deduzir somente fees conhecidos conforme política e data; “desconhecido” não equivale a zero comprovado |
| Outstanding / open | Saldo exigível numa data: principal ajustado − baixas líquidas − allocations líquidas; considerar todos os fatos até o corte |
| Overdue | Subconjunto do saldo exigível com vencimento anterior à data civil de referência; timezone e fronteira do dia definidos |
| Write-off | Baixa comercial/incobrável, apresentada separadamente do received |
| Expense | DEFER por SCOPE-001; se incluída, somente saída realizada no corte simplificado |
| Net cash | DEFER enquanto disponibilidade, reversões, taxas e cobertura de saídas não forem observadas; não apresentar como saldo bancário |
| Quote conversion | Escolher série/oportunidade como denominador e coorte de envio; revisões não são oportunidades extras |
| Recurrence revenue | Valor atribuível por origem explícita occurrence→trabalho→receivable; definir se a métrica é billed ou received, sem dupla atribuição |
| Field productivity | Jobs/visits concluídos e duração com definição de retorno/no-show; não inventar eficiência por horas se não há apontamento de horas |
| Textile WIP | Saldo por item/unidade/etapa aplicável, conforme TEXTILE-001; passagens e retrabalho não são peças adicionais |

Um dashboard V1 útil continua existindo após deferir expense/net cash: a receber, atrasado, recebimentos registrados, serviços abertos, visitas de hoje, orçamentos e próximas manutenções. As fórmulas devem usar exemplos de fronteira e joins que não multipliquem valores.

## 12. Async Reliability Review

**ASYNC_MODEL_ACCEPTED_WITH_PATCHES**

PostgreSQL outbox + cron protegido continua simples e correto para baixo volume. O Candidate já escolheu as primitives adequadas. ASYNC-001 completa o protocolo; TENANT-001 fecha escopo de execução e OPS-001 fecha recovery após restore.

| Falha induzida | Comportamento necessário |
|---|---|
| Invocation morre antes do claim | Mensagem permanece disponível |
| Morre após claim, antes do efeito | Lease expira; outro claim retoma |
| Duas invocations simultâneas | Claim atômico + SKIP LOCKED; claims distintos ou um vencedor |
| Worker antigo retorna depois de perder lease | Finalização condicional ao claim token falha; resultado deve ser reconciliado se produziu efeito externo |
| Provider demora | Timeout explícito; budget por task/lote; transaction de DB não fica aberta esperando rede |
| Provider aceita efeito e processo morre | Retry com mesma chave; consulta/reconciliação antes de repetir quando não houver garantia de idempotência |
| Chave do provider expirou | Não reenviar operação financeira às cegas; resultado desconhecido vai para reconciliação/revisão |
| Poison message/schema desconhecido | Quarentena/falha terminal com alerta, sem bloquear mensagens independentes |
| Erro transitório | Backoff/jitter, available_at e limite definido; sem loop apertado |
| Falha permanente | Estado terminal na própria tabela; responsável e replay auditado |
| Cron não chega | Próxima execução busca pendências vencidas/catch-up; monitor externo percebe ausência prolongada |
| Webhook chega fora de ordem | Aplicar fatos/recurso autoritativo com regra de domínio; não confiar em ordem de chegada |
| Mesmo evento tem payload ampliado | Campos extras não quebram parsing; versão/tipo não suportados vão para tratamento explícito |
| Deploy durante processamento | Payload versionado; consumer compatível com versões em circulação; rollout não apaga mensagens antigas |
| Cleanup apaga histórico processado | Preservar identidade/dedupe necessária por período compatível com retries/replay; limpeza não autoriza efeito repetido |
| Tenant monopoliza fila | Lotes limitados; medir oldest-ready por tipo/tenant, além do total; fairness simples quando necessário |
| Restore retorna fila para estado antigo | Suspender efeitos externos ambíguos e reconciliar antes de replay; OPS-001 |

**Ordering:** não impor ordem global a email, thumbnail e finance. Se uma mensagem depende de outra, usar versão/estado do aggregate, consulta autoritativa ou dependência explícita; não presumir que `ORDER BY created_at` garante execução serial. Mensagens independentes podem progredir apesar de poison message de outro tenant.

**Atomicidade:** command + audit crítico + outbox no mesmo commit. Claim em transaction curta; chamada externa fora dela; resultado em nova transaction condicional. Para inbox, fato financeiro + marca de processamento idealmente no mesmo commit local; se isso não ocorrer, a identidade do fato deve impedir duplicação na retomada.

**Executor:** endpoint protegido por segredo de cron efetivamente validado, sem confiar em User-Agent; resposta sem cache e sem redirecionamento de login. Executar trabalho aguardado dentro do orçamento da invocation; não retornar 200 e deixar promise solta como mecanismo de durabilidade. Definir batch size/maxDuration/timeouts após medir PDF, fotos e rede no runtime escolhido. Não existe justificativa atual para trocar Vercel pelo simples fato de essas tarefas existirem.

**Efeito não financeiro sem idempotência do provider:** um email pode eventualmente duplicar na janela “enviado, confirmação perdida”; reconhecer esse residual e deduplicar quando suportado. Não prometer exactly-once universal. Para refund/cobrança, resultado desconhecido exige tratamento conservador.

**Gate proporcional:** no piloto, kill/retry/duplicate/concurrency com um handler local e um adapter falso; antes do PSP real, repetir com sandbox e comportamento real de idempotência/reconciliação. Isso é prova de robustez da escolha, não exigência de nova plataforma de jobs.

## 13. Complexity Verdict

**YES_WITH_SIMPLIFICATION**

Está simples o suficiente em infraestrutura, mas não é um CRUD pequeno: há dois fluxos de execução e integridade financeira. A simplicidade depende de implementar verticalmente e não transformar cada conceito em um framework.

### Contagem aproximada e auditável

Contagem por conceitos nomeados em C §§5–7; não é promessa de número final de tabelas.

| Grupo | Conceitos aproximados |
|---|---:|
| Organization/membership/invitation | 3 |
| Customer/contact/location/request/service | 5 |
| Quote revision/item/acceptance | 3 |
| Job/visit, dois assignments, checklist, material usage | 6 |
| Production order/item/operation/quantity event | 4 |
| Receivable/payment/allocation/payment reversal/allocation reversal | 5 |
| Recurrence rule/occurrence | 2 |
| Stored object | 1 |
| Audit/outbox | 2 |
| Subtotal lógico inicial | **31** |
| Associações explícitas de anexos, templates e fatos de baixa/ajuste | **aproximadamente +5 a +12**, conforme corte |
| Attempt/inbox/external reference/conta de integração ao ativar PSP | **aproximadamente +3 a +4**, com alguns já previstos como primitives |
| Expense/subscription/billing event se antecipados | **+3**, recomendados para deferimento |
| Entidades de IA/messaging futuras | Fora da contagem V1 |

O diagrama lógico não é um inventário completo: delivery pode ser tipo de quantity event; quote series pode ser identidade ou tabela; checklist pode exigir instância/item; nada disso deve ser decidido pela contagem acima.

| Dimensão | Contagem/avaliação |
|---|---|
| Boundaries conceituais | 12 na tabela de C, incluindo AI diferido e billing separado |
| Áreas físicas sugeridas | 5; sem obrigação de 12 packages |
| Máquinas de estado explícitas em C §7 | 9: request, quote, job, visit, order, operation, receivable, attempt, payment; occurrence acrescenta a **10ª** |
| Outros ciclos técnicos | Stored object, membership/invitation, inbox/outbox; não criar state-machine engine genérico |
| Providers de infraestrutura no lançamento | 2 recomendados: Vercel + Supabase |
| Outros serviços | SMTP próprio no gate de pagante; pode ser terceiro fornecedor. PSP opcional; IA/Meta ausentes do core |
| Primitives async | Outbox e inbox, mais lease/retry/dedupe como mecanismos compartilhados; cron é wake-up, não outra fila |

**Simplificação necessária:** deferir expense planejada e billing automatizado; não implementar adapters vazios, RRULE, event store, permissions engine ou module-per-package. Attempt e adapter PSP podem chegar depois do manual. As correções de invariants e autoridade diminuem retrabalho sem multiplicar serviços.

**Incrementalidade viável:** Foundation de tenancy/commands; CRM/quote; Field com recebimento manual; recurrence/reporting; Textile com os mesmos serviços comerciais; depois PSP. Isto demonstra viabilidade de construção incremental, não substitui o Implementation Plan solicitado para uma fase posterior. O freeze mantém os dois verticais; a ordem de build não retira o têxtil da tese.

### Custos e sustentabilidade operacional

A base de aproximadamente US$45/mês citada por C é defensável como preço inicial de planos, não orçamento total: E16 documenta Supabase Pro e Vercel Pro; compute, uso, seats, email, storage/egress, impostos e eventual PITR precisam de orçamento. Não existe obrigação de assumir os US$150–300 do cenário R.

SMTP é opcional em parte do protótipo, mas obrigatório no gate de primeiro pagante segundo C §17; portanto “somente dois providers” descreve infraestrutura central, não necessariamente todos os fornecedores operacionais. Não é blocker.

E17 confirma São Paulo no Supabase. Na implementação, aproximar a região de execução do BFF/processor da região do banco quando disponível e verificar latência de transactions. Não pedir multi-region. Fotos, suporte e disciplina de recuperação são riscos de custo mais imediatos que throughput de dezenas de pequenas organizations.

## 14. Freeze Patch Set

Nove patches conceituais agrupam os findings, sem reescrever o Candidate. Apenas PATCH-002 contém o BLOCKER; os demais consolidam escolhas locais no freeze. FIELD-001, REC-001 e ANALYTICS-001 podem ter seu detalhamento final no Detailed Schema, desde que os contratos/base conservadora abaixo sejam referenciados.

### PATCH-001 — Contrato de autoridade e acesso

- **Target section:** C §§4,6.3,8,11,13,24; ADR-006/007/009.
- **Current issue:** identidade SQL, acessos sem usuário, Storage direto e caches não têm contrato único suficiente.
- **Exact conceptual change:** manter runtime sem bypass e SET LOCAL; explicitar modos user/public-capability/system, contexto fail-closed, account→tenant confiável, escopo de claim global, grants de helpers; alinhar Storage a role/assignment/READY, objetos selados e cache a contexto de permissão; registrar a prova de runtime/pooler como gate de Foundation.
- **Severity:** MAJOR — TENANT-001/002/003.
- **Why required:** impede correções improvisadas com service role e vazamentos fora da query RLS.

### PATCH-002 — Conservação e identidade financeira

- **Target section:** C §§6–7,9–10,13,24.
- **Current issue:** desigualdades não fecham reversal/desallocation/baixa; manual+PSP e confirmação/caixa têm ambiguidades.
- **Exact conceptual change:** incorporar os limites e equações de FIN-001; formalizar baixa/ajuste sem apagar fatos; separar correção de registro de refund real; definir recebimento canônico entre canais e principal bruto alocável; distinguir confirmação, disponibilidade, disputa e restauração; nomear métricas compatíveis com o que foi observado.
- **Severity:** BLOCKER para FIN-001; MAJOR para FIN-002/003; ANALYTICS-001 detalhado depois.
- **Why required:** evita criar/reabrir dívida sem causa e contar duas vezes o mesmo dinheiro. Não adiciona contabilidade nem muda as entidades fundamentais.

### PATCH-003 — Aceite e conversão comercial

- **Target section:** C §§6.1–6.3,7,11–12,22.
- **Current issue:** revisão substituída pode continuar elegível; conversão/artefato histórico não têm contrato completo.
- **Exact conceptual change:** fixar elegibilidade/superseding/validade na transaction de aceite; snapshot de tudo que foi apresentado; preservar PDF emitido; conversão exclusiva da origem aceita para destino Field ou Textile; complementos como novo compromisso explícito.
- **Severity:** MAJOR — QUOTE-001.
- **Why required:** preserva exatamente o aceito e impede trabalho duplicado por requests diferentes.

### PATCH-004 — Defaults de Field e cardinalidades

- **Target section:** C §§6–7,14,24.
- **Current issue:** job sem visita, NO_SHOW e retorno após conclusão têm interpretação aberta.
- **Exact conceptual change:** distinguir visita encerrada de serviço realizado; conclusão exige entregáveis/checklist; permitir zero visitas em preparação; registrar job de retorno vinculado como default simples pós-conclusão, sujeito à validação do catálogo de commands. Quote/request de origem permanecem opcionais.
- **Severity:** MAJOR — FIELD-001; MINOR — DOC-001.
- **Why required:** evita encerrar serviço não executado, sem criar nova arquitetura. Campos e guards finais podem ir ao Detailed Schema.

### PATCH-005 — Conservação têxtil

- **Target section:** C §§6–7,13–14,22.4.
- **Current issue:** somas de good/rework/entrega e granularidade por ordem permitem contagem incoerente.
- **Exact conceptual change:** item+unidade é unidade de saldo; good é específico da operação; pronto deriva da operação final aplicável; perdas/retrabalho/correções/entregas não criam peças; entrega parcial não encerra tudo; regras de skip e encerramento com falta ficam explícitas. UI por ordem pode existir para item único.
- **Severity:** MAJOR — TEXTILE-001.
- **Why required:** torna o domínio implementável sem ampliar para PCP/MRP/WMS.

### PATCH-006 — Recorrência mínima estável

- **Target section:** C §§7,13,22,26.
- **Current issue:** data nominal e snooze podem se confundir; conversão/edição não têm contrato.
- **Exact conceptual change:** ocorrência com identidade nominal estável, adiamento separado, conversão exclusiva, histórico preservado, alteração de regra prospectiva e lineage até cobrança. Intervalo simples permanece.
- **Severity:** MAJOR — REC-001, com detalhes no Detailed Schema.
- **Why required:** impede follow-ups e trabalhos duplicados sem engine de calendário avançada.

### PATCH-007 — Completar o protocolo async

- **Target section:** C §§10,12,17,24.
- **Current issue:** lease, falha definitiva e efeito externo incerto não têm tratamento fechado.
- **Exact conceptual change:** claim token/generation, finalização condicional, budgets de task/lote, retries limitados, estado terminal na mesma tabela e replay auditado; conservar identidade externa e reconciliar resultados desconhecidos; consumo inbox atômico/idempotente; cleanup preserva dedupe.
- **Severity:** MAJOR — ASYNC-001.
- **Why required:** fecha crash recovery e concorrência. Manter Vercel Cron/PostgreSQL; nenhum broker novo.

### PATCH-008 — Ciclo de arquivos, payloads e recuperação

- **Target section:** C §§9.4,10–12,16–17.
- **Current issue:** export único não cumpre RPO contínuo; MIME não prova PDF seguro; raw payload não pode ter retenção absoluta.
- **Exact conceptual change:** reserva de quota e limites de processamento; política realista de conteúdo ativo; fatos financeiros separados de raw payload com redaction/retention; catálogo/frequência/responsável de backup e restore DB↔objetos; retomada de integrações após reconciliação.
- **Severity:** MAJOR — OPS-001; UNDERENGINEERED — STORAGE-001/PRIVACY-001.
- **Why required:** evita perda de evidência, exposição desnecessária e repetição externa após restore. Parâmetros/prazos operacionais ficam nos gates, sem exigir storage/provider adicional específico agora.

### PATCH-009 — Remover obrigações V1 não demonstradas

- **Target section:** C §§5,9,13,19,21–22,26; ADR-007.
- **Current issue:** expense planejada e billing tables aparecem como baseline; roles variam de classe.
- **Exact conceptual change:** expense e net cash completo DEFER por default; manter apenas material/custo operacional opcional. Platform Billing permanece separado, mas subscription/event tables aguardam automação; manter controle administrativo mínimo de acesso/limites. Consolidar três roles como corte inicial e esclarecer SMTP no gate comercial.
- **Severity:** OVERENGINEERED — SCOPE-001/BILLING-001; MINOR — DOC-001.
- **Why required:** reduz entrega e testes sem retirar o fluxo congelado de produto.

## 15. Decisions That Must NOT Be Reopened

Salvo nova evidência concreta de inviabilidade:

1. **PostgreSQL relacional/transacional** versus MongoDB ou outro banco de preferência pessoal.
2. **Monólito modular com um deploy inicial** versus microservices/Kubernetes.
3. **Shared schema + organization_id + FKs compostas + RLS/backend authorization**, sem DB por tenant preventivo.
4. **Next.js + TypeScript + Drizzle como implementação recomendada.** Resolver driver/configuração; não trocar stack porque falta um guard.
5. **Supabase para PostgreSQL/Auth/Storage e Vercel para hosting inicial.** A validação de roles/pooling/limites deve ser feita dentro dessa escolha.
6. **Job/visit separados** e **ordem/operação/quantidade têxtil próprias**, com comercial/financeiro compartilhados.
7. **Quote revision e preservação do aceito**, sem event sourcing.
8. **Receivable/payment/allocation/reversal separados.** O blocker financeiro acrescenta limites; não justifica retornar a `paid=true` nem montar ERP contábil.
9. **Manual-first e um PSP depois**, com recursos na conta da organization; sem custódia/split.
10. **Inbox/outbox durável com cron de wake-up**, sem compra preventiva de outra fila.
11. **Três roles iniciais**, desde que se respeite a exposição financeira declarada de MANAGER e os limites de WORKER.
12. **Recorrência simples como prioridade**, sem engine RRULE completo.
13. **Analytics no PostgreSQL**, sem warehouse e sem confundir métricas operacionais com contabilidade.
14. **WhatsApp/IA na segunda camada**, com aprovação humana e commands normais.
15. **Exclusões da tese:** ERP/PCP/MRP/WMS, marketplace, app nativo, IA central e enterprise IAM.

“Não reabrir” orienta o freeze/primeira implementação; não transforma recomendações de provider em compromisso eterno nem impede correção quando surgir fato novo.

## 16. Questions That May Move to Detailed Schema

Estas questões não justificam reabrir stack nem impedem o freeze depois dos patches conceituais:

| Tema | Decisão que pode esperar | Default/limite já suficiente |
|---|---|---|
| IDs/numeração | Tipo exato de UUID, sequência de número humano | Chave opaca e número único por organization |
| Quote series | Linha própria para lock ou outra coordenação relacional | Uma revisão aceita elegível e conversão exclusiva |
| Commands Field | Guard final de conclusão, exceção sem visita, detalhes do retorno | Não concluir só por NO_SHOW; preservar histórico |
| Relacionamentos opcionais | Nulabilidade exata de request/quote/location | Trabalho/orçamento direto admitidos sem entidade fictícia |
| Customer da allocation | Pagamento por terceiro | Mesmo cliente por default; exceção explícita, sem fusão de customers |
| Dinheiro | Escala decimal, rounding, transporte TypeScript, limites | Minor units exatas, principal bruto e moeda compatível |
| Ajustes/baixas | DDL, nome dos fatos e apresentação de statuses | Conservação de FIN-001; operações não definidas proibidas |
| Conta PSP | Provider/account/environment, endpoint e mapper exatos | Tenant derivado da integração autenticada; manual continua funcionando |
| PSP scope | Métodos iniciais, sandbox, fees, KYC, idempotência por endpoint | Ativar somente após spike comercial/técnico; provider continua substituível |
| Refund/disputa | Campos de intenção, efetivação e restauração | Sem fundir estados nem inventar pagamento novo |
| Quantity events | Enum de eventos, correção e estrutura por item | Não somar produção intermediária como final |
| Operação terceirizada | Campos do executor externo | Referência simples e responsável interno; sem AP/vendor portal |
| Transferência parcial entre etapas | Necessidade em piloto | Etapas lineares concluídas por default; sem roteamento industrial |
| Recorrência | Intervalo/dia civil, geração futura, pendências após disable | Identidade nominal imutável, snooze separado, sem RRULE |
| Metrics | SQL, janela, coorte, exemplos e timezone | Mesmas fontes/fatos; sem net cash completo se não observado |
| RLS | DDL de grants/policies/helpers e testes | Runtime real sem bypass; modos de autoridade já decididos |
| Cache | TTL, tags, local store e política de limpeza | Cache privado seguro ou ausência de cache de dados como default |
| Async | Batch size, max attempts, timeout, lease, retenção | Claim ownership e resultado desconhecido/replay já definidos |
| Arquivos | Limites finos, tipos permitidos, scanner/sanitização | Sem confiança em MIME; quota reservada e acesso restrito |
| Backups | Ferramenta, agenda, manifest, RPO por classe | Procedimento contínuo e restore conjunto antes de pagante |
| Privacidade | Prazos/base legal por classe, DPA e subprocessors | Não reter payload bruto indefinidamente; processo cobre derivados/backups |
| Portabilidade Auth | FK para provider identity ou user/profile local mínimo | Isolar SDK/claims; inventariar mapeamento de IDs na migração |
| Deploy/migrations | Expand-contract, compatibilidade de versões e rollback de app | Migrations forward-only não autorizam quebrar código ainda em execução |
| Operations | Break-glass, rotação e responsáveis | Credenciais administrativas recuperáveis; auditoria do uso |

### Revisão dos gates de produção

| Gate | Julgamento | Menor ajuste útil |
|---|---|---|
| Pilot | Adequado para piloto controlado; não precisa de plataforma enterprise | Prova de role/pooler, commands financeiros e isolamento das bordas; fila com fault injection básica. Se houver dados reais, recuperação e política de tratamento proporcional já se aplicam |
| First paying customer | Boa base, com lacuna de operacionalizar recuperação | OPS-001 e política de acesso/retention; SMTP operacional; backup contínuo; restore com app e objetos; não ativar PSP real sem reconciliação |
| 10–100 customers | Razoável como marco de revisão | Antecipar alertas/fairness/PITR/break-glass quando risco justificar; não esperar décimo cliente para recuperar uma conta administrativa |

“Dados consentidos” não deve ser tratado como substituto universal de segurança ou definição da base de tratamento; o contrato deve refletir os tratamentos reais. Não é necessária uma auditoria jurídica completa para fixar essa fronteira.

Owner secundário/break-glass pode ser procedimento e credencial de emergência controlada, não necessariamente contratar segunda pessoa ou adicionar role enterprise. Audit crítico deve sobreviver à desativação de usuário e registrar principal humano/sistema/público corretamente. No Detailed Schema, convites devem ser de uso único e vinculados à identidade destinatária, com expiração e papel não escalável pelo convidado; transferência/remoção de OWNER não pode deixar a organization sem responsável ativo, salvo encerramento administrativo explícito.

### Varredura de consistência interna

| Trechos confrontados | Resultado |
|---|---|
| C §8 membership em toda query × §§10–12 público/worker sem usuário | Lacuna de autoridade, TENANT-001; não exigir usuário fictício |
| C §8 WORKER restrito × Storage membership/prefixo | Regra específica precisa atravessar Storage, TENANT-002 |
| C §9.4 eventos PSP nunca apagados × §§11/16 purge/retention | Contradição de política absoluta, PRIVACY-001 |
| C §6.2 job 0..N × §§1/14 job 1:N | Ambiguidade de cardinalidade, DOC-001 |
| ADR-007 roles FREEZE NOW × C §21 roles RECOMMENDED | Divergência editorial real, DOC-001 |
| C §14 eventos ligados a item × §22.4 granularidade ordem/item aberta | Decisão de saldo precisa permanecer por item, TEXTILE-001 |
| C §7 receivable unidirecional × §9 reversal reabre saldo | Diagrama é incompleto; status derivado deve voltar a aberto, FIN-001 |
| C §7 payment reversals unidirecionais × PSP pode restaurar disputa | Lacuna do contrato de integração, FIN-003; não copiar enums do PSP |
| C §11 backup ensaiado × §17 RPO contínuo | Lacuna operacional, OPS-001 |
| C §19 dois providers/email opcional × §17 SMTP próprio no pagante | Clarificação de orçamento/gate, não inviabilidade |
| C §5 billing tables × apenas integração sofisticada diferida | Ambiguidade de escopo, BILLING-001 |
| C §9 expense justificada pelo pedido × T escopo essencial | Escopo não demonstrado, SCOPE-001; despesas não são expressamente proibidas por T |
| C §12 organization_id opcional × tenant-owned obrigatório | Válido para tarefa de plataforma, desde que tipo/autoridade discriminados; TENANT-001 |
| Entidades citadas ausentes no diagrama resumido | Não é erro por si só: allocation reversal, expense e billing estão descritos em tabelas/texto |
| IA DEFER × contrato de aprovação FREEZE NOW | Consistente: fronteira hoje, implementação depois |
| Inbox/outbox FREEZE NOW × PSP manual-first | Consistente se primitive não obriga integração imediata; inbox pode ser materializada quando primeiro webhook entrar |
| Execução separada × preferência da tese por configuração | Justificada por invariants, sem violação silenciosa da tese |
| Cache/read replica RECOMMENDED/DEFER em níveis diferentes | Consistente quando separado mecanismo básico de infraestrutura futura |

Não foram encontradas outras contradições materiais nos trechos auditados. O pre-sketch perdeu intencionalmente a execução genérica e roles adicionais; isso foi documentado, não é regressão automaticamente inválida. Expenses/billing herdados foram questionados por escopo, não promovidos a requisito histórico.

### Portabilidade e lock-in

| Dependência | Onde pode permanecer | Condição para evitar reescrita do domínio |
|---|---|---|
| Supabase Auth | Adapter de sessão/identidade; schema de infraestrutura | Identidade interna/mapeamento documentado; roles de negócio em membership, não claims permanentes do provider |
| Supabase RLS/Storage | Policies/helpers e adapter de objetos | Claims do Storage não vazam aos aggregates; export inclui keys/bytes/associações |
| PostgreSQL | SQL, FKs, locks, RLS | Lock-in deliberado em PostgreSQL é aceito; portabilidade entre hosts não exige portabilidade para qualquer banco |
| Vercel | Deployment/cron/configuração | Commands e processor executáveis sem imports Vercel no domínio; outro scheduler pode chamar o mesmo entrypoint |
| Next.js | UI, sessão/BFF/transports | Application services não dependem de React/Request/Server Action para validar regras |
| Drizzle | Data access e transaction adapter | Tipos de schema/query não viram contratos públicos do domínio; não criar repository genérico por dogma |
| Asaas | Mapper, credenciais, endpoints, external references | Enums e significado de status traduzidos; conta e identity de recurso preservadas; FIN-002/003 |
| OpenAI/Meta | Adapters futuros | Structured schemas, provenance e aprovação próprios; nenhuma credencial do domínio para o modelo |

A promessa de C — mudar provider sem reescrever o domínio — é **defensável com migração de infraestrutura e dados**, não significa zero esforço. Auth users/sessions, policies específicas, objetos, IDs PSP e secrets precisam de plano operacional. Não há necessidade atual de substituir providers para provar portabilidade completa.

## 17. Final Recommendation

**Próximo passo: aplicar patches e congelar.**

1. Corrigir **FIN-001/PATCH-002** no contrato financeiro. Esse blocker é local e não exige substituir stack, ORM, banco ou modelo central.
2. Incorporar as decisões conceituais de autoridade, quote, quantidade têxtil, async, recuperação e escopo nos patches marcados `FIX DURING FREEZE`. Para itens encaminhados ao Detailed Schema, registrar seu default e critério de resolução; não exigir DDL completo agora.
3. Fazer uma revisão de delta do Candidate corrigido: conferir as equações, exemplos e referências cruzadas. Não repetir pesquisa ampla nem reabrir a stack.
4. Emitir `ARCHITECTURE_FREEZE_v1`; em seguida `Detailed Schema → Implementation Plan → Codex Build`.
5. Na Foundation, executar a prova de RLS/driver/pooler com roles reais e testes dos contraexemplos financeiros. No gate de pagante, validar recuperação contínua e integração externa efetivamente ativada.

**Critério de saída:** nenhum BLOCKER pendente; cada MAJOR resolvido no nível conceitual ou explicitamente aceito com fechamento no Detailed Schema antes da feature; itens de segurança/financeiro não podem ser “aceitos” por simplesmente omitir o guard. Escolha explícita de deferir uma capacidade é válida quando não viola a tese.

Não há evidência para reconstruir a arquitetura. A revisão confirma a maior parte das decisões fundamentais e reduz dois compromissos prematuros: despesas e billing automatizado. O trabalho necessário é tornar os contratos implementáveis e verificáveis na arquitetura já escolhida.

### Registro de verificação externa

Fontes oficiais consultadas em 14/09/2026. Os links sustentam apenas os fatos técnicos indicados; as recomendações, contraexemplos e severidades são análise desta auditoria. Datas exibidas por ferramentas de busca não foram usadas para inferir releases ou disponibilidade futura. Nenhuma opinião de Reddit/blog pessoal foi usada para invalidar decisão.

| ID | Fonte oficial | Fato verificado / limite |
|---|---|---|
| E01 | [PostgreSQL — SET](https://www.postgresql.org/docs/current/sql-set.html) | SET LOCAL termina com transaction e é afetado por rollback a savepoint; não usar estado de sessão para tenant |
| E02 | [Supabase — Connecting to Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres) | Conexão transitória/pooler, custom role, restrições de estado e TLS |
| E03 | [Supabase — Disabling prepared statements](https://supabase.com/docs/guides/troubleshooting/disabling-prepared-statements-qL8lEL) | Supavisor transaction mode e opção postgres.js `prepare: false` |
| E04 | [PostgREST — Transactions](https://postgrest.org/en/latest/references/transactions.html) | Contexto JWT é preparado na camada API; settings podem retornar vazio após transaction; não prova injeção automática em SQL direto |
| E05 | [PostgreSQL — CREATE FUNCTION](https://www.postgresql.org/docs/current/sql-createfunction.html) | SECURITY DEFINER e necessidade de search_path/grants seguros |
| E06 | [Supabase — Storage Access Control](https://supabase.com/docs/guides/storage/security/access-control) | Policies em storage.objects; permissões de upload/upsert; bypass por service key |
| E07 | [Supabase — Storage Ownership](https://supabase.com/docs/guides/storage/security/ownership) | owner_id não concede controle de acesso sozinho |
| E08 | [Vercel — Managing Cron Jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs) | Duplicação, overlap, best-effort delivery e ausência de retry de invocation |
| E09 | [Vercel — Functions Limits](https://vercel.com/docs/functions/limitations) | Runtime/duração limitada e payload de função limitado; justifica upload/download direto para anexos maiores |
| E10 | [Next.js — Data Security](https://nextjs.org/docs/app/guides/data-security) | DAL server-only, DTO mínimo e autorização dentro de cada Server Action |
| E11 | [Asaas — Introdução a Webhooks](https://docs.asaas.com/docs/sobre-os-webhooks) | Persistir antes de responder, reentrega/event ID e authToken no header próprio |
| E12 | [Asaas — Eventos para cobranças](https://docs.asaas.com/docs/webhook-para-cobrancas) | Confirmação versus disponibilidade; refund/disputa/restauração; exemplo de payload com campo de token |
| E13 | [Asaas — Cobranças via cartão de crédito](https://docs.asaas.com/docs/cobrancas-via-cartao-de-credito) | Eventos de confirmação e recebimento não devem ser fundidos sem política |
| E14 | [Supabase — Database Backups](https://supabase.com/docs/guides/platform/backups) | Backup de DB não inclui bytes de Storage; passwords de custom roles precisam de recuperação separada; PITR é opção com custo |
| E15 | [OWASP — File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) | Defesa em camadas; formato/assinatura não garante conteúdo seguro |
| E16 | [Supabase Pricing](https://supabase.com/pricing) e [Vercel Pro](https://vercel.com/docs/plans/pro-plan) | Base de planos não equivale ao custo total de operação |
| E17 | [Supabase — Available regions](https://supabase.com/docs/guides/platform/regions) | São Paulo é opção de região; não elimina subprocessors/transferências de outras camadas |
| E18 | [PostgreSQL — Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) | Owner, BYPASSRLS, políticas permissivas/restritivas e USING/WITH CHECK |

**Limite final da evidência:** nenhuma migration, policy, teste de concorrência, conexão Supabase ou integração PSP foi executada como parte desta auditoria documental. Este relatório especifica o que precisa ser fechado e provado; não declara controles implementados nem testes aprovados.
