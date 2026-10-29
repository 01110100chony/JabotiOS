# COP-0 — análise e decisão

Princípio: LLM interpreta linguagem; PostgreSQL e comandos existentes determinam
verdade e autoridade. Tool call só prova ciclo após handler, resultado correlacionado
e resposta final. Não implementar SQL/HTTP/shell genérico nem escrita pelo modelo.

| Capacidade                   | Reuso                                           | Permissão / redução                                                          |
| ---------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------- |
| Clientes                     | customerSearch                                  | OWNER/MANAGER; prefixo, 10; id/nome/tipo/status/link, sem documentos/contato |
| Atenção                      | attentionOverview                               | OWNER/MANAGER; 3 por grupo, motivo/data e destino existentes                 |
| Demandas                     | openIntake                                      | OWNER/MANAGER; 10, descrição limitada/link                                   |
| Serviços                     | openJobs                                        | OWNER/MANAGER; 10, referência/título/status/link                             |
| Produção                     | productionBoard/orderProgress                   | candidato posterior; conservação intacta                                     |
| Agenda/comercial/recorrência | calendar/quoteOpportunities/recurrence queries  | posteriores; exigem filtros próprios                                         |
| Financeiro/indicadores       | receivables/customerOutstanding/analyticsReport | fora da primeira fatia; preservar grains e reduzir dados enviados            |
| Cadastro                     | createCustomer                                  | proposta apenas; confirmação UI chama comando com operation UUID fixa        |

requireVerifiedSession usa getUser; resolveOrganizationBySlug deriva tenant das
memberships. withTransactionContext define contexto local no mesmo handle. Cada
tool/aprovação revalida acesso. CreateCustomer já valida, bloqueia raiz, recheca
receipt e grava customer/audit/receipt atomicamente. Não precisa novo executor.

Decisão: fetch nativo, contrato pequeno, adaptadores Anthropic/Responses Azure e
OpenAI/Gemini. Framework acrescentaria dependências sem resolver autorização.
Proposta transitória assinada + receipt existente evita novas tabelas de draft ou
conversa. Não ativa ingestão persistente. UI mostra texto escapado e links do servidor.

Nuances: busca é por início do nome; atenção não equivale a todos os atrasos; zero
resultado não prova ausência de trabalho. Prompt injection pode prejudicar a resposta
textual: dados são não confiáveis, tools são allowlist e proposta não escreve.
Assinatura impede adulteração, não garante interpretação correta. Cadastro novo
não tem base_version; updates ficam fora. Outra intenção pode duplicar cliente;
mostrar candidatos, nunca mesclar automaticamente. Comando revalida revogação.

Herdados fora do escopo: M5-SEC-001, M14-PERF-001, pooler hospedado, gates de release
e diagnóstico Next destination stream closed early. Comercial exige retenção,
consentimento/transferência internacional e quota durável.

Docs oficiais consultados em 29/10/2026:
[OpenAI](https://developers.openai.com/api/docs/guides/function-calling),
[Azure](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/function-calling),
[Responses v1](https://learn.microsoft.com/en-us/rest/api/aifoundry/azureopenai/responses),
[Claude](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools),
[Gemini](https://ai.google.dev/gemini-api/docs/function-calling).
Guias empacotados Next16.3.5 use-server/server-actions lidos antes de implementar.
