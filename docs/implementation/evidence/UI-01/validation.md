# UI-01 — Oficina contemporânea: validação local

Branch: `codex/frontend-oficina`.
Base funcional: `1b31189` (M6.2); origem inicial `5004b86` (main/M3).
Plano canônico: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, v1.1-final,
SHA-256 LF `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Autorização: pedido do usuário em 17/10/2026 para direção própria, pesquisa,
implementação em outra branch/worktree e acompanhamento ao vivo.

## Mudança e fronteiras

Direção e fontes: [FRONTEND_DIRECTION.md](../../FRONTEND_DIRECTION.md).
Entrada editorial, exemplo interativo explicitamente ilustrativo, login,
escolha de equipe, shell responsivo, overview com queries existentes, criação
em painéis, status em português, checklist por linhas e preço em reais.
Detalhes e orçamento público recebem a mesma linguagem visual.

Nenhuma alteração em `src/server`, Server Actions, migrations, permissões,
versões de dependência ou lockfile. PDFs históricos/snapshots e comandos nomeados
permanecem intactos. Nenhum marco financeiro, analytics ou Textile foi ativado.
As contagens da overview indicam o limite de 25 registros quando aplicável;
clientes incluem arquivados explicitamente. WORKER não consulta CRM/intake.

## Ambiente reproduzível

Node 24.14.1; pnpm 11.19.0; Next 16.3.5; React 19.3.0;
Playwright 1.63.0; Vitest 5.0.0; Supabase CLI 2.117.0.
Provider descartável próprio: `jabotios-frontend-preview`, API loopback 56321,
PostgreSQL 17.6 loopback 56322. Os demais projetos/containers foram preservados.
As migrations existentes foram aplicadas pelo fixture M6 no provider próprio.
Assertions SQL usam administrador somente para inspeção das fixtures; as páginas
executam queries/commands com `app_user_runtime`, links públicos com
`app_public_runtime`, e o outbox com `app_system_runtime`.

Configuração e dados sintéticos ficam em `.env.local` e `.preview-provider/`,
ambos ignorados pelo Git. Nenhuma credencial está nesta evidência.
A conexão inicial sem chave pública foi substituída por configuração explícita
obtida do status do provider local; login foi confirmado também no navegador.

Preview com atualização ao vivo: 3210. Build de produção para validação: 3211.
`scripts/dev/local-preview.mjs` aceita `JABOTIOS_PREVIEW_PORT` e
`JABOTIOS_PREVIEW_DEV=1`; o default anterior de start/3100 continua válido.
`playwright.config.ts` aceita `JABOTIOS_E2E_PORT`, default 3100.

Compatibilidade verificada nas guias locais da versão fixada de Next:
`node_modules/next/dist/docs/01-app/01-getting-started/03-layouts-and-pages.md`,
`05-server-and-client-components.md`, `11-css.md` e `13-fonts.md`.
Fontes locais com licença OFL; sem fetch de fonte no browser/build.

## Verificações

- `pnpm install --frozen-lockfile --offline`: PASS sobre o lockfile M6.2.
- `pnpm lint`: PASS.
- `pnpm typecheck`: PASS, também incluído no build final.
- `pnpm test:unit`: 50/50 PASS, 13 arquivos.
- `pnpm build`: PASS; rotas privadas e públicas de capability continuam dinâmicas.
- `pnpm format:check` e `git diff --check`: PASS antes do fechamento.
- Browser de produção: resultado final registrado abaixo após a rodada integrada.

A rodada usa o CLI Playwright com os arquivos `foundation`, `m2-2-auth`,
`m3-3-flow`, `m5-manual`, `m5-public`, `m6-field` e `ui-direction`.
Variáveis: `JABOTIOS_E2E_PORT=3211`, `JABOTIOS_E2E_PRODUCTION=1`,
`JABOTIOS_E2E_PROVIDER_CONTAINER=supabase_db_jabotios-frontend-preview`.
URLs/chaves runtime são derivadas do status local do provider, com verificação
de loopback; `JABOTIOS_E2E_AUTH` fica ausente nas reexecuções para não resetar
os dados enquanto o usuário explora a prévia.

Casos UI específicos: tabs por teclado; 320/390/768/1440 sem overflow;
`prefers-reduced-motion`; foco contido e restaurado com Escape; criação real
pelo painel e fechamento após redirect; navegação mobile; WORKER sem acesso
comercial; preço zero, teto 9000000000000000 minor units e checklist persistidos
por command real; terceira casa decimal rejeitada antes do submit.

## Revisão e correções

Revisão independente somente leitura: nenhum novo P1/P2 após correções.
Atalho Field/Histórico do cliente e navegação de revisões preservados; sidebar
permite rolagem. Auditoria adicional do componente monetário confirmou 15 casos
lexicais e cinco roundtrips, sem substituir a evidência SQL/browser.

Os primeiros ensaios identificaram seletores legados ambíguos após introdução
dos painéis e tradução de status; foram corrigidos com escopo e rótulo atuais.
O teste de revogação agora aguarda a confirmação visível `Revogado` antes da
assertion SQL. Um command de orçamento terminou após o timeout local original;
a espera pontual passou a 30s. Nenhuma precondição de domínio foi enfraquecida.
O browser encontrou fuga de foco com Shift+Tab: corrigida por contenção explícita
sobre o diálogo nativo, além de Escape/restauração e bloqueio do scroll de fundo.

Um primeiro start do provider excedeu o health timeout de Storage; o segundo
start passou sem desabilitar verificações de saúde. Em dev, o ensaio público
observou cabeçalho de cache específico do framework; a validação de `no-store`
permaneceu obrigatória no build de produção e passou.

## Limites

Validação local do frontend sobre M6.2. Não equivale a deploy, teste de pooler
produtivo, PSP sandbox, Finance Gate ou Analytics Gate. O advisory herdado
M5-SEC-001 continua no ledger original; não houve upgrade oportunista.
Sem push, merge, deploy ou alteração de produção.

## Resultado final integrado

**16/16 Playwright PASS, 0 fail, 0 skip**, em uma única rodada contra o build
final de produção, porta 3211; duração 2,2 minutos. Inclui as regressões M2/M3,
M5 manual/público, M6 Field mobile e três casos UI novos. O teste de CRM prova
também OPEN→QUALIFIED no PostgreSQL; os rótulos visuais são Nova→Qualificada.
A revisão final de estados preserva também ANONYMIZED→Anonimizado.

Capturas finais desta rodada em `screenshots/`: landing desktop/mobile,
workspace desktop/mobile, criação mobile, Field worker mobile e orçamento
público mobile. Dados exclusivamente sintéticos das fixtures.

Implementação concluída; SHA de fechamento registrado no ledger após o commit.

Implementation SHA: `e9f980ef5e95246afa5f252f705e0c8951328f03`.
Final browser handoff: persistent production 3211 started independently of
Playwright; authenticated overview visibly confirmed. Dev 3210 also retained.
Final code diff excludes server commands, migrations, runtime grants and lockfile.
