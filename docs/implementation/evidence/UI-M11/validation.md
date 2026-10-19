# UI-M11 — validação integrada Oficina contemporânea

Status: PASS. Autorização explícita do usuário em 2026-10-18.
Branch `codex/oficina-m11-integration`, checkout 7b22; base funcional
`a9344c42abffdc9dbdeb9dcfe873a460826f4993`. Checkouts 82d4 e
frontend-direction e previews/providers existentes preservados.
Plano delimitado: ../../UI_M11_INTEGRATION_PLAN.md; cobertura: coverage.md.
Plano principal v1.1-final/hash canônico LF
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Oito hashes normativos conferidos, sem alterações.

## Integração e decisões

- Port seletivo por três vias do diff visual M6.2→493cc90, preservando M11.
  Conflitos somente overview e assertion de callback Auth; comportamento atual
  preservado. Ledger atual não substituído pelo ledger de UI-01.
- IMPLEMENTATION_DECISION-UI-001: shell Oficina incorpora Textile para todos
  e financeiro apenas O/M; atalhos descritivos usam rotas reais, sem novos KPIs.
  Novos módulos estendem tokens, tipografia local, trama e acentos aprovados.
- IMPLEMENTATION_DECISION-UI-002: adapter app-only FormResult converte resultados
  das mesmas ações nomeadas em estado recuperável. Cada action conserva sua
  validação de origem, sessão, organização, role e comando. Redirects Auth continuam
  sendo redirects reais; `unstable_rethrow` preserva controle do framework.
  Sem interpretação financeira ou alteração de `src/server`/banco.
- Erros conhecidos conservam valores/operação. Resultados de transporte incertos
  conservam o FormData exato, bloqueiam edição e permitem replay da mesma operação,
  mesmo depois de revalidação atualizar versões. Sucesso confirmado renova chave,
  limpa o formulário e fecha o painel. M9–M11 mantêm seus action states originais
  com proteção de transporte equivalente. Aceite público mantém token no servidor.
- IMPLEMENTATION_DECISION-UI-003: harness PostgreSQL parametriza somente projeto,
  porta e URLs locais dos testes. Necessário para não resetar o54331 existente.
  Todas as assertions, papéis e prefixos históricos permanecem inalterados.

## Ambiente

Node24.14.1/pnpm11.19.0/Next16.3.5/React19.3.0/TS6.0.3/Vitest5.0.0/
Playwright1.63.0/SupabaseCLI2.117.0. Compatibilidade verificada nas guias locais
de Next layouts/server-client/CSS/fonts e APIs de navigation, headers,
revalidatePath e Native History API. Pinagem usa replaceState(null, ...),
mantendo canonicalUrl do roteador sincronizado sem recarregar a página.
Instalação frozen-lockfile, nenhuma mudança de dependência/lockfile.

DOCKER_CONTEXT=default. PostgreSQL18.6 próprio: projeto jabotios-ui-m11-test,
54341, volume próprio, JABOTIOS_TEST_COMPOSE_PROJECT e JABOTIOS_TEST_PG_PORT.
DB/RLS/concurrency/goldens executados sequencialmente; runtime roles reais
app_user_runtime/app_public_runtime/app_system_runtime, separados do migrator.
42 migrations/42 app tables esperadas da base M11; nenhuma migration adicionada.

Preview próprio: TEMP/jabotios-ui-m11-e2e-7b22, API62321/DB62322, app3221.
Após o usuário começar a análise, esse provider deixou de receber resets.
Regressão final separada: TEMP/jabotios-ui-m11-regression-7b22,
API63321/DB63322/shadow63320, app3220; JABOTIOS_TEST_SUPABASE_WORKDIR,
JABOTIOS_E2E_PRODUCTION=1 e JABOTIOS_KEEP_TEST_SUPABASE=1. Somente o
provider de regressão recebe os resets das fixtures finais.
Os containers54331,55321/55322,56321/56322 e advocacia foram preservados.
Dados e contas exclusivamente sintéticos. Nenhuma credencial de produção usada.

## Execução e reparos

Primeira regressão: unit54/DB55/RLS82 PASS. Concorrência129/132, três falhas
derivadas do timeout20s de um teste M4 com oito retries e muitos subprocessos
Docker. Reexecução em banco próprio vazio usa CLI --testTimeout=60000; nenhum
limite de domínio, lease, retry ou assertion foi alterado.

Primeiro browser23:20 PASS, três falhas. Assertion Textile esperava erro na URL;
agora exige o mesmo impedimento com mensagem inline. Corrida push+refresh no
boundary removia a confirmação M8; removido refresh concorrente, mantendo
revalidação server-side e navegação ao resultado confirmado.
Rodada dirigida seguinte confirmou recuperação no catálogo; expôs dois seletores
novos relativos incorretos e logout mobile com menu fechado, corrigidos somente
para alcançar os controles atuais. Validação final registrada abaixo.

## Resultados finais

| Verificação                    | Resultado observado                                         |
| ------------------------------ | ----------------------------------------------------------- |
| Unit                           | 54/54 PASS, reexecução após adapters                        |
| PostgreSQL DB                  | 55/55 PASS, replay vazio e upgrades históricos              |
| RLS                            | 82/82 PASS, papéis runtime reais                            |
| Concorrência                   | 132/132 PASS, banco próprio vazio, timeout de harness60s    |
| Goldens aplicáveis M8–M11      | 38/38 PASS                                                  |
| db:check                       | PASS, PG18.6,42 migrations/42 app tables/0 public relations |
| Formatter/lint/typecheck/build | PASS, inclusive build e tipos após acabamento final         |
| Browser                        | 25/25 PASS; repetições dirigidas11/11,2/2 e reflow1/1 PASS  |

O browser também identificou encerramento de navegação depois de remoção do
form pela revalidação (corrigido com redirect servidor entre páginas), perda do
nome acessível de Agendar visita (aria propagada pelo boundary), e navegação
duplicada na pinagem manual (substituída por Native History API). Rótulo sem
saldo não alega que um principal revertido está totalmente alocado. Assertions
de mensagem e SQL foram mantidas; seletores usam a região de aplicação para
não confundir o announcer vazio do framework. Espera padrão de UI assíncrona15s
acomoda actions reais; não modifica os limites/regras/assertions de domínio.

Correção em lote Textile deixou de depender de remount por versão: conserva
seleção e identidade após erro/revalidação e fecha o disclosure explicitamente
somente após sucesso confirmado. Seleção bloqueada durante o refresh impede
usar candidatos antigos na correção seguinte; transporte incerto conserva o
payload original, inclusive versões. Revisão independente somente leitura PASS.
O teste de resposta perdida encaminha o POST
real ao servidor e confirma o fato por SQL antes de interromper a resposta;
nenhum resultado de domínio é simulado.

Rodada completa de 25 casos aprovada em 12 minutos. Acabamento posterior,
limitado à apresentação: cliente/origem/vencimento com campos já retornados
por receivableBalance, link para cliente pagador, históricos vazios explícitos,
espaço entre comandos Textile e foco que ignora controles desabilitados pelo
fieldset. Novo build de produção PASS; os 11 cenários afetados passaram em6,1min.
Inspeção em320px levou a separar a referência longa do título da obrigação e
espaçar o início do histórico M11. Build/lint/typecheck PASS; os dois testes
UI-M11 passaram novamente (1,5min) com as capturas finais. Reflow/foco passou
novamente1/1 (1,2min) após a captura da visão geral também esperar o main e
explicitar a fixture Textile habilitada. Inspeção visual das imagens finais em
320/390/768/1440 PASS; índice em screenshots/README.md,25 PNGs reais.
As capturas esperam o main com dados reais, não o placeholder de loading.
Negação entre tenants agora também espera a tela404 efetiva.

Conferência de preservação: 82d4 permanece no commit a9344c4. Foi observado
nesse checkout um diff somente no next-env.d.ts gerado (imports .next/dev/types,
mtime local20:59:32), conservado sem edição/reversão. O checkout de integração
é7b22; nenhum arquivo normativo, src/server, migration ou dependência mudou.

## Comandos reproduzíveis

Instalação `pnpm install --frozen-lockfile`; `pnpm format:check`, `pnpm lint`,
`pnpm typecheck`, `pnpm build`, `pnpm test:unit` e `git diff --check`.

Com DOCKER_CONTEXT=default, JABOTIOS_TEST_COMPOSE_PROJECT=jabotios-ui-m11-test
e JABOTIOS_TEST_PG_PORT=54341: `pnpm db:reset:test`, `pnpm db:migrate:test`,
`pnpm test:db`, `pnpm test:rls`, reset/migrate próprios para a repetição limpa,
`pnpm test:concurrency --testTimeout=60000`, `pnpm test:golden`, `pnpm db:check`.
Suítes PostgreSQL em sequência, sem concorrência entre os runners.

Com JABOTIOS_TEST_SUPABASE_WORKDIR apontando para o diretório de regressão
acima, JABOTIOS_E2E_PORT=3220, JABOTIOS_E2E_PRODUCTION=1 e
JABOTIOS_KEEP_TEST_SUPABASE=1: `pnpm test:e2e`. O runner aplica as mesmas
42 migrations e usa Auth/Storage reais locais. Os 20 casos históricos foram
mantidos; três casos UI-01 e dois UI-M11 ampliam a regressão para 25 casos.

Preview: `node scripts/dev/local-preview.mjs`, com workdir do provider62321,
JABOTIOS_PREVIEW_PORT=3221 e JABOTIOS_PREVIEW_DEV=1. Processo oculto persistente,
sem reset/provisionamento pelo script. Contas e dados exclusivamente sintéticos.

Provider de regressão63321/63322 e PostgreSQL de teste54341 encerrados após a
validação. Preview3221/provider62321 mantidos; ambientes preexistentes preservados.

Total386 casos distintos aplicáveis PASS. Repetições não entram novamente na
soma: unit54 + DB55 + RLS82 + concorrência132 + goldens38 + browser25.
Código validado: `eccd78fa43178d707f1aa6c479612bb35916c4f7`.
Plano/ledger inicial: `395c826`. Fechamento posterior somente documental.

## Limites

Integração local até M11. M12, Finance Gate52/52, analytics44/44, PSP sandbox,
pooler hospedado, release e inherited M5-SEC-001 continuam fora desta etapa.
Sem push, merge em main, tag, deploy, produção ou efeito externo financeiro.
