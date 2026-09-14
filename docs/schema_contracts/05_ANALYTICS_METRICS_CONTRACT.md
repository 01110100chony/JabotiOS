# 05 — Analytics Metrics Contract — jabotiOS

## Autoridade e âmbito

Freeze §§9.6,13,14,23,25; contratos 02,03,04. Métricas derivadas exclusivamente do PostgreSQL operacional, sem segunda verdade, warehouse, DRE, net cash completo, lucro fiscal ou expense. O catálogo possui 44 metric contracts; componentes/coverage/metadados explicitamente incluídos em cada contrato não são métricas adicionais independentes.

## Contrato temporal e numérico comum a cada métrica

P é intervalo semiaberto `[start,end)` de dias civis no timezone IANA Z explicitado na consulta. Z default=organization.timezone capturado no início do relatório, não timezone do browser/servidor. Limites civis são convertidos para UTC separadamente, preservando dias de 23/25h em zonas com DST. T é corte de saldo inclusivo para timestamp; um saldo de fim de período usa fatos com timestamp<end, sem inventar 23:59:59.999. K é cutoff de conhecimento/consulta. Toda row considerada tem created_at≤K e observações respeitam observed_at≤K; fatos monetários/quantitativos também respeitam sua data econômica quando métrica usa T/P. source/provider recebido tarde não muda automaticamente occurred/effective date para now.

Relatório histórico financeiro suporta (P ou T, K). K atual produz histórico restated com correções de registro conhecidas; K anterior reproduz o conhecimento daquela data a partir de facts imutáveis. VOID_DUPLICATE neutraliza o registro errado no período original, não é refund na data da correção. Histórico operacional de estados mutáveis/agenda é SOMENTE snapshot corrente K; não se promete time travel de status sem facts específicos. Métricas de conclusão usam timestamps terminais imutáveis e podem filtrar P. Consulta não pode fingir agenda histórica usando status atual.

Moeda BRL; valores monetários em minor units exatas. Não unir moedas se whitelist futura mudar sem contrato. Quantidade sempre item+unit e escala preservada; agregar entre orders só quando dimensão/unidade e significado forem comparáveis, com rótulo explícito. Durações são segundos UTC exatos; apresentação em horas/dias é divisão, sem subtrair horários locais ambíguos. Proporções usam decimal/racional; apresentação percentual HALF_UP em 2 casas, nunca usado como entrada de nova soma. Denominador zero → NULL com label sem base, não 0%/100%.

Authorization: financeiro/comercial/customer analytics amplo apenas O/M; WORKER pode acessar cards operacionais estritamente atribuídos e rotulados como seu escopo, não totais do tenant nem valores financeiros. PUBLIC_CAPABILITY não acessa analytics. SYSTEM não publica métricas sem escopo confiável. Views security_invoker e policies 03; private cache só depois de autorização, chave tenant+role+assignment version+P/T/K/Z. Nenhum cache público/CDN. Nenhuma métrica depende de tabela DEFERRED.

Exclusão/anonimização não apaga identidades históricas de facts necessários; agrupar customer anon pelo ID persistido com label anonimizado. Não fazer join em nomes atuais como chave. Status CANCELLED não apaga dinheiro ocorrido e exige tratamento por contrato. WIP ativo e quantidade histórica têm filtros distintos; toda tela/export preserva o rótulo.

## Grãos de leitura e prevenção de N:N

Finance cria CTE/read model com UMA row por payment balance e UMA por receivable balance. Soma allocations por payment e por receivable em subqueries independentes; soma reversals por payment, restorations por reversal/payment e ajustes por receivable antes do join. Nunca juntar simultaneamente allocations×reversals×adjustments em detalhe. Fluxos usam UNION ALL de facts com sinais/datas, não SUM(payment.gross) numa query de N:N.

Comercial reduz quote rows a uma por series antes de métricas de oportunidade. Field deduplica (visit,membership) para workload. Textile agrega por (order,item,operation,kind) e seleciona última operação aplicável para final output. Recurrence.received_attributed usa canonical payment como fonte e allocations como pesos de distribuição; não é substitute para received global nem medida de cashflow. Toda composição reconcilia aos totais-base ou exibe bucket não atribuído.

## Catálogo de métricas

### MC-001 — FIN.billed

| Aspecto | Contrato |
|---|---|
| Significado | Obrigações operacionais emitidas, líquidas de ajustes comerciais identificados; não receita fiscal |
| Fonte de fatos | receivables + receivable_adjustments (DEBIT,CREDIT,CANCEL,ADJUSTMENT_REVERSAL correspondentes) |
| Fórmula conceitual | ΣP emitido no período + ΣD efetivo no período − ΣC efetivo no período. Exibir componentes principal/debits/credits/cancellations separadamente; WRITE_OFF não reduz billed. |
| Data usada | issued_at para principal; effective_at de cada ajuste/reversão |
| Período ou snapshot | Fluxo no período P, conhecido em K |
| Cohort/denominator | Todas obrigações do tenant em BRL, sem denominador |
| Estados/fatos incluídos | Receivables emitidos e ajustes efetivos |
| Estados/fatos excluídos | Quote/attempt/work não emitido; write-off; fees; payments |
| Tratamento de reversals/corrections | Reversal de ajuste aplica sinal oposto na data do fato. Refund/restoration não altera billed. Correction de duplicata payment não altera billed. |
| Records cancelados | Cancel de receivable entra como CANCEL negativo no período do ajuste; cancelar job/order isolado não remove emissão histórica. |
| Risco de double counting e controle | Agrupar ajustes por receivable/período antes de unir a qualquer allocation ou trabalho. |
| Golden examples | P1 emitido10000; CREDIT2000 no mês → billed8000. WRITE_OFF1000 adicional mantém billed8000. Cancel de obrigação antiga10000 no mês sem emissão → billed−10000. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-002 — FIN.received_gross

| Aspecto | Contrato |
|---|---|
| Significado | Principal bruto de recebimentos econômicos canônicos registrados |
| Fonte de fatos | payments canônicos, financial_corrections VOID_DUPLICATE para excluir registros técnicos inválidos; external_references apenas resolve identidade |
| Fórmula conceitual | ΣG de cada payment canônico com confirmed_at∈P, contado uma única vez. G da row invalidada=0; G do canônico não muda por refund. |
| Data usada | confirmed_at |
| Período ou snapshot | Fluxo P restated com conhecimento K |
| Cohort/denominator | Payments canônicos confirmados em P; sem denominador |
| Estados/fatos incluídos | MANUAL e PSP confirmados, mesmo revertidos depois |
| Estados/fatos excluídos | Attempts, candidatos pendentes, duplicatas invalidadas, settlement/fee como novo recebimento |
| Tratamento de reversals/corrections | Reversal/restoration apresentados em métricas próprias. VOID_DUPLICATE restata período original conforme K; não vira fluxo de cash negativo na data da correção. |
| Records cancelados | Cancel de job/quote/receivable não elimina dinheiro confirmado. |
| Risco de double counting e controle | Selecionar uma row por payment canônico antes de qualquer join. Não somar allocations nem payments após join N:N. |
| Golden examples | Um payment10000 alocado a duas dívidas →10000. Dois payments3000+7000→10000. Duplicata técnica10000 corrigida →10000 no total, não20000. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-003 — FIN.reversals_refunds

| Aspecto | Contrato |
|---|---|
| Significado | Principal efetivamente revertido e suas restaurações, discriminado por tipo |
| Fonte de fatos | payment_reversals + payment_restorations |
| Fórmula conceitual | Exibir Σrefund,Σchargeback,Σother principal reversal; total bruto reversals=Σr no período; restorations=Σs separado; reversals líquidos=Σr−Σs. |
| Data usada | effective_at de cada reversal/restoration |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Fatos efetivos do tenant; sem denominador |
| Estados/fatos incluídos | REFUND,CHARGEBACK,PRINCIPAL_REVERSAL efetivos e restorations válidas |
| Estados/fatos excluídos | Dispute pendente, intenção de refund, correction sem dinheiro, fee |
| Tratamento de reversals/corrections | Restoration tem sinal compensatório na sua própria data e referencia reversal; não exige que reversal esteja em P. |
| Records cancelados | Cancel de dívida/trabalho não gera reversal; exibir somente fatos de dinheiro. |
| Risco de double counting e controle | Agregar reversals/restorations em grãos independentes; não juntar ambos em detalhe N:N. |
| Golden examples | Refund3000 e restoration1000 no mês: reversals brutos3000,restorations1000,líquidos2000. Somente restoration2000 de mês anterior: líquido−2000. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-004 — FIN.received_net_of_reversals

| Aspecto | Contrato |
|---|---|
| Significado | Fluxo de principal recebido menos reversals, somando restaurações |
| Fonte de fatos | payments canônicos + payment_reversals + payment_restorations |
| Fórmula conceitual | FIN.received_gross(P,K) − Σr_effective(P,K) + Σs_effective(P,K) |
| Data usada | confirmed_at do payment; effective_at dos fatos compensatórios |
| Período ou snapshot | Fluxo P, pode ser negativo |
| Cohort/denominator | Todos fatos de principal elegíveis; sem denominador |
| Estados/fatos incluídos | Payments confirmados, reversals/restorations efetivos |
| Estados/fatos excluídos | Attempts, fees, write-offs, correções de alocação como cash |
| Tratamento de reversals/corrections | Corrigir duplicata restata gross; refund/restoration reconhecidos em suas datas, inclusive payment fora do período. |
| Records cancelados | Dinheiro preservado mesmo com negócio cancelado. Ajuste comercial não altera essa métrica. |
| Risco de double counting e controle | UNION ALL de fatos com sinal e agregação; nunca join de detalhes de payments/allocations/reversals. |
| Golden examples | Agosto payment10000; setembro refund3000: setembro gross0,net−3000. Outubro restoration1000: net1000,sem novo payment. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-005 — FIN.received_net_of_known_fees

| Aspecto | Contrato |
|---|---|
| Significado | Recebimentos registrados líquidos de reversals e das taxas conhecidas atribuídas à coorte de confirmação; não saldo bancário |
| Fonte de fatos | FIN.received_net_of_reversals + última observation FEE_KNOWN por payment confirmado em P, conhecida em K |
| Fórmula conceitual | Se todos payments da coorte gross têm fee conhecida: net_reversals(P,K)−Σfee_cumulativa_atual_dessa_coorte; senão NULL para total completo. Retornar known_subtotal e coverage_count/amount como metadados separados. |
| Data usada | P pela confirmação para atribuição de fee; observed_at/created_at≤K para conhecimento; effective_at não muda coorte |
| Período ou snapshot | Fluxo de principal com atribuição restated de fee à coorte P |
| Cohort/denominator | Denominador de cobertura=count canonical payments em P; cobertura por valor=ΣG com fee conhecida/ΣG total |
| Estados/fatos incluídos | FEE_KNOWN inclusive zero explícito; cadeia de supersedes autoritativa |
| Estados/fatos excluídos | Fee ausente, raw provider estimado, custo material, expense |
| Tratamento de reversals/corrections | Observation cumulativa substitui anterior, não soma. Fee corrigida restata coorte original; restauração de principal continua em data própria. Devolução de fee só entra se evidenciada na fee cumulativa; não promete cashflow completo. |
| Records cancelados | Cancelamento não apaga fee conhecida ou principal; refund não implica fee devolvida. |
| Risco de double counting e controle | Uma cabeça de cadeia FEE_KNOWN por payment; não multiplicar por settlement/allocations. |
| Golden examples | Payment10000,fee300 →9700; refund3000 mesmo P→6700. Se fee desconhecida: total NULL. Payment2000 fee0 e10000 fee desconhecida: coverage1/2,amount2000/12000. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-006 — FIN.open_outstanding

| Aspecto | Contrato |
|---|---|
| Significado | Saldo exigível em data de corte |
| Fonte de fatos | receivables emitidos até T; adjustments e allocations/retiradas efetivos até T conhecidos em K |
| Fórmula conceitual | ΣO_r(T,K), O=max(0,P+D−C−W−Ar). Rejeitar/reportar residual negativo como violação; não ocultar corrupção. |
| Data usada | issued_at/effective_at até T |
| Período ou snapshot | Snapshot T com knowledge cutoff K |
| Cohort/denominator | Todas dívidas do tenant emitidas até T; sem denominador |
| Estados/fatos incluídos | Saldos positivos OPEN/PARTIALLY_PAID |
| Estados/fatos excluídos | Dívidas ainda não emitidas; saldos zero; attempts |
| Tratamento de reversals/corrections | Allocation reversal reabre saldo; restoration sem nova allocation não fecha dívida; correction de allocation realoca; reversão de writeoff/credit reabre conforme sinal. |
| Records cancelados | CANCEL reduz obrigação explicitamente; cancel de execução isolado não remove O. |
| Risco de double counting e controle | Cada componente agregado por receivable separadamente antes de juntar. Uma dívida conta uma vez. |
| Golden examples | P10000,Ar7000,W1000 →O2000. Refund3000 retirando3000 de Ar →O5000. Restoration3000 sem realocar mantém O5000. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-007 — FIN.overdue

| Aspecto | Contrato |
|---|---|
| Significado | Parte do saldo exigível vencida antes do dia de referência |
| Fonte de fatos | FIN.open_outstanding por receivable + due_date |
| Fórmula conceitual | ΣO_r(T,K) quando due_date < date(T AT TIME ZONE Z). No próprio due_date ainda não vencido. |
| Data usada | due_date civil e T no timezone Z |
| Período ou snapshot | Snapshot T |
| Cohort/denominator | Receivables O>0 e vencimento anterior ao dia civil |
| Estados/fatos incluídos | OPEN/PARTIALLY_PAID vencidos |
| Estados/fatos excluídos | O=0; vence hoje/futuro; campo manual de overdue |
| Tratamento de reversals/corrections | Mesmos efeitos de open/outstanding; refund pode tornar vencida obrigação antiga. |
| Records cancelados | Cancel comercial líquido remove saldo; cancel job não altera. |
| Risco de double counting e controle | Reusar view de saldo uma linha por receivable; nenhum join de fatos crus. |
| Golden examples | Z=America/Sao_Paulo,T=16/09/2026 02:30Z →dia15/09; due15/09 não overdue. Às03:00Z de16/09 passa overdue se O>0. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-008 — FIN.write_off

| Aspecto | Contrato |
|---|---|
| Significado | Baixa de obrigação sem recebimento |
| Fonte de fatos | receivable_adjustments WRITE_OFF e ADJUSTMENT_REVERSAL ligado a WRITE_OFF |
| Fórmula conceitual | Σwrite_off_effective(P,K)−Σreversões_de_write_off_effective(P,K); exibir bruto e reversões |
| Data usada | effective_at do fato |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Baixas efetivas do tenant; sem denominador |
| Estados/fatos incluídos | WRITE_OFF e reversão referenciada |
| Estados/fatos excluídos | CREDIT,CANCEL,payment,refund |
| Tratamento de reversals/corrections | Reverter baixa é sinal negativo, não payment; refund não gera baixa automática. |
| Records cancelados | Cancel é crédito comercial separado e não write-off. |
| Risco de double counting e controle | Agrupar fatos de ajuste por original e período; não multiplicar pela dívida/allocations. |
| Golden examples | Baixa2500 e reversão500→writeoff líquido2000; received permanece0. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-009 — COMM.quote_opportunities

| Aspecto | Contrato |
|---|---|
| Significado | Oportunidades comerciais identificadas pela série |
| Fonte de fatos | quote_series |
| Fórmula conceitual | COUNT DISTINCT series.id criadas em P |
| Data usada | quote_series.created_at |
| Período ou snapshot | Coorte de criação P, estado observado em K |
| Cohort/denominator | Todas séries criadas em P, inclusive draft |
| Estados/fatos incluídos | Série única com≥1 revisão |
| Estados/fatos excluídos | Revisões contadas isoladamente; request sem série |
| Tratamento de reversals/corrections | Criar nova revisão não cria oportunidade; registros históricos não são deletados. |
| Records cancelados | Série cancelada permanece oportunidade criada; resultado cancelado separado. |
| Risco de double counting e controle | Grão series_id antes de joins com quotes/items. |
| Golden examples | Uma série com revisões1,2,3 e outra com1→2 oportunidades, não4. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-010 — COMM.quotes_sent

| Aspecto | Contrato |
|---|---|
| Significado | Oportunidades que tiveram seu primeiro envio no período |
| Fonte de fatos | quote_series + quotes.sent_at imutável |
| Fórmula conceitual | COUNT(series) cujo MIN(sent_at)∈P |
| Data usada | Primeiro sent_at da série |
| Período ou snapshot | Coorte de primeiro envio P |
| Cohort/denominator | Séries com≥1 revisão enviada; sem denominador |
| Estados/fatos incluídos | SENT,ACCEPTED,REJECTED,SUPERSEDED,CANCELLED que tenham sent_at |
| Estados/fatos excluídos | DRAFT nunca enviado |
| Tratamento de reversals/corrections | Reenvio/revisão adicional não incrementa; sent permanece histórico. |
| Records cancelados | Cancelar após envio não remove envio histórico. |
| Risco de double counting e controle | MIN(sent_at) GROUP BY series_id antes de contar. |
| Golden examples | Série enviada em agosto e revisada em setembro→0 novas sent setembro; primeira enviada em setembro→1. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-011 — COMM.accepted

| Aspecto | Contrato |
|---|---|
| Significado | Oportunidades aceitas no período |
| Fonte de fatos | quote_acceptances |
| Fórmula conceitual | COUNT acceptance.id com accepted_at∈P; unique series evita repetição |
| Data usada | accepted_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Aceites válidos do tenant |
| Estados/fatos incluídos | Aceite MANUAL/PUBLIC_LINK com snapshot |
| Estados/fatos excluídos | Cliques de link; attempts; conversão sem aceite |
| Tratamento de reversals/corrections | Aceite não é apagado por revisão/cancel posterior; complemento é série nova. |
| Records cancelados | Cancel job/receivable posterior não desfaz aceite; interpretar como resultado comercial histórico. |
| Risco de double counting e controle | Uma acceptance por série; não juntar itens/execução em grão detalhado. |
| Golden examples | Série3 revisões aceita revisão3→1 accepted. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-012 — COMM.rejected

| Aspecto | Contrato |
|---|---|
| Significado | Oportunidades cujo resultado comercial atual é rejeitado |
| Fonte de fatos | quotes por série, quote_acceptances para excluir série aceita |
| Fórmula conceitual | Uma série conta se sua última revisão enviada em K está REJECTED e rejected_at∈P, sem aceite da série. Revisão posterior supersede rejeição anterior como resultado atual. |
| Data usada | rejected_at da última revisão enviada em K |
| Período ou snapshot | Resultado corrente K filtrado por data P; não contagem de eventos de rejeição |
| Cohort/denominator | Séries rejeitadas no estado corrente |
| Estados/fatos incluídos | Última revisão REJECTED |
| Estados/fatos excluídos | Rejeições de versões antigas; série aceita; expired/cancelled |
| Tratamento de reversals/corrections | Nova revisão enviada retira série do resultado rejeitado atual; não apaga rejected_at histórico. Rótulo current outcome é obrigatório. |
| Records cancelados | Última revisão CANCELLED não é REJECTED. |
| Risco de double counting e controle | Selecionar revisão de maior revision_no com sent_at não null por série. |
| Golden examples | Revisão1 rejeitada; revisão2 enviada→rejected atual0. Revisão2 rejeitada→1. Aceite posterior de revisão3→0. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-013 — COMM.conversion

| Aspecto | Contrato |
|---|---|
| Significado | Fração das oportunidades enviadas na coorte que foram aceitas até o cutoff |
| Fonte de fatos | quote_series, quotes, quote_acceptances |
| Fórmula conceitual | COUNT séries da coorte com acceptance.accepted_at≤K / COUNT séries cujo primeiro sent_at∈P |
| Data usada | Coorte primeiro sent_at; resultado até K |
| Período ou snapshot | Coorte P, maturação até K explícita |
| Cohort/denominator | Denominador inclui todas séries enviadas em P; zero denom→NULL |
| Estados/fatos incluídos | Accepted, rejected, expired, superseded e cancelled no denominador |
| Estados/fatos excluídos | Draft; séries cujo primeiro envio foi fora P |
| Tratamento de reversals/corrections | Revisões não mudam denom. Aceite tardio melhora coorte original; não reclassifica primeiro envio. |
| Records cancelados | Canceladas depois do envio continuam denominador. |
| Risco de double counting e controle | Grão série único; aceite unique; contar oportunidades, não revisions. |
| Golden examples | 10 séries first-sent setembro;4 aceitas,2 rejeitadas,4 pendentes→40%. Dois aceites em outubro elevam coorte setembro a60% em K outubro. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-014 — COMM.average_quote

| Aspecto | Contrato |
|---|---|
| Significado | Ticket médio do primeiro orçamento enviado por oportunidade da coorte |
| Fonte de fatos | quotes.total_minor da revisão de menor sent_at/revision_no por série |
| Fórmula conceitual | Σtotal_minor do primeiro enviado / COUNT séries first-sent∈P; divisão racional exata, apresentação HALF_UP |
| Data usada | Primeiro sent_at |
| Período ou snapshot | Coorte P |
| Cohort/denominator | Séries first-sent em P; zero denom→NULL |
| Estados/fatos incluídos | Revisão enviada que iniciou oportunidade |
| Estados/fatos excluídos | Drafts; total de todas revisões |
| Tratamento de reversals/corrections | Revisar total posteriormente não altera ticket do primeiro envio. Ticket aceito seria outro contrato e não é introduzido implicitamente. |
| Records cancelados | Envio cancelado depois permanece amostra histórica. |
| Risco de double counting e controle | Uma row por série, total já agrega itens; sem join de quote_items no SUM. |
| Golden examples | Primeiros totais10000 e20000→média15000; revisão do primeiro para15000 não torna média17500. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-015 — COMM.response_time

| Aspecto | Contrato |
|---|---|
| Significado | Tempo até primeira resposta comercial observável do cliente após primeiro envio |
| Fonte de fatos | quotes.sent_at/rejected_at e quote_acceptances.accepted_at |
| Fórmula conceitual | Média e mediana de (min(accepted_at,rejected_at válido)−first_sent_at) em segundos por série da coorte; mostrar n respondidas/total enviadas |
| Data usada | Primeiro envio e primeira resposta; duração UTC |
| Período ou snapshot | Coorte first-sent P observada até K |
| Cohort/denominator | Denominador da duração=séries com resposta; pendentes reportadas como censuradas |
| Estados/fatos incluídos | Aceite ou rejeição explícitos |
| Estados/fatos excluídos | Expiry/cancel interno como resposta; draft; tempo negativo |
| Tratamento de reversals/corrections | Revisões posteriores não apagam primeira resposta; usa todos rejected_at históricos preservados, não somente status atual. |
| Records cancelados | Cancel interno sem resposta mantém censura; resposta histórica anterior permanece. |
| Risco de double counting e controle | Min resposta por série antes de joins; zero respostas→NULL. |
| Golden examples | Séries respondidas após2h e6h,uma pendente→média4h,mediana4h,cobertura2/3; não dividir8h por3. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-016 — FIELD.jobs_open

| Aspecto | Contrato |
|---|---|
| Significado | Compromissos de campo ainda não encerrados |
| Fonte de fatos | jobs |
| Fórmula conceitual | COUNT jobs com status IN DRAFT,READY,IN_PROGRESS,ON_HOLD em K |
| Data usada | Snapshot consultado K |
| Período ou snapshot | Snapshot atual K (sem time travel de estados) |
| Cohort/denominator | Jobs do tenant; W somente próprio escopo |
| Estados/fatos incluídos | Estados abertos inclusive preparação |
| Estados/fatos excluídos | COMPLETED,CANCELLED |
| Tratamento de reversals/corrections | Novo job de retorno conta separado, não reabre concluído. Finance não muda status operacional. |
| Records cancelados | Cancelados não são abertos. |
| Risco de double counting e controle | Grão job; não multiplicar por visitas/assignments. |
| Golden examples | 1 job com3 visitas abertas→1 job open; mais1 draft sem visits→2. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-017 — FIELD.jobs_completed

| Aspecto | Contrato |
|---|---|
| Significado | Serviços com conclusão operacional explícita no período |
| Fonte de fatos | jobs.completed_at e status terminal |
| Fórmula conceitual | COUNT jobs completed_at∈P e status=COMPLETED |
| Data usada | completed_at |
| Período ou snapshot | Fluxo P conhecido em K |
| Cohort/denominator | Jobs completados; sem denom |
| Estados/fatos incluídos | COMPLETED com guard de entrega satisfeito |
| Estados/fatos excluídos | NO_SHOW isolado; visitas completadas sem concluir job; CANCELLED |
| Tratamento de reversals/corrections | Sem reopen V1; retorno vira job novo. Correções textuais não mudam timestamp de entrega. |
| Records cancelados | Concluído não é convertido em cancelado via PATCH; histórico permanece. |
| Risco de double counting e controle | COUNT job único, independente do nº de visitas. |
| Golden examples | Job com3 visits completed mas sem CompleteJob→0; depois command→1. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-018 — FIELD.visits_scheduled

| Aspecto | Contrato |
|---|---|
| Significado | Visitas previstas na agenda corrente para o período |
| Fonte de fatos | visits.scheduled_start/status |
| Fórmula conceitual | COUNT visits cuja scheduled_start∈P e status IN SCHEDULED,IN_PROGRESS |
| Data usada | scheduled_start corrente |
| Período ou snapshot | Agenda corrente K para janela P |
| Cohort/denominator | Visitas agendadas não encerradas; W assigned scope |
| Estados/fatos incluídos | SCHEDULED,IN_PROGRESS |
| Estados/fatos excluídos | CANCELLED,NO_SHOW,COMPLETED; janelas antigas de reagendamento |
| Tratamento de reversals/corrections | Reagendamento move visita para nova janela; não promete snapshot histórico da agenda. Audit preserva janelas antigas para revisão, não entra na contagem corrente. |
| Records cancelados | Cancelada sai da agenda corrente e continua no histórico. |
| Risco de double counting e controle | Não contar por técnico; usar visit ID distinto. |
| Golden examples | Visit 15/09 movida para16/09→0 na agenda15 e1 na16; dois técnicos não tornam2 visitas. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-019 — FIELD.visits_completed

| Aspecto | Contrato |
|---|---|
| Significado | Idas com serviço operacional concluído |
| Fonte de fatos | visits.completed_at/status |
| Fórmula conceitual | COUNT visits COMPLETED com completed_at∈P |
| Data usada | completed_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Visitas concluídas no tenant |
| Estados/fatos incluídos | COMPLETED |
| Estados/fatos excluídos | NO_SHOW,CANCELLED,SCHEDULED,IN_PROGRESS |
| Tratamento de reversals/corrections | Não depende do estado financeiro/job completed; no-show nunca serviço. |
| Records cancelados | Visit concluída não se apaga ao cancelar job não concluído; preservar prestação realizada. |
| Risco de double counting e controle | COUNT visit antes de assignments/checklist. |
| Golden examples | 2 visits completed e1 no-show→2 realizadas. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-020 — FIELD.visits_no_show

| Aspecto | Contrato |
|---|---|
| Significado | Agendamentos encerrados sem comparecimento/serviço |
| Fonte de fatos | visits.status,closed_at |
| Fórmula conceitual | COUNT NO_SHOW com closed_at∈P |
| Data usada | closed_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Visitas NO_SHOW |
| Estados/fatos incluídos | NO_SHOW |
| Estados/fatos excluídos | Cancelamento antecipado; COMPLETED |
| Tratamento de reversals/corrections | Nova visita posterior é outra row; no-show histórico permanece. |
| Records cancelados | Cancel não é no-show; não converter retroativamente sem correção de dado autorizada fora PATCH. |
| Risco de double counting e controle | Visit único, não assignment. |
| Golden examples | 1 no-show e1 visita posterior completed→no-show1,completed1; primeiro não é serviço. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-021 — FIELD.first_visits

| Aspecto | Contrato |
|---|---|
| Significado | Visitas de primeiro atendimento efetivamente realizadas |
| Fonte de fatos | visits.kind/completed_at; jobs.previous_job_id para retorno de garantia |
| Fórmula conceitual | COUNT COMPLETED com kind=FIRST e completed_at∈P; apresentar warranty_job flag separada se previous_job_id não null |
| Data usada | completed_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Visitas efetivamente concluídas |
| Estados/fatos incluídos | kind FIRST |
| Estados/fatos excluídos | FIRST cancelada/no-show; kind RETURN |
| Tratamento de reversals/corrections | Kind selado no início; primeira substituta após no-show pode continuar FIRST. Retorno pós-job concluído é primeiro atendimento do NOVO job com lineage de garantia. |
| Records cancelados | Sem serviço cancelado/noshow não conta. |
| Risco de double counting e controle | Grão visit; não inferir FIRST pela menor data atual após reagendamento. |
| Golden examples | Primeira no-show,substituta FIRST completed→first completed1. Novo job de garantia FIRST completed→first desse job1,flag warranty=true. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-022 — FIELD.return_visits

| Aspecto | Contrato |
|---|---|
| Significado | Idas adicionais dentro do mesmo compromisso de campo |
| Fonte de fatos | visits.kind/completed_at |
| Fórmula conceitual | COUNT COMPLETED kind=RETURN com completed_at∈P |
| Data usada | completed_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Visitas RETURN realizadas |
| Estados/fatos incluídos | RETURN |
| Estados/fatos excluídos | FIRST; retorno apenas planejado |
| Tratamento de reversals/corrections | Não confundir RETURN dentro de job com novo job de garantia; latter separado por previous_job_id. |
| Records cancelados | Cancelled/no-show excluídos de retorno realizado. |
| Risco de double counting e controle | Um visit ID, mesmo com vários técnicos. |
| Golden examples | Job FIRST completed +2 RETURN completed→return2; garantia em novo job não infla este contador. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-023 — FIELD.cycle_time

| Aspecto | Contrato |
|---|---|
| Significado | Tempo de calendário entre liberação do compromisso e conclusão |
| Fonte de fatos | jobs.ready_at,completed_at |
| Fórmula conceitual | Média/mediana de completed_at−ready_at em segundos; ON_HOLD incluído; zero denom→NULL |
| Data usada | ready_at → completed_at UTC |
| Período ou snapshot | Coorte completados em P |
| Cohort/denominator | Denom=jobs COMPLETED em P com ready_at obrigatório válido |
| Estados/fatos incluídos | Concluídos com entrega reconhecida inclusive exceção sem visita |
| Estados/fatos excluídos | Draft aberto/cancelled; valores negativos |
| Tratamento de reversals/corrections | Retorno novo tem seu próprio ciclo; não prolonga job antigo. |
| Records cancelados | Cancelados não completam e não entram no denominador. |
| Risco de double counting e controle | Grão job, não tempo somado de visitas. |
| Golden examples | READY segunda10h,COMPLETED quarta10h→48h,mesmo com pausa de24h; não é horas trabalhadas. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-024 — FIELD.workload

| Aspecto | Contrato |
|---|---|
| Significado | Carga agendada de equipe em pessoa-hora; não timesheet/capacidade finita |
| Fonte de fatos | visits SCHEDULED/IN_PROGRESS e união deduplicada de visit_assignments+job_assignments ativos/memberships ativas |
| Fórmula conceitual | Por membership, Σ segundos de interseção [scheduled_start,scheduled_end) com P /3600. Tenant total=sum pessoa-hora; exibir também nº visitas distintas e não atribuídas como metadados. |
| Data usada | Intervalo agendado recortado a P |
| Período ou snapshot | Agenda corrente K para P |
| Cohort/denominator | Membros atribuídos ativos; sem denom |
| Estados/fatos incluídos | SCHEDULED,IN_PROGRESS e vínculos ativos |
| Estados/fatos excluídos | Assignments revogados; membros suspensos; completed/cancel/no-show |
| Tratamento de reversals/corrections | Reagendar/revogar muda carga atual; sobreposição conta carga duplicada e é sinal de agenda, não disponibilidade. |
| Records cancelados | Visit cancelada excluída; job cancelado deve ter visits encerradas. |
| Risco de double counting e controle | UNION DISTINCT (visit_id,membership_id) antes de somar; job+visit assignment da mesma pessoa não duplica. |
| Golden examples | Visita2h com técnicosA/B→A2h,B2h,total4 pessoa-hora; A em job+visit assignment continua2h. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-025 — CUST.new

| Aspecto | Contrato |
|---|---|
| Significado | Novos cadastros de clientes no período |
| Fonte de fatos | customers.created_at |
| Fórmula conceitual | COUNT customers criados em P |
| Data usada | created_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Cadastros criados; sem denom |
| Estados/fatos incluídos | Todos cadastros preservados, inclusive arquivados/anonimizados |
| Estados/fatos excluídos | Contatos; duplicação de rows por serviços |
| Tratamento de reversals/corrections | Não significa primeira compra; métricas de serviço usam facts de execução. Não há merge silencioso de customer. |
| Records cancelados | Cliente arquivado após criar permanece no histórico de aquisição cadastral. |
| Risco de double counting e controle | Uma row por customer, sem joins de orders. |
| Golden examples | 3 cadastros,um sem serviço→new3; não exigir pagamento. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-026 — CUST.returning

| Aspecto | Contrato |
|---|---|
| Significado | Clientes atendidos no período que já tinham serviço concluído antes do período |
| Fonte de fatos | UNION de jobs COMPLETED e production_orders DELIVERED por customer |
| Fórmula conceitual | COUNT DISTINCT customer com serviço em P e ao menos uma conclusão anterior ao início P |
| Data usada | job.completed_at ou order.delivered_at |
| Período ou snapshot | Coorte de clientes servidos em P |
| Cohort/denominator | Clientes com histórico anterior P |
| Estados/fatos incluídos | Concluídos/entregues legítimos inclusive trabalho sem visita reconhecido |
| Estados/fatos excluídos | No-show,ordem parcial ainda não entregue,catálogo/payment isolado |
| Tratamento de reversals/corrections | Novo retorno cria novo trabalho e pode qualificar cliente; refund não apaga serviço realizado. |
| Records cancelados | Trabalhos cancelados sem conclusão não contam; histórico concluído preservado. |
| Risco de double counting e controle | UNION ALL fatos de serviço com chave (tipo,id); DISTINCT customer no fim. |
| Golden examples | C1 servido agosto+setembro; C2 duas vezes só setembro→returning1 (C1). C2 pode contar em repeat rate. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-027 — CUST.billed_by_customer

| Aspecto | Contrato |
|---|---|
| Significado | Obrigações emitidas atribuídas ao cliente devedor |
| Fonte de fatos | FIN.billed facts ligados a receivables.customer_id |
| Fórmula conceitual | Mesma fórmula FIN.billed, GROUP BY debtor customer_id |
| Data usada | issued_at/effective_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Clientes devedores das obrigações |
| Estados/fatos incluídos | Fatos de billed |
| Estados/fatos excluídos | Payments por pagador como receita do devedor; writeoff |
| Tratamento de reversals/corrections | Ajustes seguem customer do receivable imutável; refund não altera billed. |
| Records cancelados | Cancel entra negativo no devedor original; anonimização mantém ID. |
| Risco de double counting e controle | Pré-agregar fatos financeiros por receivable; não unir contacts/visits em detalhe. |
| Golden examples | Dívida10000 de C2 paga por C1→billed C2=10000, C1=0. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-028 — CUST.received_by_customer

| Aspecto | Contrato |
|---|---|
| Significado | Recebimentos líquidos registrados por cliente pagador, explicitamente rotulados |
| Fonte de fatos | Canonical payments.customer_id e seus reversals/restorations |
| Fórmula conceitual | FIN.received_net_of_reversals GROUP BY payer customer_id do payment |
| Data usada | confirmed_at/effective_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Clientes pagadores; totais reconciliam com FIN net |
| Estados/fatos incluídos | Dinheiro canônico e compensações reais |
| Estados/fatos excluídos | Allocation como novo received; dívida de terceiro como identidade de pagador |
| Tratamento de reversals/corrections | Refund/restoration segue pagador original; correction duplicata restata bruto; reallocation não muda pagador. |
| Records cancelados | Cancel dívida/serviço não remove recebimento do pagador. |
| Risco de double counting e controle | Uma linha por fato econômico com payer; não expandir por destinations N:N. |
| Golden examples | C1 paga10000 por dívida C2→received por pagador C1=10000; C2=0. Refund3000 posterior→C1−3000 no período. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-029 — CUST.last_service

| Aspecto | Contrato |
|---|---|
| Significado | Última conclusão operacional de cada cliente |
| Fonte de fatos | jobs COMPLETED e production_orders DELIVERED |
| Fórmula conceitual | MAX(completed_at/delivered_at) por customer, conhecido até K |
| Data usada | Timestamp de conclusão/entrega |
| Período ou snapshot | Snapshot atual K |
| Cohort/denominator | Todos customers; sem serviço→NULL |
| Estados/fatos incluídos | Serviços concluídos/ordens integralmente entregues |
| Estados/fatos excluídos | Visit no-show; payment; partial delivery sem fechar order |
| Tratamento de reversals/corrections | Refund/baixa não apaga last service; retorno concluído atualiza. |
| Records cancelados | Trabalho cancelado não substitui último serviço válido. |
| Risco de double counting e controle | UNION de fatos e MAX por customer, não MAX de visits sem conclusão do compromisso. |
| Golden examples | Job completo10/09;visita no-show12/09→last service10/09. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-030 — CUST.repeat_rate

| Aspecto | Contrato |
|---|---|
| Significado | Parcela dos clientes servidos no período que acumularam pelo menos dois serviços concluídos até seu fim |
| Fonte de fatos | Fatos de serviço jobs/production_orders |
| Fórmula conceitual | COUNT served_in_P com lifetime_count_until_end_P≥2 / COUNT served_in_P; zero denom→NULL |
| Data usada | Conclusão/entrega até fim P, conhecido em K |
| Período ou snapshot | Coorte served_in_P |
| Cohort/denominator | Denom clientes distintos com≥1 serviço em P |
| Estados/fatos incluídos | Serviços completos; segundo no mesmo período pode qualificar |
| Estados/fatos excluídos | No-show/cancel; múltiplas visits do mesmo job como serviços independentes |
| Tratamento de reversals/corrections | Counts corrigidos só por facts legítimos; refunds não removem execução. |
| Records cancelados | Cancelados sem conclusão excluídos; repeat não é retenção contratual nem assinatura. |
| Risco de double counting e controle | Primeiro contar compromissos distintos por customer, depois dividir clientes. |
| Golden examples | 10 clientes servidos setembro;3 já tinham anterior e2 fizeram segundo em setembro→repeat50%; returning30%. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-031 — REC.due

| Aspecto | Contrato |
|---|---|
| Significado | Ocorrências que exigem ação até o dia de corte, considerando snooze |
| Fonte de fatos | recurrence_occurrences |
| Fórmula conceitual | COUNT status DUE/SNOOZED com effective_due=COALESCE(snoozed_until,nominal_due_date)≤dia(K em timezone da occurrence) |
| Data usada | nominal_due_date/snoozed_until no timezone snapshot da occurrence |
| Período ou snapshot | Snapshot atual K |
| Cohort/denominator | Ocorrências persistidas pendentes |
| Estados/fatos incluídos | DUE; SNOOZED cujo snooze venceu mesmo sem materializar DUE |
| Estados/fatos excluídos | CONVERTED,DISMISSED; nominal futura |
| Tratamento de reversals/corrections | Snooze só altera effective_due; geração não duplica identidade nominal; editar rule não muda pendentes. |
| Records cancelados | Desativar rule não remove ocorrência pendente. |
| Risco de double counting e controle | Grão occurrence ID; unique nominal por rule. Não somar por destinos. |
| Golden examples | Nominal15/09 snoozed20/09: due0 em16/09,1 em20/09; cron não cria segunda ocorrência15/09. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-032 — REC.converted

| Aspecto | Contrato |
|---|---|
| Significado | Oportunidades recorrentes convertidas em destino operacional/comercial |
| Fonte de fatos | recurrence_occurrences.converted_at |
| Fórmula conceitual | COUNT status CONVERTED com converted_at∈P |
| Data usada | converted_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Ocorrências convertidas; sem denom |
| Estados/fatos incluídos | CONVERTED com um destino |
| Estados/fatos excluídos | Conversões intermediárias request→quote→job como novas occurrences |
| Tratamento de reversals/corrections | Retries/cadeia subsequente não adicionam conversão da occurrence. |
| Records cancelados | Cancel de destino posterior não apaga conversão histórica. |
| Risco de double counting e controle | Uma occurrence; não contar request+quote+job como3. |
| Golden examples | Occurrence vira request,quote,job→converted1. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-033 — REC.dismissed

| Aspecto | Contrato |
|---|---|
| Significado | Oportunidades recorrentes dispensadas explicitamente |
| Fonte de fatos | recurrence_occurrences.dismissed_at |
| Fórmula conceitual | COUNT status DISMISSED com dismissed_at∈P |
| Data usada | dismissed_at |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Ocorrências dispensadas |
| Estados/fatos incluídos | DISMISSED com motivo |
| Estados/fatos excluídos | Rule disabled; snoozed; converted |
| Tratamento de reversals/corrections | Dispensa terminal preservada; não editar nominal para regenerar. |
| Records cancelados | Cancel destino não equivale a dismiss occurrence já convertida. |
| Risco de double counting e controle | Uma occurrence por identity. |
| Golden examples | Disable rule com3 pendentes→dismissed0; dispensar2 individualmente→2. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-034 — REC.billed_attributed

| Aspecto | Contrato |
|---|---|
| Significado | Obrigações emitidas com lineage comprovada de recorrência |
| Fonte de fatos | FIN.billed facts em receivables.recurrence_occurrence_id validado |
| Fórmula conceitual | Mesma fórmula billed agrupada por occurrence/rule; null lineage fica UNATTRIBUTED separado |
| Data usada | issued_at/effective_at dos fatos |
| Período ou snapshot | Fluxo P |
| Cohort/denominator | Receivables com lineage única; sem denom |
| Estados/fatos incluídos | Quote/job/order derivados da occurrence com snapshot validado |
| Estados/fatos excluídos | Associação heurística por cliente/data; future recurrence sem trabalho |
| Tratamento de reversals/corrections | Crédito/cancel/debit seguem lineage da obrigação; refund não é billed. |
| Records cancelados | Cancel entra negativo e mantém origem histórica. |
| Risco de double counting e controle | Receivable tem no máximo um occurrence_id; não juntar rule→vários requests→payments diretamente. |
| Golden examples | Uma occurrence gera job com2 parcelas6000/4000 emitidas P→billed atribuído10000, não20000 por visits. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-035 — REC.received_attributed

| Aspecto | Contrato |
|---|---|
| Significado | Principal líquido confirmado atualmente aplicado a obrigações de recorrência; snapshot de atribuição, não fluxo de caixa do período |
| Fonte de fatos | payments canônicos como fonte monetária; balances G/R; allocations líquidas apenas para pesos de atribuição e receivables.recurrence_occurrence_id |
| Fórmula conceitual | Por payment p: Np=Gp−Rp; Bpo=Σallocations líquidas destinadas à occurrence o; wpo=Bpo/Np quando Np>0,senão0. Valor atribuído=ΣNp×wpo. Parte nonrecurrence e U ficam buckets separados, somando exatamente Np. Calcular razão como racional exata, produto sem rounding intermediário. |
| Data usada | Snapshot T para dinheiro/aplicações; confirmed_at só se filtro opcional de coorte de pagamentos estiver explícito |
| Período ou snapshot | Snapshot T,K; default todos pagamentos até T |
| Cohort/denominator | Payments canônicos até T; pesos não são novos recebimentos |
| Estados/fatos incluídos | Principal líquido e aplicações atuais com lineage comprovada |
| Estados/fatos excluídos | Attempts,pendências,writeoff,fees; parcela não alocada como receita de recurrence |
| Tratamento de reversals/corrections | Reversal retira principal/aplicação; restoration sem nova allocation vai ao bucket U; correction pode reatribuir. Não representa refunds do período — usar FIN fluxos para isso. |
| Records cancelados | Cancel de obrigação só muda atribuição se houver desallocation/correction; nenhum sum por status de trabalho. |
| Risco de double counting e controle | Agregar B por (payment_id,occurrence_id) antes de unir a UMA row de payment balance. Allocations fornecem pesos, nunca source de received global. Pesos somam≤1 e remainder explícito impede duplicação. |
| Golden examples | P G12000,R0; aloca6000 à ocorrênciaA,4000 aB,U2000→A6000,B4000,U2000,total12000. Refund3000 retira1000 deB e2000 deU→N9000,A6000,B3000,U0. Restoration3000 sem realocar→N12000,A6000,B3000,U3000. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-036 — TXT.wip

| Aspecto | Contrato |
|---|---|
| Significado | Quantidade ainda não resolvida na operação atualmente ativa por item/unidade, com número de ordens em execução |
| Fonte de fatos | production_orders/operations/items + production_quantity_events efetivos |
| Fórmula conceitual | Por operação IN_PROGRESS: WIP_unclassified=I−g−l−p; WIP_total=I−g−l (inclui p). Mostrar p separado sem somá-lo de novo. orders_wip=COUNT DISTINCT order status IN_PROGRESS/ON_HOLD. |
| Data usada | Snapshot atual K; occurred_at para saldo de facts conhecidos |
| Período ou snapshot | Snapshot |
| Cohort/denominator | Grão item+unit+op; count orders separado, sem denominator |
| Estados/fatos incluídos | Ordens IN_PROGRESS/ON_HOLD e operação corrente |
| Estados/fatos excluídos | DELIVERED,CANCELLED; good de etapas passadas como WIP atual; produtos heterogêneos somados |
| Tratamento de reversals/corrections | Compensação muda bucket original com guards downstream; skip não gera output. |
| Records cancelados | Cancelada sai da fila ativa mas histórico de quantidades preservado. |
| Risco de double counting e controle | Uma operação ativa por ordem linear; não somar I de várias etapas para mesmo item. |
| Golden examples | I100,g60,l5,p10→unclassified25,WIPtotal35,pendente rework10 incluído nos35; não45. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-037 — TXT.planned

| Aspecto | Contrato |
|---|---|
| Significado | Quantidade acordada de entrega por item/unidade, com plano original preservado |
| Fonte de fatos | production_items.planned_quantity + SCOPE_REDUCTION líquidos |
| Fórmula conceitual | planned_original; agreed=planned_original−Σscope_reduction líquida; exibir ambos |
| Data usada | Snapshot K e eventos scope effective occurred_at |
| Período ou snapshot | Snapshot por ordem/item |
| Cohort/denominator | Itens de orders não canceladas no painel ativo; histórico com filtro explícito |
| Estados/fatos incluídos | DRAFT/READY/IN_PROGRESS/ON_HOLD/READY_FOR_DELIVERY/DELIVERED conforme filtro |
| Estados/fatos excluídos | Somar UN com M/KG; canceladas no painel ativo |
| Tratamento de reversals/corrections | Scope reduction compensada restaura agreed até original, sujeita a entrega/guard; planned original não editado após READY. |
| Records cancelados | Cancelar não zera plano histórico; apenas exclui painel ativo. |
| Risco de double counting e controle | Agrupar evento por item, nunca multiplicar planned pelo nº de operações. |
| Golden examples | Planned100,redução10→original100,acordado90; duas etapas continuam plano100/90, não200/180. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-038 — TXT.good

| Aspecto | Contrato |
|---|---|
| Significado | Saída boa da operação e quantidade final boa da última etapa aplicável, com rótulos distintos |
| Fonte de fatos | GOOD,REWORK_RESOLVE e COMPENSATION válidos por item/op; FINAL_LOSS na última etapa |
| Fórmula conceitual | g_op=GOOD+REWORK_RESOLVE líquidos. good_final= g_last−FINAL_LOSS líquido. Nunca SUM(g_op de etapas distintas) como produção final. |
| Data usada | occurred_at e snapshot K |
| Período ou snapshot | Snapshot por item/op; final por item |
| Cohort/denominator | Itens/unidades homogêneos; última operação aplicável não SKIPPED |
| Estados/fatos incluídos | Good válido; resolve de rework como saída sem GOOD duplicado |
| Estados/fatos excluídos | REWORK_PASS; etapas intermediárias como unidades finais adicionais |
| Tratamento de reversals/corrections | Compensação subtrai de original; perda final reduz good_final; entregue continua parte do good_final histórico. |
| Records cancelados | Cancelado mantém produção histórica, excluído do painel ativo; não apagar events. |
| Risco de double counting e controle | Selecionar última operação não pulada uma vez por order; g por item+op preagregado. |
| Golden examples | Corte good100,Costura good95,loss5→good final95, não195. Rework resolve10 já incluído em95 não acrescenta novamente. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-039 — TXT.loss

| Aspecto | Contrato |
|---|---|
| Significado | Unidades perdidas durante etapas e perdas finais, discriminadas |
| Fonte de fatos | LOSS e FINAL_LOSS líquidos de COMPENSATION |
| Fórmula conceitual | Por item: loss_processing=ΣLOSS de operações; loss_final=ΣFINAL_LOSS; loss_total=soma de ambos, com breakdown etapa. Conservação sequencial impede mesma peça perdida duas vezes. |
| Data usada | occurred_at |
| Período ou snapshot | Fluxo P com compensações na data do fato; também saldo acumulado quando explicitamente snapshot |
| Cohort/denominator | Item+unit; sem denominador automático de yield |
| Estados/fatos incluídos | LOSS/FINAL_LOSS efetivos |
| Estados/fatos excluídos | Scope reduction como perda; rework passage |
| Tratamento de reversals/corrections | Compensação gera delta negativo na data da correção para fluxo; snapshot restated usa líquido até cutoff. Não misturar variantes. |
| Records cancelados | Perda realizada permanece no histórico mesmo se order cancelada; filtro ativo deve ser rotulado. |
| Risco de double counting e controle | Não somar loss TOTAL repetido em join com good de outra etapa. |
| Golden examples | Corte perde5 de100,Costura entra95 perde3→loss8,good final92. Redução escopo8 não acrescenta mais8 de loss. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-040 — TXT.rework

| Aspecto | Contrato |
|---|---|
| Significado | Retrabalho pendente em unidades separado do esforço de passagens |
| Fonte de fatos | REWORK_OPEN,REWORK_RESOLVE,REWORK_PASS e compensações |
| Fórmula conceitual | pending=OPEN−RESOLVE líquidos em snapshot; passes=ΣPASS líquido no período; não somar pending+passes como peças produzidas |
| Data usada | Snapshot K para pending; occurred_at∈P para passes |
| Período ou snapshot | Duas componentes explicitamente rotuladas snapshot e fluxo |
| Cohort/denominator | Item+unit+op; sem denominator |
| Estados/fatos incluídos | Eventos de retrabalho válidos |
| Estados/fatos excluídos | GOOD duplicado após resolve; pass como nova peça |
| Tratamento de reversals/corrections | Compensação limitada à origem; resolve≤pending; reprocessar peça aumenta passes e não planned/final por si só. |
| Records cancelados | Cancelado excluído de fila pendente ativa; esforço histórico preservado. |
| Risco de double counting e controle | Grãos separados pending por op e passes por evento; não multiplicar por assignments. |
| Golden examples | OPEN10,PASS20,RESOLVE6→pending4,passes20,good vindo de resolve6; não produção26. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-041 — TXT.ready

| Aspecto | Contrato |
|---|---|
| Significado | Quantidade final boa disponível para entregar agora |
| Fonte de fatos | Última operação aplicável; GOOD/RESOLVE−FINAL_LOSS−DELIVERY e compensações |
| Fórmula conceitual | ready=good_final−delivered≥0 por item; se nenhuma operação realizada,0 |
| Data usada | Snapshot K |
| Período ou snapshot | Snapshot |
| Cohort/denominator | Item+unit de orders ativas para painel; histórico separável |
| Estados/fatos incluídos | Operação final aplicável com saldo efetivo |
| Estados/fatos excluídos | Good intermediário; SKIPPED como produção; entregas anteriores já consumidas |
| Tratamento de reversals/corrections | Compensações/perdas finais reduzem disponível, sujeitas ao guard delivered≤good_final. Restoration financeira não interfere. |
| Records cancelados | CANCELLED excluída da promessa de entrega ativa sem remover saldo histórico. |
| Risco de double counting e controle | Good final pré-agregado e delivered pré-agregado separadamente por item. |
| Golden examples | Final good95,FINAL_LOSS2,DELIVERY60→ready33,good_final93. Entregar34 deve falhar. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-042 — TXT.delivered

| Aspecto | Contrato |
|---|---|
| Significado | Quantidade entregue por item/unidade, distinta de ordem integralmente encerrada |
| Fonte de fatos | DELIVERY e COMPENSATION referenciada |
| Fórmula conceitual | ΣDELIVERY em P − Σcompensações de DELIVERY em P para fluxo; acumulado líquido para snapshot rotulado |
| Data usada | occurred_at |
| Período ou snapshot | Fluxo P; snapshot somente quando explicitado |
| Cohort/denominator | Item+unit; orders distintas como metadata |
| Estados/fatos incluídos | Delivery válido inclusive parcial |
| Estados/fatos excluídos | READY_FOR_DELIVERY como entrega; payment |
| Tratamento de reversals/corrections | Compensação só erro de registro evidenciado, não devolução logística. Mantém histórico de original. |
| Records cancelados | Entrega já feita permanece mesmo com cancelamento posterior de saldo/ordem, sujeito ao lifecycle permitido. |
| Risco de double counting e controle | Um evento por ID; não somar delivered por cada operação. |
| Golden examples | Acordado100,entregas60+40→delivered100,order DELIVERED somente após segunda; primeira não encerra. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-043 — TXT.on_time_delivery

| Aspecto | Contrato |
|---|---|
| Significado | Percentual de ordens integralmente entregues até o prazo acordado |
| Fonte de fatos | production_orders.due_date/delivered_at e status |
| Fórmula conceitual | COUNT DELIVERED em P cujo dia(delivered_at,Z)≤due_date / COUNT DELIVERED em P; zero denom→NULL |
| Data usada | delivered_at da conclusão integral; due_date congelado ao READY |
| Período ou snapshot | Coorte de ordens entregues em P |
| Cohort/denominator | Denom todas ordens integralmente entregues P, inclusive atraso |
| Estados/fatos incluídos | DELIVERED com deadline válido |
| Estados/fatos excluídos | Entregas parciais; CANCELLED; ready sem entrega |
| Tratamento de reversals/corrections | Redução explícita de escopo pode concluir com quantidade menor; exibir scope_reduced count como metadata para interpretação. Não adiar due_date selado para melhorar taxa. |
| Records cancelados | Canceladas não são entregues nem sucesso; não entram denominator, volume cancelado visível fora da taxa. |
| Risco de double counting e controle | Uma ordem, nunca ponderar pela quantidade de items/operations por default. |
| Golden examples | 3 ordens entregues P,2 no prazo e1 atraso→66,67%; uma parcial pontual não torna75%. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

### MC-044 — TXT.lead_time

| Aspecto | Contrato |
|---|---|
| Significado | Tempo de calendário entre liberação da ordem e entrega integral |
| Fonte de fatos | production_orders.ready_at/delivered_at |
| Fórmula conceitual | Média e mediana de delivered_at−ready_at, segundos; pausas incluídas |
| Data usada | ready_at → delivered_at UTC |
| Período ou snapshot | Coorte DELIVERED em P |
| Cohort/denominator | Denom ordens entregues P; zero→NULL |
| Estados/fatos incluídos | DELIVERED com timestamps válidos |
| Estados/fatos excluídos | Parcial,CANCELLED; previsão como fato |
| Tratamento de reversals/corrections | Correções de quantidade não reescrevem timestamps sem command autorizado; ciclo termina só entrega acordada. |
| Records cancelados | Canceladas sem entrega integral não entram duration sample. |
| Risco de double counting e controle | Uma duration por order, não somar durations das operações. |
| Golden examples | READY01/09 10h,DELIVERED04/09 10h→72h; com2 itens continua uma observação72h. |
| Timezone | Z IANA da organization capturado na query; recurrence usa timezone snapshot da occurrence para nominal/snooze; durações em UTC. Convenção comum integra este contrato. |

## Precisão temporal de correções e snapshots

As fórmulas de balances em T consideram VOID_DUPLICATE somente quando correction.effective_at≤T e created_at≤K. G técnico vira0 a partir dessa correção, junto das retiradas de allocations efetivas na mesma data; antes, o snapshot de registros pode ainda mostrar a duplicata que então existia. Isso preserva G/R/A/U em todo T. `FIN.received_gross` restated exclui duplicata conhecida em K na coorte original confirmed_at; o fluxo restated não inventa refund na data da correção. Portanto, diferenças entre snapshots históricos e fluxos restated precisam apresentar ajuste não monetário de registro como ponte explicativa. Tal ponte é metadado de reconciliação baseado em financial_corrections, não novo recebimento/net cash. FG-052 fixa o exemplo.

created_at não é commit timestamp. K histórico filtra os facts registrados e não promete reabrir o mesmo snapshot MVCC que um usuário viu durante transactions concorrentes. Query corrente usa REPEATABLE READ; um export reproduzível preserva os parâmetros/rótulos e o conteúdo emitido. Nenhuma métrica declara agenda histórica ou replay de estado que as tabelas não guardam.

Recebido atribuído à recorrência é um snapshot de distribuição do principal líquido CANÔNICO; allocations servem somente aos pesos e à lineage. `Np` e todos pesos são calculados no mesmo T/K, e payments neutralizados nesse corte não entram. Buckets recurrence, nonrecurrence e U reconciliam ao principal líquido total. Não comparar esse snapshot diretamente ao received net do mês nem rotulá-lo como receita incremental gerada no período. FIN fluxos e REC snapshot têm legendas distintas obrigatórias.

## CROSS-CONTRACT VALIDATION — revisão final

| # | Verificação obrigatória | Evidência e resultado |
|---|---|---|
| 1 | Entidades do schema existem em 02 | PASS: 50 nomes E01–E50 mapeiam 1:1 a T01–T50; auth.users/storage.objects explicitamente externos, fora da contagem |
| 2 | FKs preservam cardinalidades | PASS: parent refs obrigatórias/nullable, uniques de série/aceite/nominal/destino; FKs reforçadas por same-order/payment/currency; mínimos estruturais por constraint trigger |
| 3 | Invariants financeiras possuem enforcement | PASS documental: FIN-01…FIN-11 mapeadas em 03; CHECK/FK/immutable são DB, somas/limites cross-row são L-FIN application; nenhum CHECK fictício de agregado |
| 4 | Goldens são representáveis | PASS: 52 cenários FG-001…052 usam payments/allocations/reversals/restorations/corrections/adjustments/observations/inbox/cases/receipts existentes |
| 5 | Métricas preservam dados de origem | PASS: 44 contratos citam timestamps/lineage/valores tipados de 02/03; first sent/rejected/accepted preservados, fee unknown explícita, quantity item+op |
| 6 | Ausência de double counting N:N | PASS: grãos e subagregações explícitos; canonical money antes de joins; workload UNION membership; good final não soma etapas |
| 7 | RBAC consistente | PASS documental: MANAGER financeiro operacional; WORKER assigned e sem campos financeiros/secrets; OWNER único a transferir ownership; P/S delimitados |
| 8 | DEFER não reintroduzido | PASS: sem expense/AP/subscription/billing/AI/warehouse/PCP/queues externas; estruturas auxiliares realizam primitives congeladas |
| 9 | Provider não vaza ao domínio | PASS: provider_key externo, estados normalizados; Supabase auth/storage na infraestrutura, Asaas não aparece como enum financeiro |
| 10 | Compatibilidade com Freeze | PASS: equações, locks comuns, snapshots, inversões por facts, quote/execution XOR, nominal recurrence, linear textile, storage privado e authority modes preservados |

### Exemplos cruzados de controle

1. Payment12000 em duas dívidas10000 totais → FIN gross12000,customer payer12000,open0,U2000. Recurrence snapshot atribui somente parcelas com lineage e mantém U separado. Nenhum join duplica dinheiro.
2. Refund3000 mês seguinte retirando1000 de allocation e2000 de U → FIN net do novo mês−3000; dívida reabre1000; cancel job não altera isso. Restoration posterior3000 restaura U, não refecha dívida sem nova allocation.
3. Série com três revisões → opportunity1,first-sent1,accepted no máximo1,execução no máximo um destino; receivable guarda origem/lineage escolhida, sem faturamento por cada revisão.
4. Corte100/Costura95 com loss5 → good final95; entrega60→ready35. Quantidade de corte não soma a costura. FINAL_LOSS2 reduz ready para33; entregar34 é inválido.
5. Ocorrência nominal15 snoozed20 permanece uma occurrence; conversão exclusiva request→quote→job→receivable mantém uma lineage; disable rule não apaga pendentes.
6. WORKER visit-only vê contexto operacional mínimo da própria visita; não ganha todos materiais/financeiro do job. Dados agregados não contornam as mesmas restrições.

### Limite da validação desta entrega

Esta é revisão cruzada DOCUMENTAL dos contratos e de seus oráculos, não execução de migrations, prova de RLS em Supabase, certificação financeira ou aprovação de produção. Gates de runtime/pooler/Storage, sandbox PSP, retenção e recovery continuam os do Freeze e não são decisões arquiteturais abertas. Nenhum Implementation Plan está incluído.

## DEPENDENCIES ON NEXT CONTRACT

Não depende de novos fatos/tabelas. `POST_FREEZE_CONTRACT_VALIDATION.md` registra somente contagens, conflitos e readiness para planejamento. O futuro planejamento consome 02–05 sem redesenhar arquitetura; código/migrations/gates executáveis ficam fora desta entrega.

## NO OPEN ARCHITECTURAL DECISIONS

Nenhum FREEZE_CONFLICT identificado. As 44 definições fecham semântica, dados, data, timezone, coorte, exclusões e exemplos sem criar fonte de verdade adicional.
