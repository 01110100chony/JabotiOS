# EXP — Experiência operacional do piloto após M14

Versão: **1.0 — proposta para aprovação**, 26/10/2026.

Este documento cobre os cinco escopos solicitados. Não autoriza implementação
enquanto não for explicitamente aprovado. Complementa o plano v1.1-final sem
alterar Freeze, domínio, schema, invariantes, métricas ou milestones anteriores.

## 1. Base examinada e autoridade

- Base funcional: `codex/m14-pilot-analytics`, SHA
  `2cf71c0743c6b1ac0828780f8381759493cb7b1a`, worktree
  `C:/Users/garot/.codex/worktrees/b3e3/JabotiOS`, limpa na inspeção.
- A base foi confirmada após o usuário esclarecer que M14 ainda não foi integrada
  à main e deve ser a origem deste trabalho. Nenhum checkout, reset, merge ou
  alteração nessa worktree foi realizado durante o diagnóstico.
- A sessão está vinculada a `C:/Users/garot/.codex/worktrees/b496/JabotiOS`,
  HEAD destacado `5004b86dec2ed98e5f4e320189c95d6d5ae65e43`, inicialmente limpa.
  Somente esta proposta documental é salva aqui; a aplicação antiga não é a base
  de implementação. A adoção posterior deve ocorrer sobre M14, preservando o
  estado de ambas as worktrees e sem substituir arquivos pela versão antiga.
- O SHA histórico fornecido continua sendo o HEAD local de M14 na inspeção.
  Revalidar branch/SHA/diff antes da adoção; avanços de outra sessão não podem ser
  sobrescritos. Não há necessidade de voltar commits.
- AGENTS.md raiz lido integralmente; nenhum AGENTS.md aninhado encontrado na
  árvore de arquivos do alvo. Aplicam-se as seções 2, 5, 6, 8–16 e 18–19.
- Plano vigente: `06_IMPLEMENTATION_PLAN.md`, v1.1-final. As cópias da raiz,
  `docs/schema_contracts/` e `docs/implementation/` são idênticas.
- Direção aprovada: `docs/implementation/FRONTEND_DIRECTION.md`, UI-01,
  **Oficina contemporânea**; integração existente
  `docs/implementation/UI_M11_INTEGRATION_PLAN.md`.
  Essas aprovações anteriores não cobrem as novas consultas e os cinco escopos.
  Não foi localizado outro plano explicitamente aprovado para este trabalho.
- O usuário autorizou push e testes necessários, inclusive ferramentas Supabase.
  A autorização permanece válida após aprovação deste plano. Não abrange merge,
  deploy, tag, ativação de PSP ou mutação de produção.
- Condução direta pelo agente responsável. Não usar subagentes rotineiramente;
  eventual necessidade explícita deve ser justificada conforme a preferência
  registrada pelo usuário em 26/10/2026. Escrita de interfaces e migrations é
  sequencial, com revisão adversarial documentada antes da validação.

Identidades conferidas no alvo, com SHA-256 canônico LF. O checkout Windows usa
CRLF; a diferença de hash bruto é de finais de linha, sem divergência de conteúdo.

| Fonte            | Caminho                                                        | SHA-256 canônico LF                                                |
| ---------------- | -------------------------------------------------------------- | ------------------------------------------------------------------ |
| Freeze           | `docs/architecture/ARCHITECTURE_FREEZE_v1.md`                  | `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3` |
| Domínio          | `docs/schema_contracts/02_DOMAIN_DATA_MODEL_DETAILED.md`       | `f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e` |
| Schema/RLS       | `docs/schema_contracts/03_DATABASE_SCHEMA_AND_RLS.md`          | `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b` |
| Errata           | `docs/schema_contracts/CONTRACT_ERRATA_03_04_v1.md`            | `4d01c11639985d66f031bd1a72721314c601c0c220aedae1e5eac549595dacd7` |
| Financeiro       | `docs/schema_contracts/04_FINANCIAL_INVARIANTS_AND_GOLDENS.md` | `b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4` |
| Analytics        | `docs/schema_contracts/05_ANALYTICS_METRICS_CONTRACT.md`       | `74b5cc212a768a8936bed9b9e95ee70e2a99c3e0408b3071c62ab192fc6300a4` |
| Validação        | `docs/schema_contracts/POST_FREEZE_CONTRACT_VALIDATION.md`     | `1ea6c39c49c07381301a96f7bdd9e49ecb3b6e0e7a0b75bb283a834b7787baf2` |
| Plano v1.1-final | `docs/implementation/06_IMPLEMENTATION_PLAN.md` e duas cópias  | `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d` |

Baseline documental confirmada: 50 entidades, 50 tabelas, 20 famílias RLS,
52 goldens financeiros e 44 contratos de métricas. Nenhum conflito normativo
identificado neste diagnóstico.

### Evidência herdada, com seu limite

Foram examinados `docs/implementation/evidence/M14/validation.md`,
`completion.json`, `schema-gate.json`, `analytics-gate.json`, `finance-gate.json`,
`base-gates.json`, `browser-gate.json` e o manifesto de identidades.

Os artefatos registram schema 50/50, 62 migrations, financeiro 52/52 e analytics
44/44 aprovados localmente no SHA de implementação/testes
`8ac6ad451ad60fce0ba9461cf7525401c779050e`. Registram unit 60, DB 67, golden 106,
RLS 99, concorrência 162 e navegador 29: 523 casos distintos, sem falha/skip nas
execuções finais selecionadas. As tentativas anteriores com timeout financeiro
permanecem documentadas. `base-gates.json` conta 494 casos sem navegador; os
29 do manifesto browser completam 523, sem somar repetições.

A comparação com HEAD não encontrou mudança posterior em `src`, `tests`,
`supabase`, dependências ou configuração Playwright. Os scripts de preview LAN
foram acrescentados posteriormente. Não foram reexecutadas suites neste
diagnóstico. Essa conferência dos artefatos não prova produção, pooler hospedado,
capacidade, recuperação ou PSP. M15/M16/M17 não são concluídos por este plano.

## 2. Diagnóstico e mudança proposta

Os caminhos abaixo são relativos à worktree **M14**, não ao checkout antigo da
sessão. Capturas UI-M11 foram inspecionadas como evidência visual histórica;
código M14 foi a referência funcional.

| Atrito observado                                      | Implementação atual                                                                                                                 | Mudança e natureza                                                                                                                       |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| A home exige abrir módulos para descobrir o que fazer | `src/app/o/[slug]/page.tsx` consulta `assignedJobs`, `openIntake`, `customerSearch`; lista cinco serviços recentes e vários atalhos | Fila operacional com cliente, trabalho, causa, data e destino. **Nova leitura derivada**, integrada a comandos existentes                |
| Aceite sem conversão fica escondido no orçamento      | `quote-queries.ts:acceptedExecution` e detalhe de orçamento já oferecem conversão Field/Textile                                     | Trazer essa situação à home e abrir a conversão existente. **Integração**                                                                |
| Bloqueios de conclusão aparecem um por tentativa      | `field-completion.ts:completeJob` interrompe no primeiro guard; detalhe oferece formulário sem visão conjunta                       | Antecipar todos os requisitos acessíveis, com ações para resolver. **Nova projeção de leitura**, sem trocar validação autoritativa       |
| Erro inline de Field perde a tradução específica      | `jobs/[jobId]/page.tsx` usa formulários com `messages={{}}`; `fieldErrorMessage` atende erro na URL                                 | Reutilizar mensagens concretas, foco e feedback de resultado, preservando campos/chave. **Apresentação e recuperação funcional**         |
| Relações reais não formam um caminho navegável        | Faltam projeções de origem, retorno e obrigação normalizada; intake não tem detalhe focalizado                                      | Consultas restritas e links entre registros existentes. **Nova projeção e navegação**, sem novo agregado                                 |
| Quantidades Textile ficam comprimidas em frases       | `orders/[orderId]/page.tsx` mostra boa/perda/retrabalho/passagens e boa final/pronta/entregue sem composição                        | Leitura por item/unidade, sequência e composição verificável. **Apresentação e consulta de origens**                                     |
| Histórico de quantidade não explica uma correção      | A linha visual omite unidade, operação e vínculo do original; consulta é paginada                                                   | Filtros e abertura exata de evento/original/compensações. **Consulta filtrada**, sem calcular saldo na página de eventos                 |
| Ficha de cliente começa pela edição cadastral         | `customers/[customerId]/page.tsx` carrega cadastro, contatos e locais                                                               | Contexto antes da edição: trabalhos, retornos, orçamentos, obrigações e ocorrência existente. **Nova leitura autorizada**                |
| PDF Field tem texto uniforme e enums internos         | `field-pdf.ts` captura `job-v1`; `job-pdf.ts` recebe `lines[]`, quebra caracteres e não imprime a relação de evidências             | Novo snapshot/template explícito `job-v2`, seções, português, paginação e referências de evidências. **Evolução de documento existente** |
| Não existe PDF de encerramento Textile                | Existem anexos e fatos de produção/entrega, sem finalidade normativa de PDF têxtil                                                  | Melhorar encerramento e consulta desses registros na aplicação. **Integração existente**; não prometer novo PDF                          |

## 3. Contratos e consultas que sustentam as entregas

| Entrega                 | Referências normativas                                                                                              | Reaproveitamento e complemento necessário                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home                    | Freeze §§5,7,8,13; 02 E12/E13/E17/E19–E22/E35; 03 QUOTE-01/FIELD-01/TEXTILE-01/REC-01/ACCESS-01; MC-031             | `acceptedExecution`, saldos Textile, prontidão Field e semântica de recorrência. Nova consulta limitada por situação; não carregar relatórios completos                      |
| Continuidade/fechamento | 02 E07/E09–E14/E17/E19/E23/E35 e “Conversões, lineage e conclusão”; 03 QUOTE-01/FIELD-01/FIN-11 e FKs               | `requestConversion`, `quoteOpportunity`, `quoteSeriesHistory`, `jobDetail`, `occurrenceLineage`, obrigação por origem canônica. Novas projeções de relações e pré-requisitos |
| Quantidades             | Freeze §14; 02 E19–E22 e “Conservação têxtil sem produção fictícia”; 03 T19–T22/T40/T41, TEXTILE/QEVENT; MC-036–042 | `itemBalances`, `itemOperationBalances`, `quantityHistory`, `production_item_balances`. Acrescentar composição e localização exata/paginada de fatos                         |
| Cliente                 | 02 E04–E06/E13/E19/E23/E34/E35, CustomerHistory/AssignedCustomerContext; 03 CRM/FIELD/TEXTILE/FIN; MC-029           | `customerOutstanding`, contatos/locais, semântica SQL de `analytics/customers.ts`. Consultas específicas do cliente, sem invocar analytics global                            |
| Documentos              | Freeze §§6.3,7,11; 02 E10/E12/E13/E17/E36–E41; 03 T36/T38/T39, OBJECT/LINK/STORAGE-01; plano M5.2/M5.3/M6.3         | `GenerateJobPdf`, outbox, Storage e download autorizados. V2 explícita com compatibilidade V1; orçamento emitido permanece intacto                                           |

As views existentes são `security_invoker`. Toda consulta nova autentica, deriva
organization da membership e executa sob contexto transacional no mesmo handle,
com role de runtime real. Composições de múltiplas consultas usam snapshot de
leitura coerente. Parâmetros, UUIDs, filtros e cursores são validados; não há SQL
dinâmico nem uso de `organization_id` do formulário como autoridade.

Não se planeja nova tabela, entidade, view privilegiada, política ou dependência.
Índices existentes serão medidos com planos de execução em fixtures extensas.
Se um índice adicional for indispensável, registrar a menor PLAN_DEVIATION,
somente sobre colunas existentes, com migration nova, evidência empty/upgrade e
revalidação de catálogo/RLS. Não alterar migrations aplicadas.

## 4. Experiência proposta e regras observáveis

### 4.1 Home: situações concretas, sem score

Substituir o predomínio de textos institucionais/cartões de entrada por um
cabeçalho curto, fila de situações e atalhos compactos. Indicadores oficiais
continuam no módulo Indicadores, acessível no shell. Não mudar suas fórmulas.

Cada linha apresenta cliente, referência e título do trabalho, motivo objetivo,
data rotulada pelo significado e uma ação principal. Um registro aparece uma vez
por situação, reunindo suas causas acessíveis. Os sinais abaixo são leituras
operacionais propostas, não novos MC nem contagens oficiais de desempenho.

| Grupo gerencial                   | Elegibilidade determinística                                                                                                                        | Data/ordem dentro do grupo                                                                                   | Ação e saída                                                                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recorrências para tratar          | Ocorrência persistida DUE/SNOOZED com `effective_due = COALESCE(snoozed_until, nominal_due_date)` até o dia atual no timezone gravado na ocorrência | Data efetiva crescente, depois UUID. Hoje é “para hoje”; somente data anterior é “data de tratamento passou” | Abrir ocorrência focalizada; converter, adiar ou dispensar conforme comando. Sai ao converter/dispensar ou adiar para data futura; desativar regra não apaga pendência                                    |
| Aceites para encaminhar           | Acceptance existente sem destino Field nem Textile; grão acceptance/série                                                                           | Data do aceite crescente, depois UUID                                                                        | Abrir revisão aceita na seção de conversão. Sai após conversão única; destino cancelado posteriormente não autoriza reconversão                                                                           |
| Conferir fechamento Field         | Job IN_PROGRESS, todas visitas terminais e pelo menos uma COMPLETED ou exceção auditada sem visita                                                  | Último encerramento de visita crescente; na exceção sem visita, início do job; UUID desempata                | Abrir painel de fechamento, mostrando pendências ou “Conferir entrega e concluir”. Sai se condição mudar, job concluir ou cancelar. Não é atraso e não exige todas as pendências resolvidas para aparecer |
| Entregas parciais para acompanhar | Ordem ativa, entrega líquida positiva e pelo menos um item com entregue líquido menor que acordado                                                  | Data da última entrega efetiva crescente, depois UUID                                                        | Abrir item/saldo/entrega na ordem. Sai se entrega líquida voltar a zero por compensação válida, saldo acordado for integralmente entregue ou ordem cancelar. Compensação nunca implica devolução física   |

Os grupos têm ordem fixa conforme a tabela; ela organiza tipos de trabalho e
não atribui risco relativo. O texto da fila explica: “Agrupado por situação; em
cada grupo, as datas mais antigas aparecem primeiro.” Datas de aceite e entrega
não serão chamadas de prazo. Job em andamento, visita futura ou checklist
naturalmente incompleto não serão classificados automaticamente como atraso.

Home: até três linhas por grupo, consultando uma extra para indicar continuação.
“Ver todas” abre `/o/[slug]/attention?type=...`, com um tipo por vez, 25 linhas,
cursor por data/UUID e retorno aos filtros. Não mostrar quantidade parcial como
total. Clientes e títulos longos quebram linha; motivo e ação permanecem legíveis.

WORKER terá “Meu trabalho para continuar”, com somente:

- Job/visita em andamento dentro da atribuição atual, com checklist obrigatório
  pendente acessível naquele escopo; uma linha local com link ao item.
- Operação atribuída IN_PROGRESS com retrabalho pendente positivo; link ao
  apontamento correspondente. Não recebe saldos finais gerenciais da ordem.

As duas situações locais não são chamadas de atraso. Checklist geral exige job
assignment; assignment somente de visita não permite contar ou listar visitas
irmãs, checklist geral ou faltas globais. Nenhuma projeção comercial/financeira
é executada para WORKER. Agenda, serviços e operações atribuídas continuam a um
toque mesmo quando a fila local está vazia.

Estados: carregando; nenhum registro operacional no escopo; existem registros,
mas nenhuma situação atende aos critérios; falha ao carregar com retentativa;
acesso negado. Falha não vira zero ou “tudo resolvido”. O shell/atalhos continuam
disponíveis quando o bloco falha. Atualização após sucesso invalida as leituras
afetadas; voltar à home recalcula a fila, sem polling ou novo job em background.

### 4.2 Continuidade e próximo passo

Adicionar uma faixa compacta de relações reais no detalhe: cliente, demanda,
série/revisão aceita, execução Field **ou** Textile, entrega e obrigações
explicitamente emitidas. Mostrar apenas os vínculos existentes e permitidos.
Trabalho criado diretamente não recebe etapas fictícias. Não usar percentual.

Cada relação tem referência, situação, informação essencial e link. O próximo
passo é uma ação nomeada permitida pelo estado/role; por exemplo, converter um
aceite, retomar uma visita própria, concluir checklist ou registrar entrega.
Obrigações e pagamentos têm seus próprios estados; serviço entregue não significa
pago e serviço concluído não emite dívida automaticamente.

- Receivable de execução com quote aceita é localizado pela origem QUOTE
  normalizada. Não duplicar a obrigação por aliases JOB/PRODUCTION_ORDER.
- Preservar contexto de navegação com links de volta, filtro/cursor e registro
  focalizado. Para demanda/ocorrência, usar parâmetro UUID validado e consulta
  exata autorizada; não depender de o registro estar na página corrente da lista.
- Retorno de navegação aceita apenas destinos internos conhecidos da mesma
  organization; não aceitar URL arbitrária ou referência cross-tenant.
- A partir de registros existentes, preencher cliente/origem nos formulários
  que já aceitam esses dados, mantendo revisão e confirmação pelo usuário.

O painel de fechamento Field mostra simultaneamente: estado elegível; visitas
abertas; necessidade de visita concluída ou exceção; checklist obrigatório;
quantidade e estado das evidências pertinentes; confirmação e nota de entrega.
Para O/M, cada falta leva à seção/registro autorizado. “Em preparação” só é usado
quando há evidência PENDING real; ausência de arquivo será “Falta anexar…”.
Confirmação e nota ainda não preenchidas são apresentadas como passos do
formulário, sem fingir que existe um fato de entrega antes do comando.

WORKER vê somente requisitos locais acessíveis e ações de visita/checklist/
evidência próprias. Não recebe contagem global ocultada pelo RLS e não ganha
CompleteJob. Quando precisa da gestão, a mensagem indica a responsabilidade sem
revelar o conteúdo inacessível.

CompleteJob, CompleteVisit, conversões e demais comandos continuam revalidando
estado, versão, escopo e invariantes sob os locks existentes. A prévia não é uma
permissão. Uma corrida pode produzir conflito após a leitura: explicar a mudança,
conservar conteúdo preenchido e permitir revisão, sem reenviar valor/chave
alterados como se fosse a mesma operação.

### 4.3 Textile: significado, sequência e composição

Por item, repetir descrição/unidade, plano original e combinado atual. Mostrar
sequência linear, etapa em andamento/pausada e situação das demais, com acesso às
quantidades e ações cabíveis. Mostrar bloqueios de início/conclusão/prontidão/
encerramento antes da tentativa, sempre limitados ao escopo autorizado.

| Rótulo proposto                  | Composição a conferir nos fatos completos                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| Combinado atual                  | Plano original menos reduções líquidas de escopo                                                |
| Boa nesta etapa                  | GOOD + REWORK_RESOLVE líquidos, no item/unidade/operação                                        |
| Retrabalho pendente              | REWORK_OPEN − REWORK_RESOLVE líquidos                                                           |
| Ainda sem classificação na etapa | Entrada − boa − perda da etapa − retrabalho pendente                                            |
| Passagens de retrabalho          | Esforço registrado por REWORK_PASS; não cria peças; indicar período ou acumulado explicitamente |
| Produção final boa               | Boa da última operação aplicável menos perdas finais líquidas; zero sem etapa executada         |
| Já entregue                      | DELIVERY líquido de compensações válidas                                                        |
| Disponível para entregar         | Produção final boa menos já entregue                                                            |
| Ainda devido                     | Combinado atual menos já entregue                                                               |

Não somar GOOD entre operações, nem misturar unidades. “Produção final boa”
inclui o já entregue; não apresentar os valores como fatias independentes.
Perda de processo e perda final ficam discriminadas por origem. Redução depois
do início altera o combinado de entrega, preservando entradas históricas.
Operação SKIPPED não produz GOOD; mostrar motivo e efeito com linguagem concreta.

Representação: lista de etapas e quadro legível por item, em linhas no desktop
e blocos empilhados no celular. “Ver composição” abre fatos com original,
compensações, valor efetivo, unidade, operação, data e motivo existente. Nenhum
gráfico de estoque ou diagrama de parcelas sobrepostas.

Totais vêm dos agregados completos, independentes da paginação do histórico.
Eventos são consultados por item/operação/tipo com paginação de 25 e busca exata
de origem. Não calcular saldo sobre os últimos 100 eventos. Retomar a lista
preserva filtro/cursor e foco. Ações avançadas ficam em seções abertas por escolha,
sem remover perda final, redução de escopo, compensação, atribuição ou cancelamento.

Exemplo de aceite: corte boa100, costura boa95, perda final2, entregue60 resulta
em produção final boa93 e disponível33, nunca193/195. Em outro estágio,
OPEN10/PASS20/RESOLVE6 resulta em retrabalho pendente4 e boa6 originada da
resolução, sem criar26 unidades. Fixtures incluem correções e entrega parcial
válidas, sem invalidar consumo posterior para fazer o exemplo caber.

### 4.4 Cliente: contexto antes da edição

OWNER/MANAGER abrem primeiro um resumo do cliente, contatos operacionais úteis,
trabalhos em andamento, últimas conclusões, retornos ligados ao serviço anterior,
orçamentos relevantes, obrigações com saldo aberto e próxima ocorrência existente.
Edição, locais e detalhes cadastrais continuam acessíveis, em seção própria.

- “Em andamento”: jobs/ordens em estados não terminais, rotulados pelo estado
  real, distinguindo preparação de execução. Até cinco por seção e continuação.
- “Último serviço”: MC-029, máximo de completed_at de job COMPLETED e delivered_at
  de ordem DELIVERED. No-show, pagamento, cancelamento e entrega parcial não
  substituem conclusão. Sem conclusão válida, apresentar ausência de histórico.
- “Recentes”: últimas três conclusões pelo mesmo timestamp de negócio; histórico
  completo com filtro de tipo e cursor, 25 registros por página. Outros fatos
  usam sua data rotulada; não usar created_at para representar conclusão.
- “Orçamentos relevantes”: revisão atual enviada ainda elegível para resposta,
  aceite sem conversão e rascunhos separados. Até cinco séries por seção; versões
  e situações anteriores permanecem no histórico, sem multiplicar oportunidades.
- “Compromissos em aberto”: receivables com saldo atual positivo, exato, origem e
  vencimento; devido hoje é diferente de vencido. Reutilizar receivable_balances,
  sem somar joins de allocations nem tratar baixa como recebimento.
- “Próxima recorrência existente”: menor data efetiva futura entre ocorrências
  persistidas pendentes, comparada ao dia de seu timezone snapshot; empate por
  UUID. Ocorrências de hoje/vencidas aparecem separadas em “Para tratar”. Não
  criar ocorrência durante a consulta nem prever recompra a partir de histórico.
- História é composição de registros de domínio, com links, não nova tabela nem
  audit log bruto usado como fonte alternativa de verdade.

WORKER continua sem a ficha ampla. Dentro de seu trabalho, recebe apenas nome,
contato/local operacional autorizado e contexto necessário à atribuição. Não
selecionar finanças/custos/orçamentos/histórico amplo para depois ocultar no CSS.

### 4.5 Fechamento e documentos existentes

**Field:** organizar conferência de entrega, ações e estado de geração do PDF.
Novas emissões usam `job-v2`, snapshot estruturado, renderer com seções de
identificação, escopo operacional registrado, execução/visitas, checklist,
materiais operacionais pertinentes, entrega, datas e referências de evidências.
Situações e tipos aparecem em português. Distinguir visita agendada, realizada
e no-show. Documento de job ainda aberto não declara entrega concluída.

Empresa/cliente são capturados na emissão a partir dos dados existentes. Quando
houver relação, incluir referência da revisão aceita, sem alterar o snapshot
comercial ou apresentar descrição operacional como contrato integral. Não
inventar CNPJ, nome de arquivo, legenda, assinatura ou prova de aceite ausentes.
Custos e valores financeiros não entram na OS operacional.

T36 não armazena nome original/legenda. Identificar evidências READY reais por
referência de apresentação: “Evidência 1 · visita de dd/mm · imagem JPEG ·
preparada em…”, com vínculo, tipo e datas capturados. A listagem não incorpora
fotos ou arquivos externos ao PDF; os bytes permanecem nos anexos privados,
abertos pela aplicação autorizada. Não gravar signed URLs expiráveis no snapshot.

Preservar parser e renderer `job-v1` e seu resultado determinístico. Selecionar
renderer pela versão capturada; mensagens V1 ainda em processamento continuam V1.
Novos documentos exigem comando explícito, novo artefato e identificação da
versão. Objetos READY e PDFs históricos não são sobrescritos ou regenerados.
Snapshot, hash/revalidação das fontes, receipt, outbox, autorização de download e
limites de tempo/páginas/tamanho permanecem. Renderização ocorre fora da
transação longa, como no caminho existente.

O modelo V2 terá cabeçalho/rodapé, referência e número de página, hierarquia de
seções, quebra por palavra, continuidade de blocos extensos e unidades legíveis.
Não reduzir indefinidamente a fonte para acomodar texto. Conteúdo acima do limite
retorna erro específico, sem documento truncado apresentado como completo.

**Textile:** aprimorar conferência final na aplicação: combinado por item,
entregue/devido/disponível, impedimentos, histórico de entrega e referências/
evidências existentes. Entrega parcial permanece aberta; encerramento integral
usa o comando existente e não emite dívida. Orçamento emitido continua acessível
quando vinculado. Não há novo PDF de ordem/entrega têxtil neste plano.

Limite explícito: 02 E36 e 03 T36 só admitem QUOTE_PDF, JOB_PDF, PAYMENT_RECEIPT,
OPERATIONAL_EVIDENCE e TEXTILE_REFERENCE; JOB_PDF exige vínculo ao job. Um PDF
persistido Textile exigiria amendment separado, delimitando finalidade, vínculo,
snapshot/versão, comando/outbox, autorização/Storage e retenção. Isso não bloqueia
o fechamento Textile e não será contornado reutilizando JOB_PDF.

## 5. Matriz de papéis e padrão de interação

| Fluxo                           | OWNER                                                 | MANAGER                         | WORKER                                                                            |
| ------------------------------- | ----------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------- |
| Home/atenção                    | Quatro grupos gerenciais                              | Mesmos grupos operacionais      | Somente checklist/retrabalho de atribuições atuais                                |
| Demanda/orçamento/conversão     | Gerencia e navega relações                            | Igual na operação               | Sem projeção comercial                                                            |
| Field                           | Todos os requisitos, conclusão, retorno e PDF         | Igual na operação               | Visitas/checklist/evidências/materiais permitidos; sem custo/fechamento gerencial |
| Textile                         | Itens, sequência, composição final, entrega/correções | Igual na operação               | Operações e fatos autorizados; sem visão gerencial de toda ordem                  |
| Cliente                         | Resumo/histórico e financeiro operacional             | Igual                           | Contexto mínimo dentro do trabalho; ficha ampla negada                            |
| Financeiro                      | Obrigações/pagamentos explícitos                      | Igual no financeiro operacional | Negado, inclusive HTML/DTO/download                                               |
| Configuração/ownership/segredos | Mantém prerrogativas existentes                       | Sem elevação de autoridade      | Sem elevação de autoridade                                                        |

Preservar Manrope, marca, pinheiro `#173c31`, papel quente `#f5f3ec`, marfim,
lima e terracota. Trocar textos institucionais dentro dos fluxos por instruções
concretas, sem apagar a identidade aprovada. Usar listas/seções e divulgação
progressiva, reduzindo cartões aninhados. Componentes compartilhados só onde há
repetição real: relação navegável, requisito com causa/ação e feedback de comando.
Não construir engine genérica de workflow/dashboard/regras.

Todo fluxo precisa de loading, vazio, erro e negação de acesso; sucesso perceptível
com referência/link do resultado; erro associado ao formulário e foco no resumo.
Preservar os mecanismos de `CommandForm`, `use-recoverable-action` e operation ID:
falha conserva valores/chave; resultado incerto conserva o payload original;
sucesso confirmado permite limpar. Atualização de leitura não pode apagar um
rascunho não enviado. Campos de origem reaproveitados continuam validados no BFF.

Controles de toque de pelo menos 44px, nomes acessíveis, foco visível, ordem
lógica de teclado, links/âncoras com destino identificável, Escape/restauração de
foco em diálogos, status anunciado sem roubar foco. Reflow em 320/390/768/1440 e
zoom; contraste e significados não dependem apenas de cor/hover. Movimento
reduzido respeitado. Não adicionar animação contínua aos dados.

## 6. Etapas, dependências e arquivos previstos

Cada etapa registra contratos, base SHA, arquivos efetivos, comandos/resultados,
limitações e SHA de implementação no ledger. Nenhum PASS sem critérios provados.
Commits atômicos levam o ID EXP e o resultado. A implementação segue a ordem
abaixo; leituras e UI só avançam com o prerequisite verificado.

| Etapa  | Objetivo e dependência                                           | Arquivos previstos, relativos a M14                                                                                                                                                                                                                                                                                   | Aceite e evidência de saída                                                                                                                                                                                               |
| ------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EXP-00 | Adotar plano aprovado; depende da aprovação e revalidação de M14 | Este plano, `IMPLEMENTATION_STATUS.md`, `docs/implementation/CONTINUATION.md`, `docs/implementation/evidence/EXP/preflight.md`                                                                                                                                                                                        | Registrar aprovação, hash do plano, hashes normativos, SHA inicial real e worktree; preservar diffs de outras sessões; aplicação ainda sem alteração                                                                      |
| EXP-01 | Pré-requisitos Field e feedback; depende EXP-00                  | `src/server/execution/field-readiness.ts` novo; `field-queries.ts`; `src/app/components/field-controls.tsx`, `command-form.tsx`; `src/app/actions/form-result.ts`, `field.ts`; `src/app/o/[slug]/jobs/[jobId]/page.tsx`; testes específicos                                                                           | Todos os requisitos acessíveis visíveis simultaneamente; mensagens concretas; erro/sucesso/resultado incerto preservam contrato; W visit-only sem conteúdo irmão; comando continua recusando estado obsoleto              |
| EXP-02 | Home e fila por critérios; depende EXP-01                        | `src/server/execution/attention-queries.ts` novo; projeções mínimas em `quote-queries.ts`, `recurrence-queries.ts`, `textile-queries.ts` se necessárias; `src/app/o/[slug]/page.tsx`, `attention/page.tsx` novo; loading/error; componente `attention-list.tsx` novo; `globals.css`; invalidação nas actions afetadas | Quatro grupos O/M e dois locais W; paginação/ordenação/saída determinísticas; sem falso atraso; nenhum dado/nenhuma situação/erro distintos; comando via origem remove/atualiza linha                                     |
| EXP-03 | Relações e próximo passo; depende EXP-02                         | `src/server/execution/work-context.ts` novo; `field-queries.ts`; `customers-sales/{intake,quote,recurrence}-queries.ts`; `finance/receivable-queries.ts`; detalhes de quotes/jobs/orders/receivables; páginas intake/recurrence; componente concreto de relações; actions para retorno/invalidação                    | Fluxos direto e convertido navegáveis nos dois sentidos; ocorrência/demanda exata fora da página corrente; obrigação localizada por origem canônica; sem passos fictícios/financeiro W                                    |
| EXP-04 | Quantidades e fechamento Textile; depende EXP-03                 | `src/server/execution/textile-queries.ts`, `textile-balances.ts`; `textile-readiness.ts` novo se separar a projeção concreta; página `orders/[orderId]/page.tsx`; componentes `textile-controls.tsx`, `textile-corrections.tsx` e novo quadro/composição; `actions/textile.ts`; `globals.css`                         | Item/unidade e última operação corretos; composição de todos os fatos; original/compensação navegáveis; parcial/retrabalho/perda/skip/redução compreensíveis; formulários existentes preservados; fechamento autoritativo |
| EXP-05 | Memória do cliente; depende EXP-03/04                            | `src/server/customers-sales/customer-context.ts` novo; `crm-queries.ts`, `recurrence-queries.ts`, `finance/receivable-queries.ts` conforme necessidade; `customers/[customerId]/page.tsx`; componentes concretos de histórico; testes                                                                                 | Contexto antes da edição; último/próximo definidos; retorno ligado ao anterior; saldo exato; histórico paginado; nenhuma consulta/ficha ampla para W                                                                      |
| EXP-06 | OS Field V2 e conferência de documentos; depende EXP-01/03       | `src/server/execution/field-pdf.ts`; `src/server/files/job-pdf.ts`, `job-pdf-v2.ts` novo, `job-pdf-delivery.ts`; seção de documentos Field; testes unit/concurrency/storage/e2e; fixtures/PDFs/PNGs sob evidência EXP                                                                                                 | V1 determinística/in-flight preservada; V2 explícita, profissional e completa; referências de evidências reais; download privado; fontes alteradas rejeitadas; todas as páginas renderizadas/inspecionadas                |
| EXP-07 | Revisão integrada, regressão e entrega; depende de todas         | Testes existentes e novos; `docs/implementation/evidence/EXP/`, ledger/continuação, ajustes estritamente necessários encontrados na revisão                                                                                                                                                                           | Fluxos completos reais e gates abaixo passam no estado integrado; evidência por SHA; diff sem alteração alheia; commits/push autorizados sem merge/deploy/tag/produção                                                    |

Read models novos pertencem aos módulos existentes e têm funções nomeadas para
estas leituras. Não ampliar indiscriminadamente JobRow/DTO WORKER com todos os
campos gerenciais. Nenhuma alteração planejada de enums, fórmulas MC, protocolo
L-FIN, comandos financeiros, credenciais, providers ou infraestrutura.

Testes novos previstos, usando as configurações existentes:
`tests/rls/experience-reads.test.ts`,
`tests/concurrency/experience-readiness.test.ts`,
`tests/e2e/experience-attention.spec.ts`,
`experience-context.spec.ts`, `experience-textile.spec.ts` e
`experience-documents.spec.ts` no diretório e2e.
Estender `tests/unit/job-pdf.test.ts` e suites Field/Textile/recorrência existentes
onde o cenário pertence. Testes unitários extras apenas para cálculos/validação
com oráculo independente, não para espelhar o JSX.

## 7. Validação e critérios finais

### Caminhos reais obrigatórios

| Caso                  | Caminho e resultado observável                                                                                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V-01 Aceite           | Aceitar orçamento, encontrá-lo uma vez na home, abrir origem, converter, abrir destino e retornar: fila atualizada; retry/duas sessões não criam segundo destino                                                     |
| V-02 Fechamento       | Job com visita aberta, checklist pendente e evidência PENDING mostra todas as causas a O/M; tratar cada uma, confirmar entrega e concluir; visita isoladamente concluída não conclui job; nenhuma dívida automática  |
| V-03 Critério da home | Job com visita futura não é rotulado atrasado; job elegível à conferência aparece pela regra; pendências reais, ausência de dados e falha de consulta não se confundem                                               |
| V-04 Recorrência      | Hoje/passada/futura, snooze e troca do timezone atual da organização; snapshot da ocorrência governa corte; regra desativada preserva pendente; converter/adiar/dispensar atualiza a fila                            |
| V-05 Relações         | Demanda→revisão→Field e demanda→Textile, além de criação direta, retorno e ocorrência; abrir origem/destino e voltar preserva registro/filtros; obrigação normalizada não duplica                                    |
| V-06 Textile          | Duas operações, entrega parcial, rework OPEN/PASS/RESOLVE, perda final, redução e compensação válida; composição bate com origens, inclusive >100 eventos e unidades diferentes; entrega excessiva continua recusada |
| V-07 Cliente          | Trabalho aberto, última conclusão válida com no-show posterior, retorno, revisão superseded, obrigação parcial e ocorrência futura existente; cada resumo abre sua origem e histórico extenso pagina                 |
| V-08 Papéis           | OWNER e MANAGER executam seus caminhos; WORKER job-assigned, visit-only e operation-only recebem apenas o permitido; nenhum vazamento em HTML/DTO/links/download; mudança/revogação de atribuição remove acesso      |
| V-09 Isolamento       | Tenant A/B, slug/ID alterado, membership suspensa, organização bloqueada, contexto ausente/vazio/inválido, pool reutilizado, rollback/savepoint e modos PUBLIC/SYSTEM não autorizados                                |
| V-10 Recuperação      | Erro de guard, versão obsoleta, falha de rede e resultado incerto conservam dados e identidade da operação; sucesso anunciado e leituras atualizadas; navegação/refresh não apaga rascunho indevidamente             |
| V-11 Documento        | Gerar OS V2, processar outbox, baixar com autorização, conferir conteúdo/versão; V1 em processamento e PDF histórico continuam idênticos; fontes alteradas, stale claim e role indevida recusados                    |
| V-12 Visual           | Telas dos cinco escopos em 320/390/768/1440 com dados reais sintéticos curtos/longos; teclado, foco, diálogo, leitura sem cor/hover e reduced-motion; nenhuma perda de ação/conteúdo por overflow                    |

Para RLS e invariantes, usar PostgreSQL e `app_user_runtime` sem superuser/
BYPASSRLS, além das roles PUBLIC/SYSTEM nos negativos correspondentes. Credential
de migration serve só ao setup. Testes de Storage usam Supabase Auth/Storage e
policies reais; screenshot/unit não contam como prova de autorização. Concorrência
relevante usa duas conexões reais e barreiras: completar vs reabrir checklist/
alterar visita/evidência, converter vs converter, entregar vs compensar/reduzir,
snapshot PDF vs mudança de fonte e revogação de acesso antes de download.

Não prometer prova de pooler hospedado quando só houver pool local. Conservar o
limite herdado e registrar qual driver/pooling foi de fato testado.

### Comandos reais e ordem

Inspecionar novamente `package.json`, lockfile e guias Next instalados antes de
editar framework/transport. Versões da base: Node24.14.1, pnpm11.19.0,
Next16.3.5, TypeScript6.0.3, PostgreSQL18.6. Não atualizar dependências por conveniência.

Executar testes focados na etapa e depois, no estado integrado:

```text
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:db
pnpm test:rls
pnpm test:concurrency
pnpm test:golden
pnpm db:check
pnpm test:storage
pnpm build
pnpm test:e2e --reporter=line,json
git diff --check
```

Os scripts DB/RLS/concurrency/golden/storage são sequenciais nos bancos
descartáveis próprios. `test:e2e` usa `JABOTIOS_E2E_PRODUCTION=1`, porta própria e
`JABOTIOS_TEST_SUPABASE_WORKDIR` próprio. Guardar relatórios brutos fora do
diretório que Playwright limpa e preservar screenshots herdados. Não resetar
ambientes/volumes/previews de outra sessão. Reset/replay só no namespace criado
para EXP, com alvo previamente verificado. Havendo migration, executar também
`pnpm db:reset:test` e `pnpm db:migrate:test` nessa instância e testar upgrade.

A regressão final conserva cobertura literal FG-001–052 e MC-001–044, sem
reclassificar repetição como novo caso. Não usar o runner financeiro específico
de M12 como se suportasse automaticamente a revisão EXP: mapear os relatórios
completos reais para IDs e registrar identidade de fonte/teste/schema.

PDF: aplicar o fluxo de renderização/inspeção da skill PDF na etapa EXP-06.
Gerar casos curto, textos/nomes extensos e acentos, várias páginas, notas longas,
checklist extenso, evidências e ausência delas. Extrair/conferir texto e renderizar
todas as páginas alteradas em PNG; inspecionar visualmente ordem, margens,
quebras, cabeçalhos/rodapés, fonte, cortes e vazios. Incluir documentos abertos e
concluídos sem afirmar fatos inexistentes. Comparar checksum/bytes de V1 e
artefatos READY antes/depois. Não basta verificar assinatura `%PDF-`.

Desempenho: registrar planos/tempo e número de consultas de fila, composição e
cliente em volume sintético representativo; sem N+1 nem leitura irrestrita de
histórico. Aplicar limite/timeout explícito, compatível com o padrão existente de
8s, sem fallback silencioso. Não declarar latência/capacidade de produção a
partir dessas medições locais.

### Evidência e fechamento

`docs/implementation/evidence/EXP/` terá preflight, matriz
requisito→consulta/comando→teste, relatórios resumidos com origem dos logs,
capturas por fluxo/role/largura, fixtures/PDFs e páginas renderizadas, revisão de
segurança, comandos/versões/roles/migrations, falhas resolvidas e limitações.
Dados sintéticos; sem segredos, payloads completos, PII real ou signed URLs.

Cada etapa só passa com implementação integrada, testes requeridos, diff revisado
e evidência. Registrar SHA do código testado, SHA de eventual fechamento
documental e motivo quando diferirem, evitando autorreferência impossível no
próprio commit. Antes do push autorizado, conferir branch remota e histórico;
nunca force-push nem sobrescrever avanço de outra sessão.

Entrega final: antes/depois dos cinco escopos, caminhos reais demonstrados,
capturas/PDFs representativos, comandos/resultados, SHAs/arquivos efetivamente
alterados, ledger e situação de cada EXP, mais limitações restantes. Mockups ou
componentes sem integração não satisfazem conclusão.

## 8. Riscos identificados e limites aceitos nesta proposta

| Risco ou limite real                                           | Tratamento                                                                                                                                                                                                      |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sessão anexada ao checkout antigo; M14 está em outra worktree  | Adotar este plano sobre M14 após aprovação, revalidando acesso de escrita/estado por ferramenta apropriada. Não copiar aplicação antiga por cima da base e não trocar a branch aberta para contornar o problema |
| Readiness sob RLS parcial pode fabricar ausência de requisitos | DTO/painel gerencial completo só para O/M; W recebe projeção local explícita. Não contar linhas invisíveis como concluídas ou inexistentes                                                                      |
| Fila pode chamar trabalho normal de atraso                     | Elegibilidade e datas por tipo definidas na seção4.1; preparação e continuidade sem urgência inventada                                                                                                          |
| Fuso da organização pode diferir do snapshot de recorrência    | Usar timezone da ocorrência, como MC-031; testar divergência e snooze sem depender de cron                                                                                                                      |
| Paginação pode tornar falsa a composição/“último”              | Totais completos no SQL, histórico separado/paginado; último conforme MC-029, não últimos100 por criação                                                                                                        |
| Fonte normalizada de obrigação difere do ID da execução        | Resolver cadeia com FIN-11/FG-051; não emitir ou contar obrigação por aliases                                                                                                                                   |
| V2 pode modificar processamento histórico                      | Parser/renderer versionados; V1 e READY intactos; nova emissão explícita; prova determinística e stale snapshot                                                                                                 |
| Evidência não tem nome/legenda e não há PDF Textile            | Referências legíveis derivadas só de campos existentes; fechamento Textile na aplicação. Novo PDF Textile fica fora e dependeria de amendment separado                                                          |
| Projeções transversais podem aumentar custo                    | Consultas específicas, parâmetros/limites, índices existentes, planos medidos; sem analytics global na home/ficha                                                                                               |
| Evidência herdada não equivale à nova revisão                  | Reexecutar gates necessários no SHA integrado EXP e manter limites local/produção explícitos                                                                                                                    |
| M14-PERF-001, M5-SEC-001 e prova de pooler/release herdados    | Conservar registros e limites; não declarar esses riscos resolvidos por ajuste de interface nem usar como motivo para upgrade/refactor fora do escopo                                                           |

Não objetivos: PSP/M15; conclusão M16/M17; nova entidade/role/modo; assinatura
jurídica avançada; portal do cliente; IA/WhatsApp executáveis; estoque/PCP/BOM/
capacidade/lotes; offline complexo; alteração de fórmulas financeiras/MC;
redesign de landing/login; upgrade de stack; publicação em produção.

## 9. Aprovação solicitada

Aprovar **EXP v1.0**, com execução sobre `codex/m14-pilot-analytics`, entregas
EXP-00–07 e o limite explícito de Textile sem novo PDF persistido. A aprovação
autoriza as consultas de leitura e integrações descritas, a nova apresentação
Field V2, testes/ambientes locais isolados, commits e o push já permitido.

Após aprovação, registrar este plano e seu hash no ledger de M14 antes da
primeira alteração da aplicação. Até lá, nenhuma implementação foi iniciada.
