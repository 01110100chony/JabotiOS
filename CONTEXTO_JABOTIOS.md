# CONTEXTO_JABOTIOS

**Atualizado em:** 2026-11-20

**Raiz observada:** C:\projetos2026\JabotiOS

**Finalidade:** transferência de contexto para uma nova conta do ChatGPT/Codex

**Escopo desta atualização:** documentação somente. Nenhum código, configuração, branch ou worktree foi alterado.

## 1. Identidade e visão do projeto

- **Nome oficial:** jabotiOS. O README usa “JabotiOS”; ambos são aliases do mesmo projeto.
- **Categoria:** SaaS B2B vertical, multi-tenant, brasileiro, mobile-first, com PWA instalável.
- **Público:** pequenas equipes de prestação de serviços em campo e pequenas operações têxteis de serviço/produção.
- **Estágio observado:** produto local demonstrável com os milestones M0–M14 e o plano local EXP concluídos segundo os ledgers e evidências; hardening foi integrado no PR #1; homologação Cloud está em andamento, com código não commitado e sem aceite hospedado verificado. Não há aprovação de lançamento comercial ou corte de produção.

O problema central é ajudar equipes pequenas a acompanhar clientes, pedidos de serviço, orçamentos, trabalho, evidências, cobranças, retornos e recorrências sem precisar operar uma suíte ERP. O fluxo de domínio compartilhado é:

cliente → solicitação → orçamento/revisão → aceite → execução Field (serviço/visitas) ou Textile (ordem/operações/eventos de quantidade) → recebível → pagamento/alocação → recorrência → análises.

O objetivo final é uma aplicação única, segura por organização, que conduza esses fluxos com histórico verificável e funcione como piloto hospedado depois dos gates de infraestrutura e release.

### Escopo esperado

- CRM operacional, catálogo, solicitações, orçamentos e aceite público por capability.
- Execução Field em jobs e visitas, com equipe, checklist, materiais, evidências, conclusão e retornos.
- Execução Textile em ordens, operações sequenciais, eventos de quantidade, perdas, retrabalho e entrega.
- Recebíveis e fatos financeiros operacionais, alocação, reversão, restauração, correção, reconciliação e recorrência.
- Inbox/outbox PostgreSQL, processamento com claims/leases e integrações privadas.
- Métricas contratuais derivadas do PostgreSQL sob os mesmos limites de autorização.
- Interface responsiva; um piloto local de copiloto de IA está ativado por emenda estreita.

### Fora de escopo ou ainda bloqueado

Não transformar o produto em ERP/contabilidade, PCP/MRP/WMS, marketplace, fintech, app nativo, arquitetura de microserviços ou produto AI-first. Não adicionar estoque, BOM, lotes, capacidade, contas a pagar completas, caixa líquido, NFS-e, broker/Redis, warehouse, offline sync complexo ou outros itens diferidos/rejeitados sem amendment explícito.

IA hospedada/comercial, WhatsApp, efeitos financeiros automatizados e produção permanecem bloqueados. O piloto de IA aprovado é local, de leitura e proposta revisável; o modelo não grava diretamente no domínio.

## 2. Contratos e decisões fundamentais

Use a hierarquia de fontes de AGENTS.md. Os contratos congelados continuam definindo semântica e segurança; o código e os testes são evidência de implementação, não autoridade para mudar os contratos.

- Aplicação modular em TypeScript, monólito Next.js App Router, PostgreSQL como única fonte transacional; Supabase PostgreSQL/Auth/Storage e Vercel são os defaults de implementação.
- Migrações SQL versionadas, forward-only. Credenciais de migração separadas dos papéis runtime; RLS habilitado e forçado conforme contrato.
- Banco compartilhado, organização obrigatória, FKs compostas tenant-safe e contexto local da transação no mesmo handle. Sem contexto válido, acesso falha fechado.
- Três papéis V1: OWNER, MANAGER e WORKER. Três modos de autoridade: USER, PUBLIC_CAPABILITY e SYSTEM.
- Browser é interface; mutações passam pelo BFF e commands nomeados. Cada Server Action e Route Handler autoriza a própria requisição.
- Field usa job → visitas; Textile usa production_order → operações → eventos de quantidade. Histórico é append-only; correções criam fatos compensatórios.
- Financeiro separa principal confirmado, tentativa, pagamento canônico, alocação, reversão, restauração, correção e ajuste. Dinheiro usa unidades menores inteiras/decimal string ou bigint, sem ponto flutuante.
- Eventos de inbox/outbox são pelo menos uma vez; idempotência local e reconciliação protegem efeitos externos. Não há promessa de exactly-once entre redes.
- Quote aceita a revisão exata apresentada; séries/revisões e conversão para execução permanecem únicas e concorrentes de forma segura.
- Métricas respeitam grão, datas civis/fuso, cutoff, correções e denominadores dos contratos. Evitar multiplicação N:N antes de somar dinheiro, trabalho ou quantidade.
- Storage é privado e tem políticas independentes; path sozinho não autoriza. Bytes READY são selados.

Baseline normativo depois da errata: 50 entidades persistentes, 50 tabelas propostas, 20 famílias RLS primárias, 52 goldens financeiros e 44 contratos métricos. O repositório contém 63 migrações SQL nesta revisão. Os ledgers de M14/EXP documentam 50/50 tabelas, 52/52 goldens e 44/44 métricas em validação local.

### Emenda do copiloto

AMENDMENT_AI_PILOT_v1.md, aprovada em 2026-10-29, ativa somente um piloto local. O copiloto usa ferramentas allowlist e consultas autorizadas; a criação de cliente é apenas proposta transitória, com confirmação humana e o comando existente. Sem nova tabela, entidade ou migração. Sem memória persistente de conversa, WhatsApp, escrita autônoma, produção ou mutações financeiras/têxteis. A promoção hospedada exige nova amendment e análise de consentimento/transferência, retenção, quotas duráveis, observabilidade e aprovação humana.

### Identidades dos documentos

Os hashes abaixo foram conferidos com normalização CRLF→LF em 2026-11-20. O plano principal e suas três cópias coincidem.

| Documento | SHA-256 LF observado |
|---|---|
| ARCHITECTURE_FREEZE_v1.md | f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3 |
| 02_DOMAIN_DATA_MODEL_DETAILED.md | f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e |
| 03_DATABASE_SCHEMA_AND_RLS.md | c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b |
| 04_FINANCIAL_INVARIANTS_AND_GOLDENS.md | b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4 |
| 05_ANALYTICS_METRICS_CONTRACT.md | 74b5cc212a768a8936bed9b9e95ee70e2a99c3e0408b3071c62ab192fc6300a4 |
| Plano 06_IMPLEMENTATION_PLAN.md v1.1-final | 6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d |
| CONTRACT_ERRATA_03_04_v1.md | 4d01c11639985d66f031bd1a72721314c601c0c220aedae1e5eac549595dacd7 |
| AMENDMENT_AI_PILOT_v1.md | 42704c5b19c6ddaaf9897f6d848fae881b4540589f08dd1e17f77ddec2c5ef6ff |
| POST_FREEZE_CONTRACT_VALIDATION.md atual | 285e6a843729c9246ac1658ce2b96708407a013921a8490a2457b7d0c4e78ec0 |

**Lacuna de identidade a reconciliar antes de implementação normativa:** AGENTS.md ainda lista o hash histórico 1ea6c39c49c07381301a96f7bdd9e49ecb3b6e0e7a0b75bb283a834b7787baf2 para POST_FREEZE_CONTRACT_VALIDATION.md. O arquivo atual declara no próprio texto que incorporou AMENDMENT_AI_PILOT_v1.md e que os hashes-base são históricos; o ledger Cloud também explica a atualização. As contagens contratuais continuam iguais. Preserve essa explicação e reconcilie AGENTS.md/resumo pós-Freeze em uma tarefa autorizada antes de usar o hash como gate de implementação. Nenhum conflito semântico novo foi identificado nesta tarefa documental.

## 3. Histórico acessível e decisões

O histórico abaixo foi reconstruído dos ledgers, evidências e conversas Codex ainda visíveis nesta instalação. Não é um arquivo completo da conta anterior.

| Período | Evidência/decisão |
|---|---|
| 2026-09-14 a 2026-09-15 | Plano V1.1-final aprovado. Usuário autorizou M0; M0.1–M0.3 foram registrados como PASS, criando toolchain, harness PostgreSQL, testes e CI sem implementar domínio. |
| 2026-09-15 a 2026-09-17 | M1.1–M1.3 foram registrados como PASS em branch/worktree próprios: papéis, tenancy/RLS, contexto transacional, bootstrap da organização, audit/receipt e idempotência. |
| 2026-09-17 a 2026-09-25 | M2 e M3 foram concluídos em linhas próprias. Worktrees Orca ainda preservam commits dessas linhas. |
| 2026-10-16 a 2026-10-20 | M4–M14 avançaram a implementação do fluxo: outbox, quotes/capabilities, arquivos, Field, Textile, finanças, correções/reversões, provider-neutral inbox/reconciliação, recorrência e analytics. Os ledgers registram os gates por milestone; não inferir que cada commit histórico foi validado no HEAD atual. |
| 2026-10-18 | UI-M11 “Oficina contemporânea” foi integrado até Field, Textile e finanças. O ledger registra 386 casos aplicáveis e validação visual mobile/desktop na revisão própria. |
| 2026-10-26 a 2026-10-29 | Usuário autorizou o piloto local de experiência EXP e depois o copiloto. EXP-00–07 terminou com 578 casos locais distintos PASS segundo CONTINUATION.md; o escopo inclui home acionável, histórico/contexto de cliente, quantidades têxteis e PDF Field v2, sem PDF Textile nem novo fluxo financeiro. A evidência é local/sintética. |
| 2026-10-28 a 2026-10-29 | Hardening de segurança encontrou e corrigiu falhas delimitadas de Auth/cookies, pool, PDF e identidade de eventos financeiros, além de CI. O ledger da branch SEC registra 627 casos locais PASS. O resultado, por si só, não aprovou produção. |
| 2026-10-29 | A emenda AI-001 aprovou LLM no servidor local, ferramentas de leitura e proposta de cliente com confirmação humana. Gemini foi interrompido conforme direção registrada; Decisions é um seletor tipado, sem simular function calling. |
| 2026-10-30 | Forest Intelligence e FOREST-6–9 registraram direção visual, tema, home, copiloto, contraste localizado, calendário e gráficos. Persistem como referência visual dentro dos fluxos de domínio existentes. |
| 2026-11-17 | SEC foi integrada à linha do PR #1. A branch VIS foi revisada, mas não incorporada: a análise identificou regressões potenciais na home, shell, conversão de solicitações e memória de cliente. Não mesclar codex/vis-pilot automaticamente. |
| 2026-11-17 | Conversa acessível “Investigar PR #1 e falhas da CI” informou 8/8 checks aprovados após correções do helper LAN, condição de teste do copiloto em produção, fixture global da inbox e guarda de TypeScript. O tracking local origin/main aponta o merge commit 42b287c3080a05da6be0b55348ac32386b99bbeb para PR #1. |
| 2026-11-18 | O usuário autorizou correções locais de tema/conexão e preparação de homologação Cloud sintética. Um projeto Supabase chamado jabotios-hml-20261118 foi criado na organização jabotios. Como não havia São Paulo disponível, o usuário aceitou a região Americas (o ledger Cloud identifica a alocação como us-west-2). Sem dados reais, corte de produção ou recurso pago. |
| 2026-11-18 a 2026-11-20 | A branch cloud-stabilization começou mudanças locais para o aviso de script React e timeouts PostgreSQL, além de uma ferramenta de migração hospedada. O usuário pediu para tentar a redefinição do limite de uso e, se indisponível, reter o contexto e pausar. O trabalho permanece incompleto no worktree. |

### Decisões confirmadas versus preferências e hipóteses

- **Confirmadas por AGENTS/contratos:** manter monólito, PostgreSQL/RLS, fluxo de comandos nomeados, Field e Textile separados, fatos financeiros imutáveis, três papéis/modos e limites de IA descritos acima.
- **Confirmadas pelo usuário:** executar o plano Cloud para homologação com dados sintéticos; usar a região Americas disponível; preservar worktrees e contexto; não prosseguir para produção, custo pago ou efeitos irreversíveis sem o gate correspondente. Em conversa visual, pediu manter a paleta verde, evitar ícones repetidos e usar referências de interface como inspiração.
- **Preferência permanente registrada em conversa acessível:** não usar subagentes salvo necessidade explícita. A tarefa atual foi feita sem subagentes.
- **Hipóteses diagnósticas, ainda não comprovadas:** os timeouts de conexão podem decorrer de concorrência no pool, consultas por visita, lentidão/bloqueio ou ambiente local limitado. O histórico mostrou pool de 10 conexões, timeout de 5 s e consulta de equipes por visita; não demonstrou vazamento nem OOM. Medir antes de atribuir causa.
- **Proposta antiga, não aprovação atual:** implantação Vercel aparece como caminho no plano Cloud, condicionada a acesso/custo e sem alias de produção. Confirmar configuração e permissões no worktree antes de afirmar que existe.

## 4. Estado real encontrado em 2026-11-20

### Linha principal e integração

- O checkout raiz está em **codex/worktree-d515-snapshot**, HEAD **1fff7ad7d57815a9be2d41f53b0af2198c4e9da3**. Ele não está no branch local main.
- O ref local main está antigo em **5004b86dec2e**. O tracking ref **origin/main** está em **42b287c3080a05da6be0b55348ac32386b99bbeb**, merge de PR #1 em 2026-11-17. O HEAD 1fff7ad é ancestral desse merge; o merge commit é um commit à frente do HEAD da branch no cálculo local.
- O conector GitHub falhou ao iniciar durante esta tarefa. O status remoto foi inferido apenas pelo tracking ref já existente e conversa acessível, não foi atualizado ao vivo.
- A anotação de integração no IMPLEMENTATION_STATUS.md raiz ainda está como INT-20261117 IN_PROGRESS. BRANCH_INTEGRATION_REVIEW_20261117.md também está modificada e contém texto dizendo que o PR continuaria aberto. Isso diverge do tracking ref origin/main e da conversa posterior que registrou o merge. **Não sobrescrever essa alteração local.** Confirme a situação online e depois concilie o ledger/review em trabalho próprio.
- Estado inicial de git status no checkout raiz: somente docs/audits/BRANCH_INTEGRATION_REVIEW_20261117.md estava modificado. Esta nova documentação de contexto é a única criação deste turno.

### Produto, piloto e validação

- IMPLEMENTATION_STATUS.md registra M0–M14, o piloto FOREST e EXP-00–07 como concluídos em suas revisões. M14 tem evidência própria de 523 casos e gates 50/50, FG-001–052 e MC-001–044; EXP-07 depois registra 578 casos selecionados distintos, 63 migrações, 50 tabelas, 52 goldens e 44 métricas. Essas são validações locais/sintéticas nas SHAs e ambientes descritos nos arquivos de evidência.
- SEC registra 627 casos locais distintos PASS em seu branch. PR #1 integrou mudanças de SEC e correções de CI. A branch visual codex/vis-pilot permanece separada e a review diz que o merge direto regrediria fluxos posteriores.
- Não há evidência de teste hospedado completo, deploy Vercel ou aprovação de piloto comercial. M15/M16/M17/release permanecem gates futuros/não ativados nesta linha.
- Nenhum teste foi executado durante a criação deste documento; apenas inspeção read-only, hashes, status e versões de ferramentas.

### Homologação Cloud: linha ativa e incompleta

Worktree: C:\Users\garot\.codex\worktrees\8f21\JabotiOS, branch codex/cloud-stabilization, base **42b287c** igual ao origin/main observado. O plano CLOUD_STABILIZATION_PLAN.md v1.0 tem SHA-256 LF **1e68acef75bbff947a91da81efbf14418c10a1161bcd83f11d5ba59349fbc45e**.

Há mudanças locais não commitadas em:

- IMPLEMENTATION_STATUS.md e package.json;
- src/app/layout.tsx;
- src/app/o/[slug]/jobs/[jobId]/page.tsx;
- src/server/db/pool.ts e src/server/db/transaction-context.ts;
- src/server/execution/field-queries.ts;
- tests/e2e/forest-appearance.spec.ts e tests/unit/security-hardening.test.ts;
- arquivo não rastreado docs/implementation/CLOUD_STABILIZATION_PLAN.md;
- arquivo não rastreado scripts/db/cloud/202611180000_hosted_role_bootstrap.sql;
- arquivo não rastreado scripts/db/migrate-hosted-hml.mjs.

O diff observado implementa tentativas para: carregar o bootstrap de tema com next/script; dividir leituras da página de job e buscar equipes das visitas em lote; reduzir cada pool a uma conexão por instância Vercel; registrar tempos/pressão do pool sem SQL, tenant, usuário ou erro bruto; e adicionar testes focados. O pacote inclui o script db:migrate:hml. **Essas mudanças não foram testadas nesta tarefa e não devem ser tratadas como correções aprovadas.**

O ledger Cloud ainda chama CLOUD-00 de passo ativo, embora os arquivos de implementação acima já estejam alterados. Antes de continuar, sincronize o ledger com o trabalho real e registre o SHA do plano. O ledger afirma que nenhuma migration foi aplicada, deploy feito ou dado de produção alterado; os arquivos bootstrap/migrate existem, mas seu uso no Supabase não foi confirmado. Verifique o estado remoto e o ledger de migrações antes de qualquer execução com --apply.

O branch contém três arquivos locais ignorados que foram identificados apenas pelos nomes e não foram abertos: .env.cloud.local, .env.cloud.ca.local e .env.cloud.secret.local. Preserve-os; não copie valores para Git, chat ou este Markdown. A conversa Cloud antiga contém uma senha de banco enviada em mensagem e registra falha de autenticação com senha. Trate a credencial atual como comprometida: redefina-a no painel/gerenciador e atualize a configuração ignorada antes de reconectar. Não reutilize nem divulgue o valor antigo.

O projeto Supabase de homologação foi criado conforme conversa e ledger, mas os testes de schema, roles, RLS, Storage, Auth e migração completa não foram confirmados. A conexão usa região Americas; não presuma que o host/pooler, CA, senha ou região continuam corretos sem conferir no painel. Vercel ainda não tem implantação aceita nesta evidência.

### Problemas em curso

1. O layout insere um script inline via dangerouslySetInnerHTML no layout React e gera aviso sobre script; o diff da branch usa next/script com beforeInteractive, mas a ausência do aviso e o primeiro carregamento ainda precisam ser verificados.
2. A página de job fazia nove leituras em paralelo e buscava a equipe de cada visita individualmente; a página pode congestionar o pool. O diff agrupa leituras e consulta as equipes em lote, mas concorrência, autorização, performance e comportamento do pool precisam de testes.
3. O pool usa limite 10 e conexão em até 5 s no ambiente local. Ainda não há causa única comprovada para timeout; não aumentar limites ou adicionar retry genérico sem medidas.
4. A cópia de POST_FREEZE_CONTRACT_VALIDATION.md atual está depois da emenda local de IA; reconcilie o hash histórico no AGENTS.md antes de qualquer mudança normativa.
5. Estado do PR #1 diverge entre tracking ref/conversa e textos de ledger/review. O conector GitHub não foi disponível nesta sessão.

## 5. Arquitetura, pastas e arquivos essenciais

Árvore resumida:

- **src/app/** — páginas App Router, actions, APIs, login, rotas de organização e UI responsiva. Rotas atuais cobrem customers, intake, quotes, jobs, orders, files, payments, receivables, reconciliation, recurrence, analytics, calendar, attention e copilot.
- **src/server/** — autorização e acesso, Auth, DB/contexto, comandos e consultas de CRM/quotes, execução Field, finanças, arquivos, analytics e adaptadores do copiloto.
- **supabase/migrations/** — 63 migrações SQL versionadas observadas.
- **tests/** — suítes unit, DB, RLS, concorrência, goldens, Storage e Playwright E2E.
- **scripts/db/** — reset/migrate/check de banco e runners; em cloud-stabilization também há scripts de migração hospedada.
- **scripts/test/** — orquestração de suítes e ambientes descartáveis.
- **scripts/dev/** — utilidades de desenvolvimento/preview local.
- **docs/architecture/** — Freeze, candidate, auditoria, amendment e histórico de resolução.
- **docs/schema_contracts/** — modelo de domínio, schema/RLS, finanças, métricas, errata e validação pós-Freeze.
- **docs/implementation/** — plano, continuidade, planos por iniciativa e evidências versionadas.
- **docs/audits/** — hardening, backlog, review de integração e evidências de segurança.
- **IMPLEMENTATION_STATUS.md** — ledger principal de milestones e estado corrente.
- **06_IMPLEMENTATION_PLAN.md** — sequência normativa de implementação M0–M17.
- **AGENTS.md** — regras permanentes, hierarquia de autoridade e limites do projeto.
- **package.json / pnpm-lock.yaml / .nvmrc / .env.example** — scripts, pins e nomes das variáveis de ambiente.

Arquivos para retomar primeiro:

1. AGENTS.md e 06_IMPLEMENTATION_PLAN.md.
2. IMPLEMENTATION_STATUS.md e docs/implementation/CONTINUATION.md.
3. docs/implementation/CLOUD_STABILIZATION_PLAN.md no worktree cloud-stabilization.
4. docs/audits/BRANCH_INTEGRATION_REVIEW_20261117.md e docs/audits/SECURITY_INTEGRITY_AUDIT.md, observando que a primeira tem mudança local não commitada.
5. docs/implementation/evidence/EXP/EXP-07-validation.md, docs/implementation/evidence/M14/validation.md e docs/implementation/evidence/COP/validation.md.
6. docs/architecture/AMENDMENT_AI_PILOT_v1.md e os cinco contratos em docs/schema_contracts/.

Fluxo de dados: cliente web → BFF/Server Action/Route Handler autenticado → serviço de domínio e command/selector tipado → transação PostgreSQL com papel/contexto e RLS → inbox/outbox quando aplicável. Supabase Auth valida identidade; organização vem de membership/capability/claim durável, nunca de organization_id informado pelo browser. Storage mantém autorização própria. Provedores AI, e-mail e outros efeitos ficam fora das transações longas.

## 6. Ambiente e comandos

### Versões configuradas e observadas

- **Node exigido:** .nvmrc e package.json fixam Node 24.22.3.
- **pnpm exigido:** 11.19.0.
- **Next.js:** 16.4.6; **React/React DOM:** 19.3.0; **TypeScript:** 6.0.3.
- **PostgreSQL de teste documentado:** 18.6.
- **Docker observado nesta sessão:** 29.9.3; **Git:** 2.49.0.windows.1.
- **Node executado nesta sessão:** 24.14.1, abaixo do pin 24.22.3. Corrija o runtime antes de instalar, compilar ou testar.
- O repository tem node_modules, mas não assuma que dependências instaladas correspondem ao runtime exigido.

Dependências principais: Next, React, pg, Supabase SSR/JS, PDF-lib/fontkit, sharp; dev: Playwright, Vitest, Supabase CLI, TypeScript, ESLint e Prettier. Versões fechadas em package.json e pnpm-lock.yaml.

### Variáveis

.env.example descreve nomes, sem valores utilizáveis: TEST_DATABASE_URL, DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SYSTEM_DATABASE_URL, PUBLIC_DATABASE_URL, CRON_SECRET, INVITATION_DELIVERY_*, SMTP_*, STORAGE_ADMIN_KEY e variáveis do piloto AI (JABOTIOS_AI_*, FOUNDRY_*, OPENAI_*, ANTHROPIC_*, GEMINI_* e MICROSOFT_DECISION_*). Valores secretos devem ficar em envs locais ignoradas ou gerenciador seguro. Nunca copiar valores para contexto/evidência.

### Comandos do package.json

- Dependências: pnpm install --frozen-lockfile.
- Desenvolvimento: pnpm dev; produção local: pnpm build e pnpm start.
- Qualidade: pnpm format:check, pnpm lint, pnpm typecheck.
- Unit e DB: pnpm test:unit, pnpm test:db.
- Segurança de tenancy/finance: pnpm test:rls, pnpm test:concurrency, pnpm test:golden.
- Browser/Storage: pnpm test:e2e, pnpm test:storage.
- DB de teste: pnpm db:reset:test, pnpm db:migrate:test, pnpm db:check. Resets só contra banco descartável identificado.
- Supabase local é opt-in: pnpm supabase:test:start e pnpm supabase:test:stop. A stack padrão de M0 usa PostgreSQL standalone; não reiniciar/resetar preview ou provider pertencente a outra tarefa.

Não executar testes neste checkout enquanto o runtime estiver fora do pin ou sem confirmar que o destino de banco é exclusivo. Nesta tarefa apenas lemos scripts e versões; nenhum teste foi executado.

## 7. Git, branches e worktrees

Remoto configurado localmente: origin → https://github.com/01110100chony/JabotiOS.git. Os estados abaixo foram consultados em 2026-11-20. Worktrees são checkouts físicos, não apenas branches; este Markdown não é backup deles.

| Caminho | Branch / HEAD | Estado observado e uso conhecido |
|---|---|---|
| C:\projetos2026\JabotiOS | codex/worktree-d515-snapshot / 1fff7ad7d578 | Checkout desta tarefa. Um arquivo modificado: docs/audits/BRANCH_INTEGRATION_REVIEW_20261117.md. Não estava no branch main. |
| C:\projetos2026\JabotiOS-m0-1 | codex/m0-1-execution-ledger / 80a2b3eeab49 | M0 ledger/evidence. Limpo; M0.1–M0.3 registrados PASS. |
| C:\projetos2026\JabotiOS-m1 | codex/m1-tenancy-kernel / 80cd998c8201 | M1/tenancy kernel. Limpo; o ledger do checkout registra M1.1–M1.3 PASS e M2 ainda não iniciado naquela linha. |
| C:\Users\garot\.codex\worktrees\3718\JabotiOS | detached / f9776a99e2da | Snapshot histórico do trabalho do copiloto. Limpo; código do piloto já chegou à linha integrada por PR #1. |
| C:\Users\garot\.codex\worktrees\8f21\JabotiOS | codex/cloud-stabilization / 42b287c3080a | Trabalho Cloud ativo; 9 arquivos rastreados modificados e artefatos de plano/migração não rastreados. Três envs ignoradas existem. É o worktree recomendado para retomada. |
| C:\Users\garot\.codex\worktrees\c9f7\JabotiOS | detached / 5004b86dec2e | Snapshot antigo da base M3; limpo. |
| C:\Users\garot\.codex\worktrees\d515\JabotiOS | detached / d713c1996a17 | Snapshot anterior ao PR #1; next-env.d.ts modificado, provavelmente gerado. Preservar. |
| C:\Users\garot\.codex\worktrees\frontend-direction\JabotiOS | codex/frontend-oficina / 493cc903847d | Linha anterior de UI-01/Oficina; limpa. |
| C:\Users\garot\.codex\worktrees\jabotios-security-hardening\JabotiOS | codex/jabotios-security-hardening / 18ca8238d2fb | Branch SEC histórica, limpa; 627 casos locais relatados. |
| C:\Users\garot\.codex\worktrees\vis-pilot\JabotiOS | codex/vis-pilot / 876c89e6f936 | Piloto VIS separado, limpo, baseado em implementação M3 antiga; não mesclar automaticamente. |
| C:\Users\garot\orca\workspaces\JabotiOS\m2-implementation | 01110100chony/m2-implementation / 1044313e65b6 | Worktree Orca limpo, alinhado ao origin local. |
| C:\Users\garot\orca\workspaces\JabotiOS\m3-agy-orch | 01110100chony/m3-agy-orch / 402f7ee37d9b | Worktree Orca limpo, linha de M3. |

Refs locais: main=5004b86 (stale), origin/main=42b287c, origin/codex/worktree-d515-snapshot=1fff7ad. O git rev-list local mostrou que o merge commit em origin/main é o único commit entre aquele ref e o HEAD raiz. Não executar fetch/reset/switch para “limpar” essas diferenças sem nova inspeção.

## 8. Problemas resolvidos, riscos e lições

- **Resolvido em linhas próprias:** base M0/M1 de schema, papéis, contexto e harness; milestones operacionais M2–M14; visual Oficina/Forest; piloto local EXP; hardening de segurança SEC; problemas sucessivos de CI listados na conversa de PR #1. Confira SHA e validação no ledger/evidências antes de reutilizar um resultado.
- **Ainda não resolvido como release:** deploy Cloud, autenticação/roles/RLS/Storage reais no host, cron/outbox, TLS, recuperação combinada DB+Storage, restore, operação/capacidade do pooler, convites/SMTP e aceitação de fluxos hospedados.
- **Connection timeout:** não declarar que “falta RAM” ou que o pool está vazando; as conversas não comprovaram isso. Instrumentar acquire/operation e pool pressure sem IDs, SQL, payload ou secrets; medir consultas e bloqueios.
- **Branch VIS:** review de 2026-11-17 identifica shell duplicado e perda de fluxos posteriores ao substituir páginas do snapshot. Aproveitar ideias pontuais só sobre UI atual, com plano e aceitação próprios.
- **Histórico de screenshot:** evidências antigas foram preservadas/restauradas em validações anteriores; não limpar pastas de evidência ou previews.
- **Credenciais Cloud:** valor de banco apareceu em conversa anterior. Rotacionar antes do próximo acesso; manter arquivos ignored fora do Git e do contexto.
- **Escopo AI:** não promover local → hosted com apenas configuração. Exige amendment e gates explícitos.
- **Status duplicado:** root ledger e review de integração não refletem o merge que aparece em origin/main. Verificar remoto e reconciliar antes de registrar conclusão.

## 9. Plano de continuidade

### Prioridade alta

- [ ] **Primeira tarefa na nova conta:** retomar CLOUD-20261118 na worktree existente C:\Users\garot\.codex\worktrees\8f21\JabotiOS. Não recriar, limpar nem trocar a branch. Preservar seus arquivos rastreados, não rastreados e envs ignoradas.
- [ ] Conferir e rotacionar a senha do banco de homologação; validar usuário/host/CA no painel; atualizar só o arquivo local ignorado. Não exibir nem registrar o valor.
- [ ] Reconciliar o ledger CLOUD-00 com as mudanças já feitas. Confirmar que CLOUD_STABILIZATION_PLAN.md tem o SHA acima e registrar base 42b287c, revisão e próximo passo antes de novas edições.
- [ ] Confirmar ao vivo o estado do PR #1/main. Resolver a divergência entre origin/main=42b287c e o texto antigo no ledger/review sem descartar a modificação local da review.
- [ ] Alinhar Node ao 24.22.3 e pnpm ao 11.19.0 antes das verificações.
- [ ] Validar CLOUD-01: bootstrap de tema sem warning/hydration e persistência de preferência nas primeiras renderizações.
- [ ] Validar CLOUD-02: consulta em lote, autorização/RLS, aquisição do pool, concorrência de visitas/abas e recuperação após indisponibilidade. Não declarar causa até ter medidas.
- [ ] Antes de migração hospedada, confirmar que o novo projeto é o alvo sintético vazio, testar modo de planejamento do script, inspecionar o bootstrap de papéis e registrar backup/restore. Verificar identity e histórico remoto antes de --apply; não usar script em produção.
- [ ] Aplicar cadeia versionada apenas na homologação autorizada. Provar roles, FORCE RLS, tenant A/B, Auth, Storage privado, migrations, outbox e fluxos com dados sintéticos. Registrar URL/ambiente/SHA e evidência sem segredos.
- [ ] Concluir uma decisão concreta de deploy Vercel somente se projeto, acesso e custos estiverem dentro da autorização; nenhum alias/corte de produção.

### Prioridade média

- [ ] Produzir runbook repetível de deploy, migração, backup/restauração e retorno.
- [ ] Verificar convites, SMTP, job de outbox/cron, cookies/redirect/TLS e erros de Auth no ambiente hospedado.
- [ ] Medir latência/espera do pooler e carga representativa antes de qualquer afirmação de capacidade.
- [ ] Reconciliar o sumário pós-Freeze com AGENTS.md em mudança documental autorizada, preservando hash histórico e base da emenda.

### Prioridade baixa

- [ ] Reavaliar, em trabalho visual separado, ideias isoladas da branch VIS sobre o Forest/Oficina atual; não importar o branch inteiro.
- [ ] Melhorias visuais opcionais ou novos recursos só após gates de Cloud e sem abrir escopo diferido/rejeitado.

### Critério de conclusão do Cloud

Static checks/build e testes relevantes passam na revisão registrada; migrations vazias e upgrade são reproduzíveis; papéis reais e RLS/Storage/Auth são provados com duas organizações; Field/Textile/quotes/finance/analytics e recuperação/outbox funcionam em homologação; custo, credenciais, backup/restore e limitações estão documentados. Só então declarar homologação pronta. Produção requer aprovação separada e específica.

## 10. Preferências e instruções permanentes

- Preserve AGENTS.md, Architecture Freeze e contratos. Não faça alteração normativa para conformar código existente.
- Prefira a menor mudança que satisfaz o item aprovado; sem upgrade oportunista, limpeza ou reestruturação ampla.
- Mantenha TypeScript strict, queries parametrizadas, DTOs validados, commands nomeados e sem fallback que transforme falha em sucesso.
- Registre evidências com ambiente, runtime, revisão, papel usado, migrations e SHA. Não inserir secrets, payloads de provedor, dados pessoais ou URLs assinadas.
- Para DB, usar papéis runtime reais e bancos isolados; mock não prova RLS/concurrency/Storage.
- Não executar test reset em projeto compartilhado; identificar o destino antes de qualquer comando destrutivo.
- Não fazer deploy, migração de produção, merge, tag, troca de credenciais ou efeito PSP sem autorização adequada.
- Conversas acessíveis mostram preferência por execução cuidadosa e direta, sem perguntar por detalhes reversíveis; pedir esclarecimento só por decisão material, credencial ausente, conflito real ou ação destrutiva/externa.
- Usuário pediu para não usar subagentes sem necessidade explícita. Evitar delegação por padrão.

## LEIA ISTO ANTES DE CONTINUAR O PROJETO

1. jabotiOS é um SaaS B2B brasileiro multi-tenant para Field e Textile, com fluxo operacional e financeiro controlado por commands.
2. O objetivo imediato é concluir uma homologação sintética Cloud; M0–M14, Forest/EXP e SEC têm evidência local, mas isso não equivale a lançamento hospedado.
3. Leia AGENTS.md, Freeze, contratos 02–05, errata, plano 06 e IMPLEMENTATION_STATUS.md antes de qualquer mudança. O resumo pós-Freeze mudou com a emenda de IA: reconcilie seu hash sem alterar semântica.
4. A primeira tarefa é continuar o worktree codex/cloud-stabilization em C:\Users\garot\.codex\worktrees\8f21\JabotiOS. A branch já tem código e scripts não commitados; não recrie nem limpe.
5. Rotacione a credencial de banco mencionada em conversa anterior antes de reutilizar a conexão. Os arquivos locais de env/CA existem, mas seus valores não foram lidos nem incluídos aqui.
6. O checkout desta tarefa está em codex/worktree-d515-snapshot e tem uma review local modificada. origin/main em cache está no merge do PR #1; confirme GitHub ao vivo antes de atualizar o estado contraditório dos documentos.
7. A branch codex/vis-pilot é antiga e foi considerada regressiva para os fluxos atuais. Não mescle diretamente.
8. Runtime observado agora é Node 24.14.1; projeto exige 24.22.3. Corrija o runtime antes de comandos de build/test.
9. Não execute migração/--apply sem confirmar identidade e estado do projeto de homologação. Script existente é específico para a homologação, mas não há prova de que foi executado ou que o banco passou gates.
10. Não altere produção, compre recursos, ative PSP ou hospedagem de IA sem gate e aprovação específica.

## 11. Lacunas e confiabilidade

- O histórico integral da conta ChatGPT anterior não está disponível. Conversas Codex recentes e resumos locais foram consultados; threads antigas podem estar arquivadas, inacessíveis ou incompletas.
- A thread “Migrar jabotiOS para ambiente Cloud” foi parcialmente recuperada; o limite de uso interrompeu a execução conforme solicitação do usuário. O estado foi completado pela inspeção do worktree, que não valida ações remotas.
- O conector GitHub falhou ao iniciar nesta sessão. origin/main é o tracking ref em cache, não um fetch feito agora.
- Supabase Cloud e Vercel não foram acessados nesta tarefa. A existência do projeto Cloud vem da conversa/ledger; status de conexão, migrations, Auth, Storage, cron e implantação são não verificados.
- Nenhum valor em arquivos env foi lido. Existência de arquivo não prova validade. Um segredo apareceu em chat anterior; rotacionar.
- Código não commitado do worktree Cloud não foi executado nem submetido a teste nesta tarefa. Os PASS citados pertencem às SHAs/ambientes documentados nas evidências históricas.
- Existe divergência entre o hash histórico post-freeze do AGENTS.md e o resumo atualizado após amendment. A explicação aparece nos documentos, mas a reconciliação formal de identidade ainda é pendente.
- README.md da raiz só contém o título do projeto. A especificação confiável está em AGENTS.md, Freeze, contratos, plano e ledgers.
- Alguns anexos de imagem/prompt citados em conversas antigas podem não estar disponíveis. Não inferir aprovação de layouts a partir de nomes de attachments.
- Ports/previews e credenciais de teste nos ledgers são históricas. Verificar disponibilidade antes de usar e não parar/redefinir previews preexistentes.

## 12. Resumo executivo de transferência

- **Projeto:** jabotiOS — SaaS B2B multi-tenant para pequenos serviços de campo e operações têxteis simples.
- **Objetivo final:** piloto operacional seguro, com PostgreSQL/RLS como verdade, fluxos Field/Textile/finance e homologação repetível.
- **Estado atual:** M0–M14, FOREST, EXP e SEC aparecem concluídos nas evidências locais; homologação Cloud continua sem validação hospedada. O branch Cloud possui alterações locais incompletas.
- **Última atividade:** edição local no worktree codex/cloud-stabilization para tema, timeouts de DB, queries em lote e ferramenta de migração; ledger ainda marca CLOUD-00.
- **Próxima ação:** retomar e reconciliar o ledger no worktree existente; rotacionar senha Cloud; alinhar Node e validar as mudanças antes de aplicar migrations.
- **Arquivos essenciais:** AGENTS.md, 06_IMPLEMENTATION_PLAN.md, IMPLEMENTATION_STATUS.md, docs/implementation/CONTINUATION.md, CLOUD_STABILIZATION_PLAN.md, contratos em docs/schema_contracts/ e evidências EXP/M14/SEC.
- **Worktrees chave:** checkout principal C:\projetos2026\JabotiOS (review local modificada); cloud C:\Users\garot\.codex\worktrees\8f21\JabotiOS (incompleto/dirty); M0/M1 separados; SECURITY e VIS históricos; snapshots detached d515/c9f7/3718; Orca M2/M3.
- **Decisões a preservar:** Freeze e contratos, três papéis/modos, RLS/contexto fail-closed, fatos financeiros imutáveis, limites da emenda AI local e não integração automática de VIS.
- **Pendências críticas:** credencial Cloud, confirmação online do PR/main, correção e validação dos erros de tema/pool, identidade do projeto e replay real das 63 migrations, Auth/RLS/Storage/outbox, restore e evidência de homologação.
- **Critério de conclusão:** gates de Cloud completos e registrados contra revisão hospedada sintética, papéis reais e duas organizações, migrations reproduzíveis, fluxos críticos exercitados e restore documentado; produção somente com autorização separada.

## Fontes consultadas nesta atualização

- Instruções do usuário neste chat e AGENTS.md atual.
- ARCHITECTURE_FREEZE_v1.md; 02_DOMAIN_DATA_MODEL_DETAILED.md; 03_DATABASE_SCHEMA_AND_RLS.md; 04_FINANCIAL_INVARIANTS_AND_GOLDENS.md; 05_ANALYTICS_METRICS_CONTRACT.md; CONTRACT_ERRATA_03_04_v1.md; POST_FREEZE_CONTRACT_VALIDATION.md; AMENDMENT_AI_PILOT_v1.md; cópias do 06_IMPLEMENTATION_PLAN.md.
- IMPLEMENTATION_STATUS.md, docs/implementation/CONTINUATION.md, docs/implementation/CLOUD_STABILIZATION_PLAN.md no worktree Cloud, docs/implementation/evidence/M14/validation.md, evidências COP/EXP e docs/audits/BRANCH_INTEGRATION_REVIEW_20261117.md.
- README.md, package.json, pnpm-lock.yaml (inventário), .nvmrc, .env.example (nomes apenas), supabase/README.md e estrutura de src/tests/scripts/migrations.
- Git status, refs, logs e worktree list locais em 2026-11-20.
- Conversas Codex acessíveis: “Migrar jabotiOS para ambiente Cloud”, “Investigar PR #1 e falhas da CI”, “Evoluir visual do JabotiOS”, “Implementar laboratório de function calling” e “Elevar a experiência do jabotiOS”.

Esta documentação registra contexto, não substitui os worktrees físicos, os arquivos env, as evidências originais ou a conferência do estado remoto.
