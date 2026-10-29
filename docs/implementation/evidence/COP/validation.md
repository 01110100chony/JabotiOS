# COP — fechamento da parte 1 (2026-10-29)

Código/testes/evidências:248a96d3edc642b42cb7afcfcbd22461e104b11e.
Plano/amendment:f9df19b. Branch:codex/operational-copilot. Este fechamento registra
o SHA sem alterar a aplicação. Scan de43 arquivos alterados/novos: nenhuma chave
configurada encontrada; .env.local ignorado. Captura api-evidence.png inspecionada.

Parte 1: implementação do núcleo/BFF/UI, comandos existentes para confirmação,
validação de controle e integração real das APIs. Parte 2: navegador autenticado,
preview utilizável e fechamento da regressão ampla. Não se declara piloto comercial
pronto nem interface ponta a ponta aprovada nesta parte.

## Evidência efetivamente obtida

| Verificação                                                              | Resultado                                                                                            |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Unitários focados de providers/orquestrador/assinatura/actions/Decisions | 35/35 PASS                                                                                           |
| PostgreSQL/RLS do copiloto                                               | 7/7 PASS, role app_user_runtime sem superuser/BYPASSRLS; teste final com hookTimeout/testTimeout 60s |
| Regressões CRM e atenção selecionadas                                    | 10/10 PASS; rodadas mantêm falhas anteriores de fixture separadas                                    |
| Typecheck / lint / format:check / diff-check                             | PASS no código final; documentação formatada no fechamento                                           |
| Next16.3.5 production build                                              | PASS, rota copilot compilada; flag bloqueada em produção                                             |
| Real Luna                                                                | inferência + fixture function calling + CRM real sintético PASS                                      |
| Real Claude econômico                                                    | fixture tool_use→handler→tool_result→resposta PASS                                                   |
| Real Microsoft Decisions                                                 | Choice→get_open_requests real sintético PASS                                                         |
| Revisão independente read-only                                           | quatro P2 corrigidos; revisão final Decisions sem novo defeito acionável                             |
| Migrations                                                               | nenhuma nova; banco exclusivo com replay das 63 existentes PASS                                      |

Node24.14.1, pnpm11.19.0, Next16.3.5, TypeScript6.0.3. PostgreSQL standalone do
piloto: projeto jabotios-copilot-3718, porta54418, schema63. Não é teste de pooler
hospedado. Provas incluem A/B, role WORKER, identity ausente, membership revogada,
org adulterada, proposta não persistente, duas confirmações concorrentes com um
único customer/receipt, hash mismatch e suspensão entre proposta/confirmação.
Erro atual do helper para membership suspensa: “organization is not lockable”; a
ação BFF sanitiza falhas. A expectativa do teste foi ajustada ao erro real; a
asserção de ausência de cadastro continua obrigatória.

## Tentativas anteriores e o que não foi aprovado

- Fixture inicial inseria organization diretamente e não criava retention policy;
  falhou AUDIT_POLICY_NOT_FOUND. Corrigida para CreateOrganization real.
- Suspensão de fixture inicialmente não incrementava version; trigger recusou.
  Corrigida respeitando version. Nenhum trigger/policy foi enfraquecido.
- Workers sem CA do Windows falharam TLS antes da inferência; propagado
  NODE_USE_SYSTEM_CA=1 mantendo validação de certificado.
- Regressão unitária ampla final:99 PASS/1 timeout em m5-files (15s). Em rodadas
  anteriores outros casos do mesmo arquivo atingiram5s. Testes/implementação desse
  módulo não foram alterados. Relação com carga do host é hipótese, não causa provada.
- Goldens amplos: FG-032 atingiu prazo; setup de m14-operational não concluiu e
  MC-006 encontrou INVALID_FINANCIAL_CHRONOLOGY. Rodada interrompida após demora
  prolongada; NÃO PASS para52/44 nem regressão financeira integral. Fontes financeiras
  e métricas não foram alteradas para contornar falhas.
- Navegador: config inicial tinha porta inválida; corrigida para64621/64622. Depois
  o Supabase exclusivo falhou LegacyHealthCheckTimeoutError por Storage unhealthy,
  antes de executar o app/testes. Sem screenshot autenticada nem confirmação por UI
  declarada como concluída. Não reiniciado Docker global nem alterado preview alheio.
- Gemini404/timeout, interrompido a pedido do usuário; modelo local desabilitado,
  chave preservada. Jev/OpenAI direto não testados. Ver relatório Foundry.

## Próxima parte — ponto exato de retomada

1. Partir da branch codex/operational-copilot e ler AI_COPILOT_USAGE.md/este arquivo.
   Preservar .env.local; gpt-6-luna e Decision-1 já verificados. Não repetir smokes
   pagos apenas para reproduzir evidência existente.
2. Resolver a saúde **somente** do projeto TEMP/jabotios-copilot-3718-ui, Storage
   unhealthy em64621/64622. Copiloto não usa Storage; avaliar harness menor de Auth
   e banco como PLAN_DEVIATION, sem dispensar gates de arquivos de outros módulos.
3. Executar tests/e2e/ai-copilot.spec.ts com opt-in e app3298. Capturar390/1440,
   navegar por link real, revisar proposta, confirmar e abrir cadastro convencional;
   WORKER deve ser recusado. Acrescentar screenshot do botão Decisions e sua consulta.
4. Configurar preview próprio persistente e env DB/Auth local (credenciais de LLM
   já estão configuradas; .env.local ainda não contém DB/Auth do preview). Manter
   usuário apenas sintético, não reutilizar/mutar previews de outras sessões.
5. Repetir m5-files/goldens isoladamente e diagnosticar falhas amplas. Se baseline
   também falha, registrar finding herdado com reprodução; não mexer em invariantes
   financeiras neste milestone. Só então fechar COP-2/3/4 integralmente.

Nenhum deploy, merge, push, tabela, entidade persistente ou dependency nova.
