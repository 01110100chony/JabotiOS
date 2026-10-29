# Configurar e usar o piloto

`AI_COPILOT_PLAN.md` e `AI_COPILOT_ASSESSMENT.md` registram escopo/análise.
`FOUNDRY_FUNCTION_CALLING_LAB.md` separa mocks, APIs reais, PostgreSQL e não testado.

## Credenciais locais

`.env.local` é ignorado pelo Git e contém somente configuração do servidor. Para
importar o formato do TXT disponibilizado, preservando valores já existentes:

```powershell
node scripts/ai/configure-local.mjs 'C:\caminho\credenciais.txt'
```

O script imprime nomes das variáveis criadas, nunca valores. O original não é
copiado ao repositório. Variáveis necessárias e defaults em `.env.example`.
Valores de implantação verificados neste experimento:

```dotenv
JABOTIOS_AI_ENABLED=true
JABOTIOS_AI_PROVIDER=anthropic
ANTHROPIC_MODEL=claude-haiku-4-5-20251001
FOUNDRY_DEPLOYMENT=gpt-6-luna
MICROSOFT_DECISION_DEPLOYMENT=Decision-1
```

O ID Azure é **Nome da implantação**, em Foundry → Models → Deployments → Detalhes;
também aparece como `model`/`deployment_name` em Exibir código. URLs e chaves devem
ser as respectivas do recurso; nunca trocar uma chave entre destinos por suposição.
O parser não cria modelo/deployment nem configura banco/Auth por conta própria.

## Operação

Com o ambiente jabotiOS local de banco/Auth configurado conforme o projeto:

```powershell
$env:NODE_USE_SYSTEM_CA='1' # somente se a rede usa CA confiável do Windows
pnpm dev --hostname 127.0.0.1 --port 3298
```

Entrar como OWNER/MANAGER, abrir a home e **Consultar copiloto**. Selecionar Azure
Foundry ou Claude para conversa/ferramentas. O botão **Testar esta pergunta com
Microsoft Decisions** usa uma seleção tipada separada, para atenção/demandas/serviços.
Cada pergunta é independente: histórico visual não é reenviado; informe o contexto
necessário na própria pergunta. Navegar/trocar equipe desmonta a conversa; não há
memória global ou persistência de conversas.

Para cadastro: informar nome e pessoa física/empresa, revisar os valores e candidatos,
clicar **Confirmar criação deste cliente**; somente então CreateCustomer grava
customer/audit/receipt. Descartar não escreve. Para editar, descartar e pedir nova
proposta. Proposta vence em 10 minutos e vincula user/tenant/comando/operação.
Repetir a mesma confirmação usa a mesma chave. Outra intenção de cadastro é outra
proposta; o sistema apresenta possíveis duplicidades por prefixo, sem merge automático.
Falha de conexão na confirmação conserva a proposta; não inventa sucesso.

## Limites e nuances

- Até 4000 caracteres, 4 rodadas, 6 tools, 1024 tokens de saída por resposta,
  18 mil tokens observados por interação; 12 interações/hora/user/tenant/processo.
- Deadline total 45s, HTTP 20s; Decisions tem 20s. Cancelar espera libera a resposta,
  mas uma query read-only já enviada ao PostgreSQL pode terminar em background.
  Não é cancelamento físico de transação nem orçamento global distribuído.
- Fallback é opcional e explícito por env. Somente opção Padrão permite alternativo;
  selecionar provider individual impede troca. Apenas erro transitório antes de
  handlers, uma vez; nunca reexecuta comando por falha de modelo.
- Nenhum limite local garante um teto em reais. Quotas/billing do provider e quotas
  duráveis devem ser avaliados antes de hospedagem comercial.
- Busca é prefixo; fila de atenção tem critérios documentados, não todos os atrasos.
  Sem ferramenta financeira/têxtil de escrita, WhatsApp, SQL/HTTP/código genérico.
- Mocks provam integração de formato e controle, não verdade semântica do modelo.
  Dados e resultados são não confiáveis: prompt injection não concede autoridade,
  mas ainda pode produzir resposta incorreta. Usuário revisa a proposta concreta.

## Verificações locais

```powershell
pnpm test:unit tests/unit/ai-copilot.test.ts tests/unit/ai-copilot-actions.test.ts tests/unit/ai-decision.test.ts --maxWorkers=1
$env:JABOTIOS_TEST_COMPOSE_PROJECT='jabotios-copilot-3718'
$env:JABOTIOS_TEST_PG_PORT='54418'
pnpm test:rls tests/rls/ai-copilot.test.ts
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
```

Navegador pago: `scripts/ai/prepare-ui-test.mjs` gera config exclusiva em TEMP,
projeto jabotios-copilot-3718-ui, portas64621/64622, app3298. Executar somente com
JABOTIOS_AI_REAL_UI=true e JABOTIOS_TEST_SUPABASE_WORKDIR apontado para esse diretório.
Runner padrão inicializa/resetta **esse projeto**, portanto jamais apontar a previews
de outras sessões. `JABOTIOS_KEEP_TEST_SUPABASE=1` preserva o provider de teste ao fim
quando desejado; o teste inteiro pode ser repetido com poucas chamadas pagas.
