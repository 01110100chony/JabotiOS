# UI-M11 — matriz de cobertura

Base funcional a9344c4, direção 493cc90. Integração parte de M11; nenhum ledger
ou código de domínio antigo substitui a base atual. M12+ fora do escopo.

Status PASS. Código validado `eccd78fa43178d707f1aa6c479612bb35916c4f7`;
386 casos distintos aplicáveis PASS, com reexecuções dirigidas sem dupla contagem.

| Funcionalidade existente                                             | Adaptação realizada                                                                                                               | Evidência de validação                                                                                                                  |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Entrada, Auth, organizações/equipe                                   | Manrope local, marca, entrada Oficina, shell e menu mobile; autorização por request preservada                                    | foundation, m2-2-auth, ui-direction                                                                                                     |
| Clientes/contatos/locais, catálogo, demandas                         | Painéis e listas Oficina; estado/identidade conservados em erro, criação fecha apenas com confirmação                             | m3-3-flow, ui-direction, ui-m11-integration (rejeição real no catálogo)                                                                 |
| Orçamentos/revisões/snapshots/PDF/aceite/conversão                   | Linguagem visual preservando rotas públicas/privadas e destinos Field/Textile; aceite público recuperável                         | m5-manual, m5-public (erro/repetição/receipt/PDF/revogação)                                                                             |
| Field/jobs/visitas/agenda/atribuição/checklist/evidências            | Shell comum, criação em painel, detalhes e comandos existentes com boundary recuperável                                           | m6-field; suítes PostgreSQL existentes                                                                                                  |
| M7 ordens/operações/quantidades/retrabalho/compensações/entregas     | Navegação Textile para O/M/W; superfície de trabalho com trama sutil; todos os controles, saldos e páginas preservados            | m7-textile; ui-m11-integration: resposta perdida depois do commit, upload/revalidação e replay exato; capturas textile-320/390/768/1440 |
| M8 obrigações/origens/saldos/vencidas                                | Emissão explícita; origem e operação fixadas durante busca/paginação; erro conserva formulário, sucesso inicia nova emissão       | m8-receivables reforçado; capturas receivable-320/390/768/1440                                                                          |
| M9 recebimentos/alocações/comprovantes                               | Rotas reais, saldos exatos, busca/paginação intactas; recibos e recuperação privada existentes; repetição após transporte incerto | m9-manual-payments; ui-m11-integration: perda de resposta/replay de registro; capturas payment-320/390/768/1440                         |
| M10 ajustes/liberação/realocação/duplicata/cancelamento composto     | Formulários e variantes originais, correção distinguida de devolução, trilha preservada                                           | ambos cenários m10-corrections, goldens e concorrência existentes                                                                       |
| M11 reversão/retirada explícita/restauração específica/nova alocação | História e seleção originais; aviso de efeito já efetivado, sem disparo ao provedor; sem alocação automática                      | m11-payment-effects, goldens/concorrência existentes, detalhe financeiro responsivo                                                     |
| Permissões/tenancy/Storage                                           | Links financeiros apenas O/M; WORKER por atribuição; ações/handlers independentes; nenhum acesso browser ao banco                 | RLS real, m2/m3/m5/m6/m7/m8/m9 e ui-m11-integration O/M/W + ID de outro tenant                                                          |
| Acessibilidade/estados                                               | Carregamento/erro/acesso negado, teclado, Escape, foco contido/restaurado, reduced-motion e quatro larguras sem overflow          | ui-direction e ui-m11-integration; capturas reais e inspeção visual                                                                     |

## Inventário técnico

- Rotas: `/`, `/login`, `/organizations`, `/o/[slug]`, `settings`, `customers`
  e detalhe, `catalog`, `intake`, `quotes` e detalhe/PDF, `jobs` e detalhe,
  `calendar`, `orders` e detalhe/arquivos, `receivables` e detalhe, `payments`
  e detalhe/arquivos; `/q/[token]` e PDF. Callback Auth e runner interno mantidos.
- Actions nomeadas existentes em `src/app/actions`: Auth/organização, CRM,
  catálogo/intake/quotes, Field/Textile e finance/payments/corrections/effects.
  FormResult é apenas adapter de apresentação para o resultado das mesmas ações.
- Queries permanecem em `src/server/access`, `customers-sales`, `execution`
  e `finance`: assignedJobs/operations, productionBoard/orderProgress/balances,
  receivables/sourceContext/customerOutstanding, canonicalPayments/balances,
  allocations/receipts, correction/adjustment/reversal/restoration histories.
- Paginação preservada: ordens/atribuições 25, operações 50, quantidades e
  candidatos 100; financeiro/listas/alocações/comprovantes 25, ajustes/correções/
  reversões/restaurações/retiradas 50. Navegações locais continuam visíveis.
- Nenhuma query/command de domínio, schema, migration, dependência, grant,
  protocolo L-FIN ou ordenação efetiva/de registro foi modificado.

O resultado final dos comandos e os SHAs estão em `validation.md`. A presença
de uma linha nesta matriz não substitui o resultado efetivamente executado.
