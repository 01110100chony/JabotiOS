# FOREST — implementação e evidências

30/10/2026 · branch `codex/forest-intelligence` · base
`40b085079acf379ffcd9d9f01e2653d69bcad6c3`.
Plano: `docs/implementation/FOREST_INTELLIGENCE_PLAN.md` v1.0.
Código validado: `64bc01a75c346d0b6e52fcd0abd75791e5fe4847`.
O commit seguinte acrescenta evidência e fechamento documental.

## Diagnóstico e fronteira

A base local contém M14 e o copiloto COP-1–3, posterior à branch de referência
do prompt. O checkout estava limpo. As três cópias do plano principal têm a
mesma identidade LF `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Nenhuma alteração de outro worktree foi incorporada; credenciais locais do
copiloto foram preservadas em `.env.local`, ignorado pelo Git.

Foram encontrados tema claro único, cores literais em controles/estados,
abas com contraste inconsistente, abertura sem composição de marca e ícones
repetidos para Visão geral/Copiloto/Indicadores, Agenda/Recorrências e
Recebimentos/Conciliação. O copiloto efetivo está em `copilot-panel.tsx`;
suas actions, ferramentas e confirmação assinada já existiam.

Não há alterações em `src/server`, migrations, SQL, dependências, fórmulas,
queries ou contratos normativos. O histórico COP continua com seu fechamento
integral pendente; este trabalho não o reclassifica nem ativa produção.

## Decisões visuais e implementação

- Tokens semânticos para fundo, três superfícies, texto, bordas decorativas e de
  controles, navegação, foco, ação, sucesso, alerta, erro, sombra e textura. A
  auditoria distinguiu estados antes de substituir as cores operacionais.
- Escuro com fundo `#0b1512`, superfície `#14221b`, texto `#e7f0e9` e jade
  `#9ad5ac`; claro com papel esverdeado e superfícies marfim. Manrope local
  preservada; títulos mais leves, sem novas fontes ou dependências.
- Claro/Escuro/Sistema no topo, persistência em `jabotios:appearance`, bootstrap
  anterior à primeira pintura, atualização do sistema/entre abas e limpeza dos
  listeners. Controle só fica interativo após hidratação. Sem vínculo com sessão
  ou namespace de dados de tenant.
- Shell com ícones SVG próprios e distintos, faixa ativa discreta, navegação
  interna com rolagem e Sair visível. Abas continuam links; composição compacta,
  superfície selecionada e sublinhado preservam parâmetros e `aria-current`.
- `JabotiAsciiScene`: jaboti autoral com casco/placas, cabeça, patas e cauda,
  136 camadas/linhas de texto SVG. Estático no HTML e no mobile; em desktop,
  opacidade em 20 passos por 12s, pausa por viewport/visibilidade, reduced-motion
  e limpeza do observer. Sem Canvas, RAF, dependência gráfica ou texto funcional
  dentro da arte. Não se adicionou reação ao ponteiro para manter a cena discreta.
- Home com abertura compacta e atalhos com ícones; mesmas filas, fontes, ações,
  estados vazios e condições de role. Arte removida no mobile da home.
- Copiloto com abertura central, arte, composer e sugestões que preenchem/focam o
  campo sem enviar. Abertura desaparece com respostas; pending, erros, referências,
  traces e propostas permanecem. Provedores reais preservados; Decisions está em
  disclosure de laboratório. Nenhum modelo, modo ou recurso fictício foi criado.
- Refinamento compartilhado de listas, campos, dialogs, indicadores, calendário,
  Textile, finanças e configurações; cores destrutivas inline viraram token.

Fontes de inspiração consultadas: [DeepOcean](https://www.framer.com/marketplace/templates/deepocean/),
[Linear 2024](https://linear.app/now/how-we-redesigned-the-linear-ui) e
[Linear 2026](https://linear.app/now/behind-the-latest-design-refresh).
A extração direta da demonstração Framer falhou; a screenshot fornecida e a
página oficial do template fundamentaram a composição. A página indica licença
Limited, vinculada aos [Community Terms](https://www.framer.com/legal/community-terms).
Nenhum asset, fonte ou código do template foi importado; a representação é própria.

## Validação executada

Node24.14.1 · pnpm11.19.0 · Next16.3.5 · TypeScript6.0.3 · Playwright1.63.0.
Guias instalados Next `preventing-flash-before-hydration` e `use-client` consultados.

| Verificação                                       | Resultado                                               |
| ------------------------------------------------- | ------------------------------------------------------- |
| `pnpm format:check`                               | PASS                                                    |
| `pnpm lint`                                       | PASS                                                    |
| `pnpm typecheck`                                  | PASS                                                    |
| `pnpm test:unit -- --maxWorkers=1`                | 100/100 PASS, 22 arquivos; sem mudar timeout/assertions |
| `pnpm build`                                      | PASS no estado final do código                          |
| Playwright `forest-appearance.spec.ts`            | 5/5 PASS                                                |
| Playwright caso público de `ui-direction.spec.ts` | 1/1 PASS                                                |
| `node scripts/dev/inspect-forest.mjs`             | PASS, 26/26 pares de contraste e 24 capturas            |
| Revisão independente somente leitura              | PASS após correção da borda de controles clara          |
| `git diff --check`                                | PASS                                                    |

Os seis cenários de navegador provam: persistência e mudança de sistema sem
erros de hidratação; rota client e reload; ícones únicos por nome e desenho;
teclado/foco/Escape; menu mobile; todos os 13 módulos da navegação nos dois temas;
home/indicadores/clientes/dialog a 320/390/768/1440; abas preservando período;
arte estática/mobile/reduced-motion/pausa fora do viewport; sugestões sem inferência;
WORKER sem módulos gerenciais/copiloto e MANAGER sem configurações OWNER.
O exemplo público mantém teclado de tabs e reflow nas quatro larguras.

Execução dos testes somente de leitura de domínio, sem reseed/reset do provider:

```powershell
$env:JABOTIOS_E2E_PORT = '3300'
Remove-Item Env:JABOTIOS_E2E_AUTH -ErrorAction SilentlyContinue
node node_modules/@playwright/test/cli.js test tests/e2e/forest-appearance.spec.ts tests/e2e/ui-direction.spec.ts --grep 'FOREST|public product'
node scripts/dev/inspect-forest.mjs
```

O preview usa o provider sintético local existente EXP em65421/65422; a consulta
de identidade confirmou `app_user_runtime`, `rolsuper=false`, `rolbypassrls=false`.
Isso não revalida todas as políticas RLS ou goldens financeiros. Nenhum teste
de mutação de domínio foi executado nesse provider compartilhado.

Contraste medido em [contrast.json](contrast.json): texto/ação/estados ≥4,5;
controles/foco ≥3. Borda clara:3,30 sobre campo e3,04 sobre página; escura:3,37
sobre campo. Não é alegação de auditoria WCAG integral.

Performance em [performance.json](performance.json): duas janelas de4s no
Chromium, cena pausada versus animada; ambas registraram1ms de TaskDuration
arredondado e0ms de script/layout/style. Não se infere diferença causal abaixo
da resolução da amostra; GPU, consumo de energia e celular físico não foram medidos.

## Capturas

32 PNGs em `screenshots/`:4 antes,24 finais do script e4 dialogs. Antes somente
claro: o produto não possuía modo escuro. As capturas anteriores às alterações
principais já continham a inclusão inicial dos ícones/controle de tema no shell;
não são um checkout integralmente intocado da base.

| Estado          | Claro desktop                                            | Escuro desktop                                          | Escuro mobile                                         |
| --------------- | -------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------- |
| Home            | [1440](screenshots/after-home-light-1440.png)            | [1440](screenshots/after-home-dark-1440.png)            | [390](screenshots/after-home-dark-390.png)            |
| Copiloto        | [1440](screenshots/after-copilot-light-1440.png)         | [1440](screenshots/after-copilot-dark-1440.png)         | [390](screenshots/after-copilot-dark-390.png)         |
| Indicadores     | [1440](screenshots/after-analytics-light-1440.png)       | [1440](screenshots/after-analytics-dark-1440.png)       | [390](screenshots/after-analytics-dark-390.png)       |
| Métricas densas | [1440](screenshots/after-finance-metrics-light-1440.png) | [1440](screenshots/after-finance-metrics-dark-1440.png) | [390](screenshots/after-finance-metrics-dark-390.png) |
| Lista           | [1440](screenshots/after-customers-light-1440.png)       | [1440](screenshots/after-customers-dark-1440.png)       | [390](screenshots/after-customers-dark-390.png)       |
| Dialog          | [1440](screenshots/after-dialog-light-1440.png)          | [1440](screenshots/after-dialog-dark-1440.png)          | [390](screenshots/after-dialog-dark-390.png)          |
| Erro            | [1440](screenshots/after-error-light-1440.png)           | [1440](screenshots/after-error-dark-1440.png)           | [390](screenshots/after-error-dark-390.png)           |

O erro é a mensagem existente de `/login?error=invalid_credentials`, renderizada
em contexto sem sessão; não é prova de submissão inválida ao Auth.

## Tentativas e limitações

- Instalação offline falhou por pacote ausente no store; instalação normal com
  lockfile congelado concluiu, sem mudança de versão/lockfile.
- Build inicial compilou mas o sandbox recusou subprocesso TypeScript (EPERM).
  Execução autorizada fora dessa restrição passou.
- Suíte unitária paralela:99 PASS/1 timeout em PDF; repetição do arquivo enquanto
  build/provider disputavam recursos teve outros timeouts. Suíte completa final
  em um worker passou100/100, mantendo os limites originais.
- Provider exclusivo `jabotios-forest-d515`,64521/64522, falhou antes dos testes:
  `LegacyHealthCheckTimeoutError`, Storage unhealthy. Não houve reset de previews
  existentes nem reinício global de Docker. O browser foi validado somente em
  leitura de domínio no preview sintético; regressão com mutações em ambiente
  exclusivo e Storage permanecem indisponíveis neste trabalho.
- Primeira rodada browser também encontrou timeouts de Auth/DB durante carga;
  execuções isoladas finais passaram. Duas expectativas novas foram corrigidas:
  Escape em search não vazio primeiro limpa a busca, e analytics/settings usam
  cabeçalhos distintos de `.shell-header`. Nenhuma proteção foi enfraquecida.
- Captura inicial antes da hidratação gerou avisos de atributos de caret do
  Playwright. Capturas finais usam `caret:initial` e aguardam o controle hidratado.
- Não repetidos: chamadas LLM pagas, aprovação/criação de cliente por IA,
  goldens financeiros52/52, métricas44/44, Storage, pooler hospedado e testes
  físicos de celular. Não há mudança nessas implementações nem alegação de PASS.

## Acesso para análise

Preview persistente: `http://127.0.0.1:3300/o/equipe-unica`.
Usuário sintético: `one@example.test`; senha: `JabotiOS-test-2026`.
Copiloto: `/o/equipe-unica/copilot`. Aparência no canto superior direito.
Nenhum push, merge ou deploy; sem edição de produção.

## Manifesto e fechamento

`git show --stat 64bc01a` identifica os17 arquivos de implementação/plano/teste:
os componentes de marca/shell/copiloto, novos theme/bootstrap/ASCII, globals/forest,
root layout, home e três tokens de ação destrutiva em catálogo/demandas/cliente,
plano/ledger, teste browser e script de inspeção. Este fechamento acrescenta o
relatório,26 pares de contraste, medição de performance e32 PNGs.

FOREST-0–5 atendidos no escopo visual; limitações de integração acima preservadas.
Preview permanece ativo em3300. A revisão independente final não encontrou P1/P2.
