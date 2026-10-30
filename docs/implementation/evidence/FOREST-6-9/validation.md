# FOREST-6–9 — calendário e gráficos

30/10/2026 · branch `codex/forest-intelligence`.
Base limpa: `3c98431869a97d1729d8b5b4303d8c610ab4d625`.
Plano autorizado: `docs/implementation/FOREST_CALENDAR_CHARTS_PLAN.md` v1.0.
Código validado: `a3d55badf1ab65a33ced798b63efa05cd7c4774a`.
Manifesto exato: `git show --stat a3d55ba`. O commit seguinte só registra
evidências e fechamento documental.

## Resultado

- Frase do login: somente `.auth-story h2 em` usa agora o jade claro `#d7e6b2`
  sobre verde fixo `#173c31`. Paleta e restante do frontend preservados.
- Agenda: calendário mensal com mês anterior/seguinte, Hoje, consulta direta de
  dia, lista do dia e acesso aos registros de origem. Datas passadas funcionam;
  há opção explícita para incluir visitas canceladas.
- Fontes reais distintas: visitas agendadas/concluídas/não realizadas;
  prazos civis das ordens têxteis; datas efetivas das ocorrências materializadas
  de recorrência, inclusive convertidas/dispensadas. Não são geradas projeções.
  WORKER vê apenas visitas no escopo RLS; outras fontes ficam na gestão.
- Nova leitura `operationalCalendar` sob uma transação USER por consulta, role e
  timezone derivados no banco, joins com tenant composto e sem campo de custo.
  Civil boundaries em PostgreSQL; intervalo semiaberto e último dia sobreposto
  preservam visitas que atravessam a meia-noite e excluem o dia do fim exato.
- Mês e dia são consultas independentes. Cada fonte busca501 linhas e apresenta
  até500 com aviso explícito se houve truncamento. O dia continua consultável
  quando o mês excede o limite. Janela máxima45 dias; datas inválidas rejeitadas.
- Gráficos em HTML/CSS/SVG: barras com sinal, taxas circulares e distribuições
  por cliente/equipe/item quando disponíveis no DTO autorizado. Fluxo financeiro
  separado de saldos; vencido não é somado a seu saldo-pai. Coortes comerciais
  não viram funil. Perdas têxteis mantêm item/etapa/unidade; não há soma entre
  etapas ou unidades diferentes. Valores monetários ficam string/bigint; somente
  coordenadas limitadas de desenho viram Number. Null permanece “Sem base”.
- Enquadramento solicitado ao final: título, descrição e botão do estado vazio
  da home centralizados no mesmo eixo, com largura de leitura e espaçamento
  contidos; mudança restrita a `.attention-intro .empty-state`.

Nenhuma migration, policy, tabela, dependência, mutação, fórmula financeira ou
contrato métrico modificado. Os44 contratos continuam nas queries anteriores;
os gráficos só apresentam seus DTOs. Nenhuma chamada paga de IA ou deploy.

## Provas executadas

Node24.14.1, pnpm11.19.0, Next16.3.5, TypeScript6.0.3, Playwright1.63.0.
Guias instalados Next Server/Client Components e `use-client` consultados.
Banco exclusivo: projeto Compose `jabotios-forest-flow-d515`, porta54425,
PostgreSQL18.6, replay das63 migrations existentes. Leituras testadas com
`app_user_runtime`, sem owner/superuser/BYPASSRLS; fixtures administrativas
somente no banco descartável. Não foi resetado o provider do preview.

| Comando / verificação                                              | Resultado                                                                                |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `pnpm format:check`                                                | PASS                                                                                     |
| `pnpm lint`                                                        | PASS                                                                                     |
| `pnpm typecheck`                                                   | PASS                                                                                     |
| `pnpm build`                                                       | PASS no código final                                                                     |
| `pnpm test:unit -- --maxWorkers=1`                                 | 104/104 PASS;4 casos finais de datas/gráficos repetidos após os últimos ajustes,4/4 PASS |
| `pnpm test:rls -- tests/rls/calendar-query.test.ts`                | 5/5 PASS no PostgreSQL exclusivo                                                         |
| Playwright `calendar-charts.spec.ts` + `forest-appearance.spec.ts` | 8/8 PASS                                                                                 |
| Revisão independente somente leitura                               | PASS após correção da identificação de item/etapa no MC039                               |
| `git diff --check`                                                 | PASS                                                                                     |

SQL real: A/B e organização adulterada; OWNER/MANAGER/WORKER; apenas visita
atribuída para WORKER; títulos sem dados financeiros; suspensão de membership;
pool reutilizado sem contexto residual; datas passadas; cancelamento opt-in;
dia histórico com meia-noite inexistente no horário de verão brasileiro
(04/11/2018); rejeição de data inválida/janela excessiva;501 registros do mês
e consulta independente do dia posterior que não coube na exibição mensal.

Unidades: ano bissexto, virada de mês/ano, parâmetros repetidos/não textuais,
limite semiaberto, minor units acima da precisão de Number, negativos/zero/null,
separação de fluxo/saldo e unidades, mesmo item com perdas em duas etapas,
identificadores acessíveis para unidades com espaços.

Browser real: cor da frase em Light/Dark; navegação mensal e seleção do dia;
data histórica com DST; flag de cancelados; valor de recebido idêntico no gráfico
e no card; taxa de coorte; enquadramento medido pela posição do parágrafo;
WORKER sem finanças/fontes de gestão. Regressão dos temas, navegação, módulos,
dialogs, menu mobile, teclado, reduced-motion, copiloto sem inferência e perfis
também passou. Reflow sem overflow a320/390/768/1440 nos dois temas.

Browser usa o preview sintético existente em3300/provider EXP apenas em leitura
de domínio, sem reset/reseed ou alterações de trabalho. Mutações de fixtures e
provas SQL ocorreram exclusivamente em54425. Não é prova de Auth/Storage
totalmente isolados ou de pooler hospedado.

## Reprodução

```powershell
$env:JABOTIOS_TEST_COMPOSE_PROJECT = 'jabotios-forest-flow-d515'
$env:JABOTIOS_TEST_PG_PORT = '54425'
node scripts/db/reset-test-db.mjs
node scripts/db/migrate-test-db.mjs
pnpm test:rls -- tests/rls/calendar-query.test.ts

$env:JABOTIOS_E2E_PORT = '3300'
Remove-Item Env:JABOTIOS_E2E_AUTH -ErrorAction SilentlyContinue
node node_modules/@playwright/test/cli.js test tests/e2e/calendar-charts.spec.ts tests/e2e/forest-appearance.spec.ts
```

O reset acima só deve usar o projeto exclusivo nomeado. O preview3300 permanece
com seu provider original. Não se executa globalSetup/reseed no browser de leitura.

## Capturas

12 PNGs em `screenshots/`; os testes também verificaram320/768 sem ampliar
a coleção de imagens. Dados mostrados vêm do ambiente sintético, sem preencher
o calendário com compromissos fictícios para a captura.

- [Frase clara, Light](screenshots/login-light-1440.png) · [Dark](screenshots/login-dark-1440.png)
- [Agenda Light desktop](screenshots/calendar-light-1440.png) · [Dark desktop](screenshots/calendar-dark-1440.png) · [Dark mobile](screenshots/calendar-dark-390.png)
- [Gráficos Light desktop](screenshots/finance-charts-light-1440.png) · [Dark desktop](screenshots/finance-charts-dark-1440.png) · [Dark mobile](screenshots/finance-charts-dark-390.png)
- [Taxa da coorte](screenshots/commercial-rate-dark-1440.png)
- [Enquadramento da home](screenshots/home-framing-dark-1440.png)

## Limites e correções

- Histórico significa registros atuais nas datas consultadas. Reagendamento
  aparece na janela atual; janelas antigas permanecem na auditoria, não são
  reconstruídas como agenda “tal como era”. Serviços sem visita não recebem uma
  data inventada; prazos têxteis não são agendamento de operação/capacidade.
- A data civil da recorrência conserva seu fuso registrado, exibido na lista;
  não se converte uma ocorrência civil em horário fictício de visita.
- Gráficos descrevem o período/corte existentes. Não há buckets temporais no
  DTO, portanto não se inventaram curvas de evolução nem valores intermediários.
  Alguns indicadores compostos permanecem melhor representados por sua composição.
- A primeira execução SQL teve3 PASS/1 falha por import incorreto do comando de
  cancelamento na fixture; corrigido para `field-lifecycle`, sem mudar o comando.
  Rodadas finais5/5 PASS. Revisão identificou perda de contexto item/etapa no
  rótulo do MC039; corrigida e coberta por teste. Unidades com espaços são
  codificadas nos IDs para manter `aria-labelledby` válido.
- Não repetidos:52 goldens financeiros/44 métricos integrais, Storage, IA paga,
  mutações por navegador e celular físico. Não há alegação de PASS nesses gates.
- Sem push, merge, deploy ou alteração de produção. Commits locais e SHA final
  registrados no ledger/fechamento. Preview mantido em3300 com o mesmo login.
- Após as provas, somente o projeto descartável `jabotios-forest-flow-d515`
  foi encerrado e seus volumes removidos. O provider do preview foi preservado.
