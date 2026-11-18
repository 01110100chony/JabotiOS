# Copiloto experimental — plano v1.0

Atualização autorizada em 29/10 durante execução: priorizar Luna e Microsoft
Decisions; interromper smokes Gemini. Adicionar seleção tipada Choice no endpoint
systemone, com leitura autorizada existente, sem simular texto ou function_call do
modelo Decisions. Escopo usa os mesmos limites/BFF/ferramentas/arquivos COP-1–4.

Autorização direta do usuário em 29/10/2026: analisar/implementar o copiloto,
configurar credenciais locais e executar poucos testes pagos. Anexos são referência;
prevalecem pedido direto e contratos. Base limpa ae9e0a740ed616cbde8772007ddbc6fd0dced4ce;
branch codex/operational-copilot no worktree 3718. Plano principal v1.1-final em
docs/implementation/06_IMPLEMENTATION_PLAN.md, SHA LF
6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d.
Três cópias idênticas e oito identidades normativas conferidas.

| Item  | Dependência / objetivo      | Arquivos permitidos                        | Aceite                                                                                |
| ----- | --------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------- |
| COP-0 | EXP-07; auditoria/amendment | docs, ledger, referência AGENTS/validation | mapa, riscos e limites; sem alteração financeira                                      |
| COP-1 | COP-0; adaptadores/router   | src/server/ai, tests, env, scripts         | formatos distintos, schemas, limites e mocks antes do smoke                           |
| COP-2 | COP-1; consultas/página     | ai, actions, copilot page, shell/home      | sessão/membership OWNER/MANAGER, RLS, ferramentas limitadas e links                   |
| COP-3 | COP-2; proposta de cliente  | ai, action/UI, chamada ao CRM existente    | assinatura, expiração, vínculo user/tenant, confirmação UI e receipt                  |
| COP-4 | COP-3; validação            | tests, scripts, docs                       | static/build, mocks, PostgreSQL/RLS, regressão e smoke pequeno; limitações explícitas |

Contratos: Freeze §§5–8,15–17/ADR-013; domínio regras comuns/E01/E02/E04/E07/E13 e
command_receipts; schema USER/CRM/FIELD/audit/receipt/isolamento. Nenhum banco,
migration, mutação financeira/têxtil, WhatsApp, memória persistente, merge/push/deploy.
Queries curtas; nenhum LLM sob lock. Coordenador único escritor; scout/revisor
read-only conforme AGENTS §17. Commits locais por resultado com SHA no fechamento.

Limites: mensagem 4000 caracteres; 4 rodadas/6 tools; tokens e deadline limitados;
um fallback transitório só antes de executar tools; execução sequencial. Aprovação
não chama LLM. Provider explícito. Produção bloqueada; conversa apenas na memória
da página. Guardas por processo não equivalem a teto financeiro global.
