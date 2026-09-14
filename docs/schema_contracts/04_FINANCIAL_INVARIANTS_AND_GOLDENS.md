# 04 — Financial Invariants and Goldens — jabotiOS

## Autoridade e linguagem normativa

Freeze §§7,9,10,23,25 é normativo. 02 define os fatos e 03 suas tabelas, FKs, idempotência e locks. Nenhuma contabilidade de partidas dobradas, expense, carteira interna ou net cash é introduzida. As expectativas abaixo são oráculos declarados manualmente, independentes da implementação futura e não calculados por funções do código que será testado.

Todos valores dos casos são minor units BRL (10000=R$100,00), exceto indicação expressa. P1/P2 identificam payments; D1/D2 receivables; a1 allocations; r1 reversals. Tupla `(G,R,A,U)` é saldo pós-command do payment. Dados não informados: tenant A, currency BRL, customer C1, USER/MANAGER ativo, versão atual, relógio K controlado e nenhuma outra row. Cada caso começa isolado, salvo referência explícita ao estado completo anterior.

## Equações obrigatórias

Para payment canônico: `G≥0`; `R=Σpayment_reversals−Σpayment_restorations`, `0≤R≤G`. Por allocation j, `0≤Σallocation_reversals_j≤allocation_j`; `A=Σ(allocation−allocation_reversal)`; `U=G−R−A≥0`. Principal bruto confirmado é alocável antes de settlement. Fee não altera G/R/A/U.

Novo reversal efetivo `r`: `0<r≤G−R`, e soma de retiradas MONEY `x` escolhidas explicitamente satisfaz `max(0,r−U)≤x≤min(r,A)`. Cada retirada referencia a mesma allocation/payment/tenant/currency; nenhuma allocation original excedida e Σretiradas ligadas a esse reversal≤r. Inserir reversal e suas retiradas no mesmo commit. Somas são verificadas em L-FIN de 03, nunca apenas por CHECK.

Por reversal, soma de restorations≤montante original. Restoration diminui R, aumenta U e nunca G. Nova allocation explícita após restoration pode liquidar dívida; não editar/deletar retirada antiga. Soma bruta de reversals ao longo da vida pode exceder G se houver restorations válidas entre eles; é R líquido que tem teto G. Limites por origem continuam obrigatórios.

Por receivable: `P` principal emitido; `D` ajustes DEBIT líquidos de ADJUSTMENT_REVERSAL; `C` CREDIT/CANCEL líquidos de suas reversões; `W` WRITE_OFF líquido de suas reversões; `Ar` allocations líquidas. `O=max(0,P+D−C−W−Ar)`. O command deve também garantir residual não negativo ANTES do max; clamp é defesa de apresentação, não licença para excesso. Ajuste de débito exige nova obrigação autorizada e registrada; correção de ajuste deve referir original e nunca exceder seu saldo. Crédito/baixa≤O corrente; parcela paga é liberada antes de crédito que a extinguiria. Refund reabre dívida pela retirada de allocation; extinção comercial é outro fato.

### Correções que não representam dinheiro

REALLOCATE/RELEASE usam financial_corrections e allocation_reversals com correction_id (payment_reversal_id NULL). Este subtipo de retirada não é refund, não entra em R e não envia outbox PSP. Causa da retirada é XOR. REALLOCATE exige Σnovas allocations vinculadas ao correction = amount = Σretiradas vinculadas; RELEASE exige amount=Σretiradas e zero novas vinculadas. Cada origem conserva saldo.

VOID_DUPLICATE é integral e somente para registro comprovadamente duplicado com R=0. Seu amount deve igualar gross_minor original; todas allocations do registro incorreto são liberadas atomicamente; a row permanece como evidência mas deixa de representar um payment canônico e G efetivo=0. Consulta histórica com cutoff de conhecimento anterior à correção mostra conhecimento antigo; relatório restated com cutoff atual exclui duplicata na data original. Não há fluxo de refund ou recebimento negativo fictício na data da correção. canonical_payment_id deve ser canônico, não invalidado; não permite cadeia/ciclo de aliases de duplicidade. Links externos do duplicado não são movidos por UPDATE: correção resolve alias ao canônico sob prova e impede criar novas referências para row invalidada.

Correção de valor/data de dinheiro real não especificada aqui é recusada; não usar VOID_DUPLICATE para amount arbitrário. Se uma duplicata tem reversals efetivos, precisa reconciliação de evidências antes de qualquer neutralização; V1 não oferece command genérico que simule cash.

## Identidade, autoridade e protocolo transacional

Identidade econômica externa = environment + provider_key + external_account_id + resource_kind PAYMENT + external_resource_id. integration_accounts UNIQUE global torna tenant inequívoco. Inbox event key deduplica entrega; external_reference de PAYMENT/REVERSAL/RESTORATION deduplica efeito. Eventos diferentes do mesmo payment não são pagamentos diferentes. Manual sem prova externa é canônico manual; possível equivalência abre reconciliation_case PENDING e não aumenta received. Correspondência é provada por referência/attempt/evidência autoritativa, nunca apenas customer/valor/data.

L-FIN de 03: lock organization, depois integration accounts, payments, receivables e fatos referenciados em ordem determinística. Relê G/R/A/U e O depois dos locks; facts/audit/receipt/outbox necessário/inbox PROCESSED têm commit único. Sem rede sob lock. Nenhum writer, incluindo manual, webhook, write-off e correction, omite a raiz. Erro de guard faz rollback de toda unidade de trabalho; resultado externo já ocorrido fica como pendência durável em inbox/reconciliation, nunca descartado nem aplicado quebrando invariants.

Registrar recebimento não obriga alocar automaticamente. Quando golden combina registro e allocation, ambos fazem parte de command composto explícito; quando não especifica allocation, U permanece. Attempt é 0..N por receivable; falha/expiração não cria dinheiro, e eventos tardios são conciliados. Disputa pending é evidência; chargeback efetivo é reversal; restoration é fato referenciado. Recurso autoritativo resolve fora de ordem; status não dirige soma de dinheiro.

## Estados derivados, sem flags manuais

Payment canônico: R=0 → CONFIRMED; 0<R<G → PARTIALLY_REVERSED; R=G → REVERSED (então A=U=0). VOID_DUPLICATE é condição de registro invalidado, não um quarto estado de dinheiro recebido. Mantém apresentação/audit separado.

Receivable: se O>0, Ar>0 → PARTIALLY_PAID, senão OPEN; se O=0 e W>0 → WRITTEN_OFF; senão se O=0 e (saldo líquido de CANCEL>0 OU C>0 e Ar=0) → CANCELLED; demais O=0 → PAID. Crédito comercial puro é CANCELLED com settlement_reason=COMMERCIAL_CREDIT e amount_received=0; liquidação mista por crédito+dinheiro é PAID com breakdown explícito, nunca promete recebimento igual ao principal original. settlement_reason e mixed settlement são projeções, não colunas mutáveis. Overdue=(O>0 e due_date<dia civil de referência). Reversão de ajuste/reversal pode reabrir saldo. Job/production cancelado não altera esses estados.

## Auditoria e idempotência de todos os goldens

Cada sucesso monetário inclui audit append-only com modo/principal real, command, origem/destino, amount string, reason/evidence quando exigido, G/R/A/U e O relevantes antes/depois, correlation_id, client_operation_id; receipt guarda IDs de resultado. Se command gera efeito externo, outbox usa key persistida. Uma rejeição não grava audit de sucesso dentro de transaction revertida; log de erro/segurança registra correlation sem segredos, e pendência durável de evidência externa é gravada em transaction própria autorizada. Toda alternativa inválida deve falhar antes de qualquer efeito parcial. Golden read-only não cria audit financeiro artificial.

## Catálogo de goldens financeiros independentes

### FG-001 — Pagamento total

| Aspecto | Oráculo |
|---|---|
| Initial state | D1: P=10000,O=10000; nenhum payment |
| Command/event | RecordManualPayment 10000; AllocatePayment 10000 a D1 na mesma unidade de trabalho |
| Transaction behavior | L-FIN; criar payment e allocation atomicamente |
| Expected rows/facts | 1 payment P1 G=10000; 1 allocation a1=10000; audit/receipt |
| Expected balances | P1 (G,R,A,U)=(10000,0,10000,0); D1 O=0 |
| Expected states/projections | P1 CONFIRMED; D1 PAID |
| Expected audit | PAYMENT_RECORDED e PAYMENT_ALLOCATED; modo USER, ator manager, origens e amounts |
| Expected idempotency behavior | Retry da mesma key retorna P1/a1 sem nova linha |
| Invalid alternatives que devem falhar | paid=true sem payment; allocation 10001; apagar receivable |

### FG-002 — Pagamentos parciais

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000; P1 inexistente |
| Command/event | Registrar 3000 e alocar 3000 |
| Transaction behavior | L-FIN; amount≤U e≤O |
| Expected rows/facts | P1=3000; a1=3000 |
| Expected balances | P1=(3000,0,3000,0); D1 Ar=3000,O=7000 |
| Expected states/projections | D1 PARTIALLY_PAID; P1 CONFIRMED |
| Expected audit | Valor parcial e saldo pós-command |
| Expected idempotency behavior | Replay não acumula segunda parcela |
| Invalid alternatives que devem falhar | Marcar dívida PAID; truncar principal para 3000 |

### FG-003 — Um payment para múltiplos receivables

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=6000; D2 P=4000; mesmo cliente |
| Command/event | Registrar P1=10000; alocar 6000/4000 |
| Transaction behavior | L-FIN; locks D1,D2 em UUID crescente, transaction única |
| Expected rows/facts | 1 payment; a1 D1=6000; a2 D2=4000 |
| Expected balances | P1=(10000,0,10000,0); D1/D2 O=0 |
| Expected states/projections | Ambos PAID; received gross=10000 |
| Expected audit | Uma origem de dinheiro; dois destinos discriminados |
| Expected idempotency behavior | Mesmo command retorna os dois IDs |
| Invalid alternatives que devem falhar | Somar payment após join e anunciar received=20000 |

### FG-004 — Múltiplos payments para um receivable

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000; P1=3000 alocado 3000 |
| Command/event | Registrar P2=7000 e alocar |
| Transaction behavior | L-FIN; recalcular O após lock |
| Expected rows/facts | P2=7000; a2=7000; a1 preservada |
| Expected balances | P1=(3000,0,3000,0); P2=(7000,0,7000,0); D1 Ar=10000,O=0 |
| Expected states/projections | D1 PAID; dois payments canônicos |
| Expected audit | Segunda parcela não substitui primeira |
| Expected idempotency behavior | Key P2 não é key P1; retries individuais estáveis |
| Invalid alternatives que devem falhar | Unique(payment,receivable) confundido com limite de uma parcela; sobrescrever primeiro payment |

### FG-005 — Overpayment preservado

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000 |
| Command/event | Registrar P1=12000; alocar 10000 |
| Transaction behavior | L-FIN; guardar excedente explicitamente |
| Expected rows/facts | P1 gross=12000; allocation=10000 |
| Expected balances | P1=(12000,0,10000,2000); D1 O=0 |
| Expected states/projections | D1 PAID; payment CONFIRMED; saldo não alocado 2000 |
| Expected audit | Payment bruto e saldo pendente expostos |
| Expected idempotency behavior | Replay preserva 12000 |
| Invalid alternatives que devem falhar | Truncar G para 10000; alocar 12000; chamar U de carteira custodial |

### FG-006 — Concorrência de allocations do mesmo payment

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 G=10000,U=10000; D1,D2 O=8000 cada |
| Command/event | T1 aloca 8000 D1; T2 aloca 8000 D2 |
| Transaction behavior | Ambos L-FIN; primeiro commit vence; segundo relê U=2000 e falha INSUFFICIENT_UNALLOCATED |
| Expected rows/facts | Uma allocation 8000; nenhum efeito parcial do perdedor |
| Expected balances | P1=(10000,0,8000,2000); dívida vencedora O=0; outra O=8000 |
| Expected states/projections | Um PAID, outro OPEN |
| Expected audit | Audit de sucesso somente para vencedor; rejeição em log de segurança com correlation |
| Expected idempotency behavior | Retry perdedor com mesma entrada continua falhando; pedido novo de 2000 exige nova key |
| Invalid alternatives que devem falhar | Ambos commitarem A=16000; ajustar valor automaticamente para 2000 |

### FG-007 — Concorrência sobre mesma dívida

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000,O=10000; P1=P2=10000 livres |
| Command/event | T1 aloca P1→D1=10000; T2 P2→D1=10000 |
| Transaction behavior | L-FIN serializa; segundo O=0, rejeita |
| Expected rows/facts | Uma allocation |
| Expected balances | Vencedor U=0; perdedor U=10000; D1 O=0 |
| Expected states/projections | D1 PAID sem Ar=20000 |
| Expected audit | Registrar somente allocation confirmada |
| Expected idempotency behavior | Repetir perdedor não inventa saldo negativo |
| Invalid alternatives que devem falhar | Overallocate dívida; esconder negativo com max(0,...) |

### FG-008 — Webhook duplicado de entrega

| Aspecto | Oráculo |
|---|---|
| Initial state | Conta C LIVE/provider genérico; event e1 confirmado 10000 ainda não ingerido |
| Command/event | Receber e1 duas vezes |
| Transaction behavior | Autenticar ambos; UNIQUE inbox limita a uma entrega; aplicar L-FIN uma vez |
| Expected rows/facts | 1 inbox PROCESSED,1 external_reference PAYMENT,1 payment=10000 |
| Expected balances | P1=(10000,0,0,10000); received=10000 |
| Expected states/projections | Inbox PROCESSED; payment CONFIRMED |
| Expected audit | Evento e1/account/correlation e dedupe registrado; sem segundo money audit |
| Expected idempotency behavior | Segundo HTTP após persistência retorna sucesso seguro; sem novo fato |
| Invalid alternatives que devem falhar | Usar random ID de inbox como identidade econômica; 2 payments |

### FG-009 — Eventos diferentes do mesmo payment

| Aspecto | Oráculo |
|---|---|
| Initial state | e1 criou P1=10000 com recurso tx1 |
| Command/event | e2 indica settlement de tx1 |
| Transaction behavior | Inbox e2 é nova row; identity tx1 resolve P1; L-FIN |
| Expected rows/facts | 2 inbox no total; ainda 1 payment; observation SETTLEMENT |
| Expected balances | P1=(10000,0,0,10000); G total=10000 |
| Expected states/projections | available_at conhecido; payment CONFIRMED |
| Expected audit | SETTLEMENT_OBSERVED, external event distinto |
| Expected idempotency behavior | Repetir e2 não duplica observation; receipt de efeito semântico estável |
| Invalid alternatives que devem falhar | Criar payment por event ID; somar settlement como recebimento novo |

### FG-010 — Webhook fora de ordem

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 G=10000; reversal efetivo 10000 já aplicado; a1=10000 retirada integralmente |
| Command/event | Evento antigo CONFIRMED chega depois do refund |
| Transaction behavior | Consultar recurso/evidência autoritativa fora da transaction; dentro resolver mesmo payment e não regredir |
| Expected rows/facts | Nova inbox PROCESSED e evidência, sem novo payment/allocation |
| Expected balances | P1=(10000,10000,0,0); D1 O=10000 |
| Expected states/projections | P1 REVERSED permanece; D1 OPEN |
| Expected audit | STALE_EVENT_IGNORED com referência |
| Expected idempotency behavior | Event key nova não cria principal novo |
| Invalid alternatives que devem falhar | Zerar R; voltar CONFIRMED só pelo status antigo |

### FG-011 — Manual + PSP duplicate candidate

| Aspecto | Oráculo |
|---|---|
| Initial state | Manual P1=10000 sem identidade externa; possível match por cliente/valor/data |
| Command/event | Webhook tx9 confirmado 10000 |
| Transaction behavior | L-FIN; heurística abre reconciliation_case; não publicar novo payment |
| Expected rows/facts | Inbox RECONCILIATION; case PENDING candidate=P1; evidência preservada |
| Expected balances | P1=(10000,0,0,10000); received continua 10000 |
| Expected states/projections | Pendência explícita; identidade de tx9 ainda não vinculada a P1 |
| Expected audit | DUPLICATE_CANDIDATE com reason/evidence |
| Expected idempotency behavior | Eventos tx9 distintos reusam case único; sem pagamentos adicionais |
| Invalid alternatives que devem falhar | Auto-merge heurístico; novo P2 imediatamente contabilizado |

### FG-012 — Conciliação comprovada de manual com PSP

| Aspecto | Oráculo |
|---|---|
| Initial state | Caso anterior PENDING; prova de tx9/attempt/recibo identifica P1 |
| Command/event | LinkVerifiedPayment tx9→P1 |
| Transaction behavior | L-FIN; conta/moeda/valor conferidos, UNIQUE external reference |
| Expected rows/facts | external_reference PAYMENT tx9→P1; case LINKED; observation evidência |
| Expected balances | P1=(10000,0,0,10000); received=10000 |
| Expected states/projections | Mesmo payment; origem manual original preservada |
| Expected audit | PAYMENT_IDENTITY_LINKED com prova e actor |
| Expected idempotency behavior | Replay LINKED retorna P1 mesmo com outro evento |
| Invalid alternatives que devem falhar | Editar source/gross de P1; criar payment substituto |

### FG-013 — Manual + PSP comprovadamente distintos

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=10000 manual; case tx9 pendente; prova de segunda transferência distinta |
| Command/event | ConfirmDistinctPayment |
| Transaction behavior | L-FIN; prova positiva de transação independente |
| Expected rows/facts | P2=10000; identity tx9→P2; case DISTINCT |
| Expected balances | P1/P2=(10000,0,0,10000); received total=20000 |
| Expected states/projections | Dois payments CONFIRMED |
| Expected audit | DISTINCT_PAYMENT_CONFIRMED com evidência |
| Expected idempotency behavior | Case resolvido não pode ser resolvido outra vez como LINKED |
| Invalid alternatives que devem falhar | Deduplicar só porque valor/data iguais |

### FG-014 — Refund total com dívida paga

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000; P1=(10000,0,10000,0),a1=10000 |
| Command/event | Efetivar refund r=10000; selecionar a1 retirada x=10000 |
| Transaction behavior | L-FIN; faixa x=[10000,10000]; fato e retirada atômicos |
| Expected rows/facts | reversal r1=10000; allocation_reversal a1=10000 ligado r1 |
| Expected balances | P1=(10000,10000,0,0); D1 O=10000 |
| Expected states/projections | P1 REVERSED; D1 OPEN; dívida não perdoada |
| Expected audit | REVERSAL_EFFECTIVE e ALLOCATION_REVERSED |
| Expected idempotency behavior | Recurso refund/receipt unique; replay retorna r1 |
| Invalid alternatives que devem falhar | Apagar payment; debt CANCELLED sem ajuste comercial |

### FG-015 — Refund parcial de principal alocado

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000; P1=(10000,0,10000,0) |
| Command/event | r=3000; x=3000 de a1 |
| Transaction behavior | L-FIN; [3000,3000] |
| Expected rows/facts | r1=3000; ar1=3000 |
| Expected balances | P1=(10000,3000,7000,0); D1 O=3000 |
| Expected states/projections | PARTIALLY_REVERSED; dívida PARTIALLY_PAID |
| Expected audit | Valores originais e líquidos preservados |
| Expected idempotency behavior | Retry não duplica 3000 |
| Invalid alternatives que devem falhar | Reabrir dívida por fee; deixar A=10000 |

### FG-016 — Refund usando somente saldo não alocado

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=(12000,0,10000,2000); D1 O=0 |
| Command/event | r=1500; x=0 |
| Transaction behavior | L-FIN; faixa [0,1500] permite escolha explícita x=0 |
| Expected rows/facts | r1=1500; zero allocation_reversals |
| Expected balances | P1=(12000,1500,10000,500); D1 O=0 |
| Expected states/projections | P1 PARTIALLY_REVERSED; D1 PAID |
| Expected audit | Uso de U explicitado; sem desallocation |
| Expected idempotency behavior | Replay estável |
| Invalid alternatives que devem falhar | Desalocar 1500 por default obrigatório; G reduzido editando row |

### FG-017 — Refund excede saldo não alocado com retirada suficiente

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=(12000,0,10000,2000); D1 O=0 |
| Command/event | r=3000; x=1000 de a1 |
| Transaction behavior | L-FIN; faixa [1000,3000]; seleciona mínimo válido |
| Expected rows/facts | r1=3000; ar1=1000 |
| Expected balances | P1=(12000,3000,9000,0); D1 O=1000 |
| Expected states/projections | P1 PARTIALLY_REVERSED; D1 PARTIALLY_PAID |
| Expected audit | r/x/U_before preservados |
| Expected idempotency behavior | Retry mantém mesma seleção/hash |
| Invalid alternatives que devem falhar | x=0 permite U negativo; retirar 4000>r |

### FG-018 — Refund excede U sem seleção válida

| Aspecto | Oráculo |
|---|---|
| Initial state | Mesmo estado inicial P1=(12000,0,10000,2000) |
| Command/event | r=3000; command oferece x=0 |
| Transaction behavior | L-FIN rejeita ATOMIC_DEALLOCATION_REQUIRED antes de insert |
| Expected rows/facts | Nenhuma reversal ou retirada; se fato externo já ocorreu, inbox RECONCILIATION guarda pendência até seleção autorizada |
| Expected balances | Estado permanece (12000,0,10000,2000); D1 O=0; há fato externo pendente não silenciosamente ignorado |
| Expected states/projections | Pendência visível quando externo, não PROCESSED |
| Expected audit | Falha/pendência com evidência; nenhum audit de reversal aplicada |
| Expected idempotency behavior | Retry idêntico não viola invariant; resolução usa command com seleção explícita |
| Invalid alternatives que devem falhar | Forçar saldo U=-1000; escolher receivable arbitrário sem política |

### FG-019 — Chargeback efetivo

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000; P1=(10000,0,10000,0) |
| Command/event | Provider prova chargeback efetivo de 6000 |
| Transaction behavior | L-FIN; r=6000,x=6000 |
| Expected rows/facts | payment_reversal kind CHARGEBACK 6000; ar=6000 |
| Expected balances | P1=(10000,6000,4000,0); D1 O=6000 |
| Expected states/projections | PARTIALLY_REVERSED; dívida parcial |
| Expected audit | CHARGEBACK_EFFECTIVE com recurso autenticado |
| Expected idempotency behavior | Mesmo efeito reapresentado não duplica |
| Invalid alternatives que devem falhar | Confundir chargeback pendente com efetivo; reduzir debt por perdão automático |

### FG-020 — Dispute pendente

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 PAID; P1=(10000,0,10000,0) |
| Command/event | DISPUTE_OPEN 6000 em evidência externa |
| Transaction behavior | L-FIN observation, sem mudar facts de principal |
| Expected rows/facts | 1 payment_observation DISPUTE_OPEN; zero reversal |
| Expected balances | P1=(10000,0,10000,0); D1 O=0 |
| Expected states/projections | Disputa sinalizada; payment ainda CONFIRMED |
| Expected audit | DISPUTE_OBSERVED sem movimento monetário |
| Expected idempotency behavior | Event/observation semantic key deduplica |
| Invalid alternatives que devem falhar | Reduzir R=6000 só por disputa; usar status como cash effect |

### FG-021 — Restoration após disputa revertida

| Aspecto | Oráculo |
|---|---|
| Initial state | Após chargeback: P1=(10000,6000,4000,0),r1=6000; D1 O=6000 |
| Command/event | Restaurar s=6000 referindo r1, sem realocar |
| Transaction behavior | L-FIN; saldo restaurável r1=6000 |
| Expected rows/facts | payment_restoration=6000 ligada r1; nenhuma allocation antiga editada |
| Expected balances | P1=(10000,0,4000,6000); D1 O=6000 |
| Expected states/projections | P1 CONFIRMED; dívida continua parcial até novo allocation |
| Expected audit | PRINCIPAL_RESTORED com origem/efeito |
| Expected idempotency behavior | Identidade de restoration deduplica; novo evento mesmo efeito não reaplica |
| Invalid alternatives que devem falhar | Criar segundo payment; diminuir allocation_reversal original |

### FG-022 — Restoration com nova allocation explícita

| Aspecto | Oráculo |
|---|---|
| Initial state | Estado pós-restoration (10000,0,4000,6000); D1 O=6000 |
| Command/event | AllocatePayment 6000 a D1 |
| Transaction behavior | L-FIN; nova origem de allocation, U e O conferidos |
| Expected rows/facts | a2=6000; a1=10000 e ar1=6000 continuam |
| Expected balances | P1=(10000,0,10000,0); D1 O=0 |
| Expected states/projections | CONFIRMED/PAID |
| Expected audit | Novo allocation com referência ao contexto da restoration |
| Expected idempotency behavior | Retry cria uma única a2 |
| Invalid alternatives que devem falhar | Ressuscitar a1 por UPDATE; A=16000 |

### FG-023 — Write-off parcial

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000,O=10000; sem payment |
| Command/event | WriteOff 2500 |
| Transaction behavior | L-FIN; 2500≤O |
| Expected rows/facts | receivable_adjustment WRITE_OFF=2500 |
| Expected balances | D1 W=2500,Ar=0,O=7500; G=R=A=U=0 no conjunto vazio |
| Expected states/projections | D1 OPEN com baixa parcial; received=0 |
| Expected audit | WRITE_OFF com motivo e ator O/M |
| Expected idempotency behavior | Replay não duplica baixa |
| Invalid alternatives que devem falhar | Contar write-off como received; marcar PAID |

### FG-024 — Payment + write-off

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000; P1=7000,a1=7000; O=3000 |
| Command/event | WriteOff 3000 |
| Transaction behavior | L-FIN; saldo exato |
| Expected rows/facts | adjustment WRITE_OFF=3000 |
| Expected balances | P1=(7000,0,7000,0); D1 W=3000,Ar=7000,O=0 |
| Expected states/projections | D1 WRITTEN_OFF (mista, saldo zero); received=7000 |
| Expected audit | Motivo de baixa do saldo residual |
| Expected idempotency behavior | Mesmo command não reduz dívida abaixo de zero |
| Invalid alternatives que devem falhar | Apresentar 10000 recebidos; state PAID escondendo baixa |

### FG-025 — Cancelamento comercial não pago

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000,O=10000 |
| Command/event | CancelReceivable 10000 |
| Transaction behavior | L-FIN; cancelar todo O atual |
| Expected rows/facts | adjustment CANCEL=10000; nenhuma payment/reversal |
| Expected balances | D1 C=10000,O=0; received=0 |
| Expected states/projections | D1 CANCELLED |
| Expected audit | Commercial reason e fonte de autorização |
| Expected idempotency behavior | Replay retorna ajuste existente |
| Invalid alternatives que devem falhar | Enviar refund PSP sem payment; apagar obrigação |

### FG-026 — Cancelamento comercial sobre dívida paga

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000; P1=(10000,0,10000,0) |
| Command/event | Liberar allocation por correction 10000; CANCEL 10000, sem refund |
| Transaction behavior | L-FIN; release+ajuste atômicos; crédito≤O recalculado |
| Expected rows/facts | financial_correction RELEASE_ALLOCATION=10000; ar correction=10000; CANCEL=10000 |
| Expected balances | P1=(10000,0,0,10000); D1 C=10000,O=0 |
| Expected states/projections | Dívida CANCELLED; dinheiro permanece confirmado e não alocado |
| Expected audit | Correção de aplicação e cancelamento em fatos distintos |
| Expected idempotency behavior | Chaves dos fatos retornam mesmo resultado |
| Invalid alternatives que devem falhar | Confundir cancel com refund; manter Ar=10000 e C=10000 escondendo saldo negativo |

### FG-027 — Correction sem dinheiro: realocação

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000 PAID; D2 P=10000 OPEN; mesmo customer; P1=(10000,0,10000,0) |
| Command/event | Realocar 4000 de D1 para D2 |
| Transaction behavior | L-FIN; correction REALLOCATE x=4000; release e destino no mesmo commit |
| Expected rows/facts | correction=4000; ar1 correction=4000; a2 D2=4000 |
| Expected balances | P1=(10000,0,10000,0); D1 O=4000; D2 O=6000 |
| Expected states/projections | P1 CONFIRMED; ambas dívidas parciais; received inalterado |
| Expected audit | CORRECTION_REALLOCATE com origem/destino/reason |
| Expected idempotency behavior | Retry não transfere outros 4000 |
| Invalid alternatives que devem falhar | Criar payment_reversal=4000; emitir refund remoto; reescrever a1 |

### FG-028 — Correction de duplicata interna sem refund

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 e P2 registrados 10000 cada como o mesmo dinheiro; D1 P=10000 recebeu a2 de P2; P1 U=10000; ambos R=0 |
| Command/event | VOID_DUPLICATE P2→P1; liberar a2=10000; alocar P1→D1=10000 |
| Transaction behavior | L-FIN bloqueia ambos; prova de duplicata; full neutralization |
| Expected rows/facts | correction VOID_DUPLICATE 10000; ar correction em P2 10000; nova allocation P1 10000; P2 bruto original permanece row |
| Expected balances | P1=(10000,0,10000,0); P2 registro inválido=(0,0,0,0); D1 O=0; received restated=10000 |
| Expected states/projections | Somente P1 canônico; nenhum cash outflow |
| Expected audit | RECORD_DUPLICATE_CORRECTED com proof, P1/P2 e before/after |
| Expected idempotency behavior | Unique VOID_DUPLICATE P2 impede repetição, sem refund key |
| Invalid alternatives que devem falhar | Neutralizar P2 com R>0; criar refund fictício; alterar gross_minor de P1/P2 |

### FG-029 — Reversal duplicado semanticamente

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=(10000,3000,7000,0); refund recurso rf1 aplicado |
| Command/event | Webhook novo event e9 referente ao mesmo rf1 |
| Transaction behavior | L-FIN resolve external_reference REVERSAL rf1 |
| Expected rows/facts | Nova inbox, zero novos reversal/ar |
| Expected balances | P1=(10000,3000,7000,0); D1 O=3000 |
| Expected states/projections | Sem regressão/duplicação |
| Expected audit | EFFECT_ALREADY_APPLIED com referência original |
| Expected idempotency behavior | Dedupe por refund resource, não só evento |
| Invalid alternatives que devem falhar | Criar reversal porque e9 ainda não existia |

### FG-030 — Currency mismatch

| Aspecto | Oráculo |
|---|---|
| Initial state | Organização BRL; P1=10000 BRL, D1 BRL |
| Command/event | Payload/command tenta USD ou allocation currency USD |
| Transaction behavior | Rejeitar validação e CHECK/FK; nenhum commit monetário |
| Expected rows/facts | Nenhuma row USD; inbox inválida pode ir RECONCILIATION |
| Expected balances | Saldos BRL inalterados |
| Expected states/projections | Erro CURRENCY_MISMATCH |
| Expected audit | Evidência mínima sem processar principal |
| Expected idempotency behavior | Retry não converte moeda automaticamente |
| Invalid alternatives que devem falhar | FX automático; aceitar char(3) qualquer sem whitelist |

### FG-031 — Tenant mismatch

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 tenant A; D1 tenant B |
| Command/event | Allocation A→B com IDs válidos isoladamente |
| Transaction behavior | Contexto/RLS e FK composta negam; rollback |
| Expected rows/facts | Nenhuma allocation/audit de sucesso cross-tenant |
| Expected balances | Saldos ambos inalterados |
| Expected states/projections | Forbidden/constraint error sem vazar existência de B |
| Expected audit | Security log correlation e IDs redigidos conforme policy |
| Expected idempotency behavior | Retry não muda authority |
| Invalid alternatives que devem falhar | FK apenas id; SYSTEM pega tenant do payload |

### FG-032 — Provider/account/environment mismatch

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 associado C1 LIVE/provider X tx1; conta C2 é outra identidade |
| Command/event | Evento C2 ou TEST tenta alterar P1 por ID do payload |
| Transaction behavior | Resolver conta autenticada e canonical key; rejeitar associação/reconciliation |
| Expected rows/facts | Nenhum fato aplicado a P1; caso/evidência na conta autorizada se aplicável |
| Expected balances | P1 saldos inalterados |
| Expected states/projections | Pendência de account mismatch |
| Expected audit | ACCOUNT_IDENTITY_MISMATCH sem secrets |
| Expected idempotency behavior | Repetições deduplicadas no inbox de C2 |
| Invalid alternatives que devem falhar | Pesquisar tx1 sem account/environment; reutilizar secret de outro tenant |

### FG-033 — Fee conhecida não reabre dívida

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 G=10000 alocado=10000 a D1; R=0 |
| Command/event | FEE_KNOWN=300; SETTLEMENT disponível em outra data |
| Transaction behavior | L-FIN; observações sem alteração de principal |
| Expected rows/facts | 1 fee observation=300; 1 settlement observation |
| Expected balances | P1=(10000,0,10000,0); D1 O=0; net known fees=9700 no período de confirmação com cobertura completa |
| Expected states/projections | P1 CONFIRMED; D1 PAID |
| Expected audit | FEE_OBSERVED e SETTLEMENT_OBSERVED |
| Expected idempotency behavior | Evento fee duplicado não soma fee cumulativa duas vezes |
| Invalid alternatives que devem falhar | Transformar G em 9700; reabrir O=300 |

### FG-034 — Payment tardio após attempt expirado

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000 OPEN; attempt T1 EXPIRED requested=10000 |
| Command/event | Recurso PSP prova tx1 confirmado após expires_at |
| Transaction behavior | Buscar evidência; L-FIN cria payment canônico ligado T1; confirmar alocação se command explícito |
| Expected rows/facts | P1=10000; identity tx1; observation; attempt SUCCEEDED com expiração original preservada; a1=10000 se instruído |
| Expected balances | P1=(10000,0,10000,0); D1 O=0 |
| Expected states/projections | SUCCEEDED por evidência; não rejeitar dinheiro por expiry |
| Expected audit | LATE_PAYMENT_CONFIRMED com datas/evidência |
| Expected idempotency behavior | tx1 único; attempt não limita número de fatos econômicos distintos |
| Invalid alternatives que devem falhar | Descartar webhook; ressuscitar tentativa emitindo outra cobrança |

### FG-035 — Reversal além do principal disponível

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=(10000,8000,0,2000) |
| Command/event | Tentar r=2001 |
| Transaction behavior | L-FIN rejeita r>G−R |
| Expected rows/facts | Nenhum novo reversal |
| Expected balances | P1=(10000,8000,0,2000) |
| Expected states/projections | Estado inalterado |
| Expected audit | Rejeição AMOUNT_EXCEEDS_REVERSIBLE |
| Expected idempotency behavior | Retry não altera limite |
| Invalid alternatives que devem falhar | R=10001; clamp de saldo esconde violação |

### FG-036 — Restoration além do reversal específico

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 G=10000; r1=3000,r2=2000; s1 de r1 já=2000; A=0; R=3000,U=7000 |
| Command/event | Restaurar 1001 referindo r1 |
| Transaction behavior | L-FIN rejeita: r1 saldo=1000, mesmo havendo r2 |
| Expected rows/facts | Nenhuma restoration nova |
| Expected balances | P1=(10000,3000,0,7000) |
| Expected states/projections | PARTIALLY_REVERSED |
| Expected audit | ORIGIN_RESTORABLE_LIMIT |
| Expected idempotency behavior | Retry continua falhando |
| Invalid alternatives que devem falhar | Usar teto global R=3000 para exceder origem r1 |

### FG-037 — Retiradas de allocation acima do original

| Aspecto | Oráculo |
|---|---|
| Initial state | a1=6000; ar1 anterior=5000; P1 G=10000,R=5000,A=1000,U=4000 |
| Command/event | Novo refund r=2000 escolhe x=1001 de a1 |
| Transaction behavior | L-FIN rejeita saldo allocation=1000 |
| Expected rows/facts | Nenhum fato novo |
| Expected balances | P1=(10000,5000,1000,4000) |
| Expected states/projections | Inalterado |
| Expected audit | ALLOCATION_ORIGIN_LIMIT |
| Expected idempotency behavior | Mesmo request não reaplica |
| Invalid alternatives que devem falhar | Usar apenas x≤r ignorando saldo da allocation |

### FG-038 — Retirada x maior que reversal

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=(10000,0,6000,4000); D1 P=6000 PAID |
| Command/event | r=1000, x=2000 |
| Transaction behavior | L-FIN rejeita x>min(r,A)=1000 |
| Expected rows/facts | Nenhum novo fato |
| Expected balances | P1=(10000,0,6000,4000); D1 O=0 |
| Expected states/projections | Inalterado |
| Expected audit | REVERSAL_DEALLOCATION_LIMIT |
| Expected idempotency behavior | Replay de inválido não cria facts |
| Invalid alternatives que devem falhar | Usar refund para realocar livremente além de r |

### FG-039 — Concorrência allocation versus refund

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=(10000,0,0,10000); D1 O=10000 |
| Command/event | T1 allocate 10000; T2 refund 3000 com x=0 |
| Transaction behavior | Se T1 vence, T2 relê U=0 e falha seleção; se T2 vence, T1 relê U=7000 e falha amount |
| Expected rows/facts | Exatamente uma operação monetária aceita; perdedora rollback/pendência externa |
| Expected balances | T1 vence: (10000,0,10000,0),D1 O=0. T2 vence: (10000,3000,0,7000),D1 O=10000 |
| Expected states/projections | Estado depende ordem, nunca U<0 |
| Expected audit | Commit order e rejection com correlation |
| Expected idempotency behavior | Nenhum retry adapta x/amount silenciosamente |
| Invalid alternatives que devem falhar | Ambas validarem contra snapshot anterior ao lock |

### FG-040 — Concorrência allocation versus write-off

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000 OPEN; P1 U=10000 |
| Command/event | T1 allocate 10000; T2 writeoff 10000 |
| Transaction behavior | Primeiro L-FIN vence; segundo lê O=0 e rejeita |
| Expected rows/facts | Uma allocation OU um writeoff |
| Expected balances | T1 vence D1 Ar=10000,W=0,O=0,P1 U=0. T2 vence Ar=0,W=10000,O=0,P1 U=10000 |
| Expected states/projections | PAID OU WRITTEN_OFF |
| Expected audit | Motivo de baixa somente se commitada |
| Expected idempotency behavior | Retry não reduz dívida duas vezes |
| Invalid alternatives que devem falhar | Ar+W=20000 escondido por max(0,...) |

### FG-041 — Boundary de menor unidade e arredondamento

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=1 minor; nenhum payment |
| Command/event | Registrar/alocar 1; quote q=0.005 unidade escala3 × preço100 minor |
| Transaction behavior | L-FIN no dinheiro; rounding half-up exato no quote |
| Expected rows/facts | P1=1;a1=1; subtotal quote=1 |
| Expected balances | P1=(1,0,1,0); D1 O=0 |
| Expected states/projections | PAID; zero fee só se observation explícita |
| Expected audit | Amount string 1 preservado |
| Expected idempotency behavior | Chave não depende formatação monetária exibida |
| Invalid alternatives que devem falhar | q com escala incompatível; allocation0; float0.1/0.2 em cálculo |

### FG-042 — Boundary máximo e overflow

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=9000000000000000; P1 G igual e U igual |
| Command/event | Alocar valor máximo; depois tentar registrar amount=9000000000000001 |
| Transaction behavior | Primeiro válido com integer exato; segundo rejeitado no banco/validação |
| Expected rows/facts | 1 payment e allocation no limite; nenhuma row acima |
| Expected balances | P1=(9000000000000000,0,9000000000000000,0); D1 O=0 |
| Expected states/projections | PAID sem perda de precisão |
| Expected audit | Valores em strings decimais |
| Expected idempotency behavior | Hash usa valor inteiro canônico |
| Invalid alternatives que devem falhar | Parse em Number sem prova de limite seguro; overflow de SUM(bigint) castado de volta sem guard |

### FG-043 — Ajuste comercial e reversão limitada

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 P=10000; CREDIT=2000; WRITE_OFF=1000; O=7000 |
| Command/event | ADJUSTMENT_REVERSAL 500 referindo CREDIT original |
| Transaction behavior | L-FIN; saldo credit original≥500 |
| Expected rows/facts | 1 adjustment reversal=500 original CREDIT |
| Expected balances | D1 P=10000,C=1500,W=1000,Ar=0,O=7500; received=0 |
| Expected states/projections | OPEN; billed líquido restated/event conforme 05 |
| Expected audit | Origem credit e motivo de correção |
| Expected idempotency behavior | Reversal original unique command impede duplicata; parcelas futuras até saldo |
| Invalid alternatives que devem falhar | Tratar reversão de credit como payment; reverter>2000 no acumulado |

### FG-044 — Fee desconhecida e fee zero conhecida

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=10000 sem fee observation; P2=2000 com FEE_KNOWN=0; ambos no período |
| Command/event | Consultar métricas |
| Transaction behavior | Read-only sob USER O/M; K fixado |
| Expected rows/facts | Nenhum novo fato |
| Expected balances | gross=12000; net reversals=12000; net known fees=NULL agregado completo; fee coverage 1/2 e amount coverage 2000/12000 |
| Expected states/projections | Valor não apresentado como net cash |
| Expected audit | Query/export audit só se sensível; nenhuma mutation audit |
| Expected idempotency behavior | Leitura repetida mesmo K idêntica |
| Invalid alternatives que devem falhar | NULL fee tratado como zero comprovado; ocultar cobertura |

### FG-045 — Refund em período posterior ao recebimento

| Aspecto | Oráculo |
|---|---|
| Initial state | P1=10000 confirmado em agosto; setembro inicia com D1 PAID |
| Command/event | Refund efetivo 3000 em setembro,x=3000 |
| Transaction behavior | L-FIN registra effective_at setembro |
| Expected rows/facts | r1=3000 e ar1=3000 em setembro |
| Expected balances | P1=(10000,3000,7000,0); D1 O=3000; setembro gross=0,reversals=3000,net=-3000 |
| Expected states/projections | PARTIALLY_REVERSED; fluxo negativo permitido |
| Expected audit | Datas de confirmação/fato/registro distintas |
| Expected idempotency behavior | Evento tardio mantém data econômica e cutoff de conhecimento |
| Invalid alternatives que devem falhar | Filtrar refunds pela data de criação do payment e mostrar zero setembro |

### FG-046 — Falha antes do commit e retry

| Aspecto | Oráculo |
|---|---|
| Initial state | D1 O=10000; P1 U=10000 |
| Command/event | Allocate10000, processo falha antes do commit |
| Transaction behavior | Rollback automático da transaction L-FIN inteira |
| Expected rows/facts | Nenhuma allocation/audit/receipt de sucesso persistida; retry cria uma de cada |
| Expected balances | Após falha P1 A=0,U=10000; após retry A=10000,U=0; D1 O=0 |
| Expected states/projections | Resultado somente após commit |
| Expected audit | Log da falha separado do audit de sucesso |
| Expected idempotency behavior | Mesma key reutilizada, sem receipt prematuro |
| Invalid alternatives que devem falhar | Audit/receipt commitado separado do fato; efeito financeiro externo dentro da transaction |

### FG-047 — Mesmo idempotency key com payload diferente

| Aspecto | Oráculo |
|---|---|
| Initial state | Command allocate key k1 amount3000 commitado |
| Command/event | Repetir k1 amount4000 |
| Transaction behavior | Lookup receipt sob L-FIN compara hash e rejeita IDEMPOTENCY_CONFLICT |
| Expected rows/facts | Nenhuma segunda allocation |
| Expected balances | P1 G=10000,A=3000,U=7000; D1 P=10000,O=7000 |
| Expected states/projections | Estado inicial preservado |
| Expected audit | Conflito registrado sem reexecutar command |
| Expected idempotency behavior | Mesma key+mesmo hash retornaria original |
| Invalid alternatives que devem falhar | Aceitar last write wins; ignorar hash |

### FG-048 — Claim obsoleto não aplica fatos

| Aspecto | Oráculo |
|---|---|
| Initial state | Inbox e1 generation1 tokenA; lease expira e generation2 tokenB vence |
| Command/event | WorkerA tenta criar payment e finalizar com tokenA |
| Transaction behavior | L-FIN revalida claim; mismatch causa rollback integral |
| Expected rows/facts | A não grava facts; B pode criar exatamente 1 payment |
| Expected balances | Antes B G=0; após B G=10000,U=10000 |
| Expected states/projections | Inbox PROCESSED apenas por B |
| Expected audit | STALE_CLAIM_REJECTED; sucesso por B |
| Expected idempotency behavior | Canonical identity protege mesmo se B recebe replay |
| Invalid alternatives que devem falhar | A grava payment antes de checar claim; stale worker sobrescreve tokenB |

### FG-049 — Reversal seguido de restoration parcial e novo reversal

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 G=10000;a1=10000;r1=6000/ar1=6000;s1=2000; A=4000,R=4000,U=2000 |
| Command/event | Novo reversal r2=3000; x=1000 |
| Transaction behavior | L-FIN; faixa [1000,3000] |
| Expected rows/facts | r2=3000; ar2=1000 referindo a1; s1 original preservada |
| Expected balances | P1=(10000,7000,3000,0); D1 O=7000; ar acumulado a1=7000≤10000 |
| Expected states/projections | PARTIALLY_REVERSED |
| Expected audit | Origem de cada reversal/restoration e seleção explícita |
| Expected idempotency behavior | Reapresentar s1/r2 não muda saldos |
| Invalid alternatives que devem falhar | Limitar soma bruta histórica de reversals a G ignorando restorations válidas; subtrair restoration de allocation reversals |

### FG-050 — Pagamento por terceiro explicitamente autorizado

| Aspecto | Oráculo |
|---|---|
| Initial state | P1 customer pagador C1 G=10000 livre; D1 devedor C2 P=10000 |
| Command/event | O/M aloca10000 com third_party_reason e evidência |
| Transaction behavior | L-FIN; autoriza exceção; moeda/tenant ainda iguais |
| Expected rows/facts | allocation third_party_reason não vazio; audit pagador/devedor |
| Expected balances | P1=(10000,0,10000,0); D1 O=0; received by payer C1=10000; billed by debtor C2=10000 |
| Expected states/projections | D1 PAID; customers não fundidos |
| Expected audit | THIRD_PARTY_ALLOCATION_APPROVED |
| Expected idempotency behavior | Replay preserva motivo e vínculo |
| Invalid alternatives que devem falhar | WORKER faz exceção; atribuir received by payer a C2; cross-tenant permitido por motivo |

### FG-051 — Origem comercial duplicada por retry ou alias

| Aspecto | Oráculo |
|---|---|
| Initial state | Série S1 aceita revisãoQ3 convertida jobJ1; emitir parcela1 de10000; nenhuma dívida prévia |
| Command/event | T1 IssueReceivable quoteQ3/parcela1; T2 tenta jobJ1/parcela1 com operation_id diferente |
| Transaction behavior | L-FIN normaliza ambos para origin_kind QUOTE,origin_key=Q3 UUID textual; primeiro cria,segundo retorna existente se conteúdo idêntico; mismatch falha |
| Expected rows/facts | Uma receivable D1 de10000,source_quote_id=Q3,installment_no=1; nenhum segundo principal |
| Expected balances | D1 P=10000,O=10000; billed=10000; nenhum payment |
| Expected states/projections | D1 OPEN; origem aceita e execução rastreáveis |
| Expected audit | RECEIVABLE_ISSUED com origem canônica; retry aponta paraD1 |
| Expected idempotency behavior | UNIQUE protege origem normalizada mesmo com outra operation_id; request hash divergente não sobrescreve |
| Invalid alternatives que devem falhar | Billed20000 por cobrar a mesma parcela via quote e job; parcela2 sem acordo explícito |

### FG-052 — Cutoff temporal de correção sem cash fictício

| Aspecto | Oráculo |
|---|---|
| Initial state | t1: registros P1/P2 gross10000 cada por erro,sem allocations; t2: VOID_DUPLICATE integral P2→P1,R=0; K depois de t2 |
| Command/event | Consultar snapshot T entre t1/t2; consultar snapshot T depois t2; consultar gross restated do período t1 |
| Transaction behavior | Read-only REPEATABLE READ; balances aplicam correction quando effective_at≤T; gross restated exclui duplicata conhecida em K no período original |
| Expected rows/facts | Nenhuma row nova; correction já possui created_at/effective_at e prova; bruto original preservado |
| Expected balances | Snapshot antes t2: P1/P2=(10000,0,0,10000). Depois t2: P1=(10000,0,0,10000),P2 técnico=(0,0,0,0). Gross restated t1=10000; R=0 sempre |
| Expected states/projections | Correção explica delta não monetário dos registros; não promete igualdade entre fluxo restated e diferenças de snapshots históricos sem ponte de correções |
| Expected audit | Nenhum audit monetário por consulta; export inclui T,K e restatement mode |
| Expected idempotency behavior | Mesmo P/T/K e snapshot lógico produz mesmas fórmulas; sem inserir receipt de leitura |
| Invalid alternatives que devem falhar | Aplicar G=0 antes de correction efetiva e manter A histórica; inventar refund10000 em t2 para reconciliar relatórios |

## Matriz de cobertura e execução futura

| Invariant/risco | Goldens |
|---|---|
| FIN-01/02 conservação e N:N | FG-001 a FG-007, FG-041/042 |
| FIN-03/04 reversal e seleção x | FG-014 a FG-019, FG-029, FG-035/037/038/039/049 |
| FIN-05 restoration | FG-021/022/036/049 |
| FIN-06 dívida/baixa/ajuste | FG-023 a FG-026, FG-040/043 |
| FIN-07 identidade econômica | FG-008 a FG-013, FG-029/032 |
| FIN-08 correction | FG-026/027/028/047 |
| FIN-09 fee/settlement/dispute | FG-009/020/033/044/045 |
| FIN-10 retries/claims/atomicidade | FG-008/010/018/029/034/046/047/048 |
| Tenant/currency/terceiro | FG-030/031/032/050 |

A numeração dos casos é a autoridade desta suíte. Valores esperados não devem ser produzidos pelo reducer testado. Testes futuros comparam: rows criadas/preservadas, relações e causa XOR, saldos, estados, audit, receipt e ausência de efeito remoto indevido. Corridas usam duas conexões reais com barreira após começar, sem validar ambas fora do lock. Ordem de vencedor pode variar; apenas resultados enumerados são aceitáveis. Executar com role runtime e pooler reais para gates de tenancy; este documento não afirma que código ou banco já foram implementados/testados.

### Boundary adicional de origem comercial

IssueReceivable para a mesma origem/parcelamento duas vezes retorna mesma obrigação; uma segunda chamada por alias quote→job não pode duplicar a mesma parcela. Sob L-FIN, command normaliza origem comercial a revisão aceita quando existir; job/order sem revisão aceita usa própria identidade; MANUAL usa origin_key fornecida uma vez. UNIQUE protege mesma origem; guard da cadeia protege alias. Parcelas distintas têm installment_no distinto e acordo explícito, sem engine de billing. Isso é requisito FIN-11, coberto também no contrato 03 e na revisão cruzada.

## DEPENDENCIES ON NEXT CONTRACT

05 usa estes fatos como única base de received, reversals e dívida e define data/coorte. O futuro plano poderá ordenar implementação, mas não escolher fórmulas novas. Casos usam somente as tabelas de 03 e entidades de 02.

## NO OPEN ARCHITECTURAL DECISIONS

Nenhum FREEZE_CONFLICT identificado. Correções e adaptações físicas foram explicitadas sem substituir o contrato G/R/A/U. Não há código, migration executada, contabilidade de partidas dobradas ou Implementation Plan.
