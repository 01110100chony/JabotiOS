# Laboratório Foundry — implementação e evidências

29/10/2026. Base ae9e0a7; plano AI_COPILOT_PLAN.md v1.0 e AMENDMENT-AI-001.
Sem deployment/agent Azure novo, migration, merge, push ou deploy da aplicação.

## O que foi efetivamente comprovado

| Teste real                       | Modelo/deployment         | Resultado                                                                                                      | Latência / tokens entrada + saída |
| -------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Inferência curta                 | gpt-6-luna                | conexão confirmada                                                                                             | 1799ms / 26 + 21                  |
| Fixture TEST-001                 | gpt-6-luna                | function_call estrutural, handler executado, function_call_output correlacionado, resposta com Checklist final | 3738ms / 758 + 45                 |
| Fixture TEST-001                 | claude-haiku-4-5-20251001 | tool_use, handler, tool_result e resposta final corretos                                                       | 1985ms / 1936 + 129               |
| CRM sintético real               | gpt-6-luna                | search_customers consultou PostgreSQL via app_user_runtime/RLS e retornou apenas Silva Sintético A             | 2392ms / 827 + 29                 |
| Consulta real via decisão tipada | Decision-1                | Choice selecionou get_open_requests; backend executou leitura real com RLS                                     | 3652ms / 166 + 1                  |

Evidência completa com IDs de correlação, argumentos, saída de handler e resposta:
[provider-smoke.json](evidence/COP/provider-smoke.json). Identidades/nomes são
exclusivamente sintéticos. Os tempos são amostras, não benchmarks. Não há preço
contratado suficiente para afirmar custo monetário; contagens observadas acima
não incluem chamadas Gemini que falharam ou futuros testes de UI.

Luna usa Azure Models `POST /openai/v1/responses`, API v1, `api-key`; `model` é o
nome da implantação confirmado pelo usuário na imagem. `store:false`, sem agente
persistente, output/itens de reasoning preservados no ciclo em memória. Chat
Completions não foi necessário e não é tratado como intercambiável.

Decisions usa `POST /providers/microsoft/v1/systemone`, `api-key`,
`model: Decision-1`. Sua saída é uma escolha tipada, não uma function_call generativa
nem uma explicação. Código permite somente atenção, demandas ou serviços e NONE.
O texto de confirmação é escrito pela aplicação. Não se afirma calibração/precisão
a partir de um caso; decisões nunca substituem autorização nem aprovação de escrita.
Fonte: [Microsoft Decision](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision).

## Reprodução pequena e explícita

Requer dependências do lockfile e banco de testes exclusivo já migrado. PowerShell:

```powershell
$env:JABOTIOS_TEST_COMPOSE_PROJECT='jabotios-copilot-3718'
$env:JABOTIOS_TEST_PG_PORT='54418'
$env:NODE_USE_SYSTEM_CA='1'
$env:JABOTIOS_AI_REAL_SMOKE='true'
node --use-system-ca node_modules/vitest/vitest.mjs run --config vitest.ai-live.config.ts
# Apenas Decisions, uma chamada:
node --use-system-ca node_modules/vitest/vitest.mjs run --config vitest.ai-live.config.ts -t 'Microsoft Decisions'
```

Smoke não pertence aos scripts normais/CI e exige opt-in. Executar a suíte inteira
faz inferência curta, fixture nos dois provedores, leitura CRM e seleção Decisions.
Os casos filtrados de Vitest aparecem como não selecionados; não são evidência de
aprovação desses outros casos. Não repetir o smoke inteiro apenas para ter um
relatório sem filtros: evidências independentes são preservadas no JSON cumulativo.

## Falhas e limites honestos

- Primeira tentativa: TLS nos workers e fixture de auditoria incorreta, sem ciclo
  de inferência concluído. Corrigidos certificados do Windows e fixture via
  CreateOrganization. Verificação de certificado nunca foi desabilitada.
- Gemini 2.5 Flash-Lite: 404 apesar de aparecer no catálogo. Gemini 3.5 Flash-Lite:
  timeout. Usuário determinou interromper Gemini; nenhum novo smoke é executado.
  Adaptador coberto por mocks, sem sucesso real declarado.
- OpenAI direto: adaptador testado com mocks; nenhuma chave no TXT, não testado real.
- Jev: sem chave própria identificada no TXT; não invocado. Endpoint Decisions não
  é reutilizado como se fosse uma credencial TypeSafe. Skill TypeSafe usada para
  conferir System One/Choice e distinguir escolha de função de geração de argumentos.
- Catálogo Foundry não prova quais deployments existem; a imagem e o smoke provam
  gpt-6-luna/Decision-1 efetivamente utilizados.
- Browser Edge: extensão/debugger indisponíveis; Computer Use encerrou porque não
  confirmou URL. Toda inferência real foi feita pela API, não pelo playground.
- Configuração azd da skill Foundry falhou; o cliente fetch usa os recursos existentes
  e não depende de extensão azd ou provisionamento.

## Interface e autorização

Página `/o/<slug>/copilot`, entrada pela home e navegação, apenas OWNER/MANAGER.
Flag local `JABOTIOS_AI_ENABLED=true`; hard block em NODE_ENV=production ou Vercel.
Use `pnpm dev`, não `pnpm start`, para experimentar. Provedores na lista são os
configurados, não prova de disponibilidade. Gemini sem smoke aprovado deve ficar
fora da seleção durante este piloto.

Cada ferramenta rederiva membership pelo usuário verificado e compara o tenant
inicial. Nenhum organization_id gerado pelo modelo vira autoridade. Dados mínimos,
queries existentes, chamadas HTTP fora da transação, resposta exibida como texto
escapado e links construídos no servidor. Texto de resposta é livre e pode errar;
somente a proposta estruturada assinada pode ser confirmada pela interface.
