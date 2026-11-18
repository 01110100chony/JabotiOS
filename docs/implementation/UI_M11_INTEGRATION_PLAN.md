# UI-M11 — Oficina contemporânea integrada até M11

Autorizado pelo usuário em 2026-10-18 como etapa entre M11 e M12.
Plano principal: `docs/implementation/06_IMPLEMENTATION_PLAN.md`, v1.1-final,
SHA256 canônico LF `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Base funcional: `a9344c42abffdc9dbdeb9dcfe873a460826f4993`;
M10 `aff5d694b45d42374103964ee3b4a053c64163b1`,
M11 `2c314ab5c3dcb6c2f53a46b19063a3b26868af12`.
Direção visual: `493cc903847d48ac87cc5813f792a5e20a617299`, implementação
`e9f980ef5e95246afa5f252f705e0c8951328f03`, baseada em M6.2 `1b31189`.
Refs e checkouts de origem limpos confirmados antes de editar. Branch própria
`codex/oficina-m11-integration`, checkout 7b22, preservando 82d4 e frontend-direction.

## Contratos e fronteira

Freeze §§8–11; 02 E01–E31/E36/E38–E42/E48/E49; 03 contratos
AUTH/FIELD/TEXTILE/QEVENT/FIN/OBJECT/LINK/L-FIN; errata de aceite público;
04 goldens aplicáveis de M8–M11. Todos os oito hashes normativos conferidos.
Interface utiliza queries/commands existentes, dinheiro string/bigint em centavos,
datas existentes e autorização própria de cada action/handler. Sem nova tabela,
migration, dependência, regra financeira, KPI ou acesso browser ao banco.

## Execução e aceitação

1. UI-M11.1: inventário de rotas/actions/forms/queries e matriz de cobertura;
   portar somente a direção visual, componentes, fontes e layouts de UI-01.
2. UI-M11.2: shell com todos os módulos e escopo por role; adaptar Textile,
   obrigações, recebimentos, ajustes/correções e reversões/restaurações.
   Preservar paginação, opções, histórico, comprovantes, validações e operação
   explícita. Erro conserva valores/chave; sucesso confirmado permite limpar.
3. UI-M11.3: revisão independente somente leitura; formatter/lint/typecheck,
   unit, DB/RLS/concurrency/goldens sequenciais, build e todos os browser flows.
   Adicionar evidência 320/390/768/1440, overflow, teclado/foco/Escape,
   reduced-motion, repetição/erro/sucesso, O/M/W e isolamento/comprovantes.
4. UI-M11.4: evidência e matriz finais, ledger/continuação, commits locais,
   worktree limpo e preview persistente sintético quando possível.

Superfície permitida: `src/app`, testes UI, scripts/configuração local de
teste/preview e documentação de implementação. `src/server`, migrations,
lockfile e contratos somente leitura; necessidade indispensável exige registro.
Dependências: M11 e UI-01 concluídos; adaptação depende do shell integrado.
Banco de testes próprio e provider próprio, sem reset de ambientes existentes.
Não objetivos: M12+, PSP, Finance Gate 52/52, analytics 44/44, release, push,
merge em main, tag, deploy ou produção. Milestones anteriores não reclassificados.

Conclusão exige todos os fluxos e gates aplicáveis aprovados, revisão de diff,
evidência reproduzível, limitações explícitas e `git diff --check` limpo.
