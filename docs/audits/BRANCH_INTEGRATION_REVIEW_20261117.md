# Revisão de integração das branches SEC e VIS — 2026-11-17

## Base e autoridade

- PR existente: #1, codex/worktree-d515-snapshot para main; base de trabalho d713c1996a173c614b8d902877d61299df370633; main 5004b86dec2ed98e5f4e320189c95d6d5ae65e43.
- Fontes: AGENTS.md, Freeze v1, contratos 02–05, errata 03/04, plano v1.1-final e HARDENING_EXECUTION_PLAN.md para SEC. Nenhum contrato normativo foi editado.
- SEC: codex/jabotios-security-hardening em 18ca8238d2fbfa885e5833ba72920cab376df6a7, ancestral comum ae9e0a7. VIS: codex/vis-pilot em 876c89e6f93600b4a9482f2620933d940f489411, ancestral comum com o snapshot em main 5004b86.

## Parecer de segurança

A branch SEC é coerente com o plano de hardening e tem correções concretas, delimitadas e testadas no seu checkout original. O diff vincula identidade estável de reversão/restauração antes de aplicar inbox; mantém L-FIN e compara os saldos finais reais após eliminar releituras por origem; protege cookies SSR, distingue indisponibilidade de Auth, recupera somente sessões próprias malformadas, limita memória do login, trata erros idle do pool, inspeciona PDF aninhado e exige sucesso explícito dos três jobs de CI. Não altera migration, tabela, grant, RLS, modelo financeiro ou escopo de IA.

A auditoria original declara 627 casos locais aprovados em outubro. Esse resultado é histórico e não valida o merge ou as versões de novembro. Revisão independente de código não encontrou nova quebra contratual no diff. O conflito textual do merge era apenas IMPLEMENTATION_STATUS.md; ambos os históricos foram preservados.

Os pins de Node 24.22.1 e Next 16.4.1 da branch SEC ficaram defasados. Node 24.22.3 é uma versão de segurança de 11/11; Next 16.4.5 corrigiu avisos de 03/11 e 16.4.6 é o patch de manutenção seguinte. A integração atualiza .nvmrc, package.json e pnpm-lock.yaml para Node 24.22.3 e Next/plugin 16.4.6. Fontes primárias: https://nodejs.org/en/blog/release/v24.22.3 ; https://github.com/vercel/next.js/releases/tag/v16.4.5 ; https://github.com/vercel/next.js/releases/tag/v16.4.6 .

## Parecer visual

A branch VIS é coerente e teve build, testes e capturas na main M3 de setembro. Um merge no snapshot atual seria regressivo: AppShell seria aninhado no WorkspaceShell já montado em src/app/o/[slug]/layout.tsx; a home substituiria a atenção operacional por placeholder; Intake perderia conversões para orçamento, Field e Textile; Customer Detail perderia memória/histórico EXP. Há conflito textual em globals.css, layout.tsx, cinco páginas, teste M3 e ledger. Os planos posteriores de Oficina/Forest e os fluxos EXP presentes no snapshot têm precedência prática sobre a apresentação M3. Portanto, a implementação e as capturas antigas de VIS não entram no PR #1. Ideias isoladas de responsividade exigem novo trabalho sobre as páginas atuais e validação própria.

## Escopo e validação da integração

- Mudanças integradas: SEC, atualização de versões de segurança, correções de testes da CI herdados do snapshot, ledger e este parecer. Nenhuma migração, alteração de schema ou mudança de produto.
- Validação integrada: em andamento; registrar comandos, contagens, runtime, limitações e SHA final no ledger antes de fechar.
- O PR #1 permanecerá aberto para revisão; este trabalho não executa merge em main, deploy nem migração remota.

## Por que a CI do snapshot ficou vermelha

- `64bc01a` adicionou o teste FOREST que visita o copiloto. `playwright.config.ts` usa servidor de produção quando `CI` está definida, mas o teste só aceitava o 404 esperado quando `JABOTIOS_E2E_PRODUCTION=1`. O código do piloto desativa a rota em `NODE_ENV=production`. O teste agora usa a mesma condição do Playwright.
- O primeiro push remoto posterior, em `69bdc2d`, expôs também a falta do provedor descartável exigido pelos testes EXP. A branch SEC preparou esse provedor e dividiu o antigo job único que estourava 20 minutos; `d713c19` já havia corrigido separadamente a formatação do helper LAN.
- No primeiro SHA integrado, o teste de concorrência da inbox falhou em apenas uma das duas execuções remotas. Sua fila de claims é global: uma mensagem antiga elegível pode ser selecionada antes das cinco mensagens da fixture. O teste agora bloqueia uma linha conhecida e coleta as quatro linhas restantes sem pressupor fila vazia. As conexões que exercitam `claim_inbox` continuam usando o papel runtime.
