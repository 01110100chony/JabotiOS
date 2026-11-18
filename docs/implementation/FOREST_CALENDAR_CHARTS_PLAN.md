# FOREST-6–9 — ajustes e visões operacionais v1.0

Autorização direta do usuário em30/10/2026: clarear somente a frase destacada
do login, acrescentar calendário real com consulta de datas passadas e gráficos
dos indicadores; corrigir o enquadramento do estado vazio ao concluir.
Base limpa `3c98431869a97d1729d8b5b4303d8c610ab4d625`, branch existente
`codex/forest-intelligence`. Plano principal v1.1-final e identidade LF
`6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d` preservados.

| Item     | Dependência/objetivo                   | Superfície autorizada                                               | Aceite                                                                                                                                                   |
| -------- | -------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FOREST-6 | preflight; contraste somente da frase  | globals.css                                                         | texto sobre verde fixo legível nos dois temas                                                                                                            |
| FOREST-7 | 6; calendário mensal e dia selecionado | calendar page, componentes/helpers, nova query de leitura execution | mês anterior/seguinte/hoje, datas passadas, visitas e prazos/ocorrências explicitamente distintos, links reais, limites declarados, role/RLS preservados |
| FOREST-8 | 7; gráficos dos DTOs existentes        | analytics page, componentes/helpers                                 | valores exatos, negativos e null, separar fluxo/saldo/coortes/unidades, nenhuma série temporal inventada                                                 |
| FOREST-9 | 8; enquadramento, revisão e provas     | CSS localizado, testes, docs/status                                 | unit, SQL/RLS real da query, browser a320/390/768/1440, claro/escuro, static/build/diff, evidência e commits locais                                      |

Contratos: Freeze §§5–8/11/14; domínio E13/E14 (visita como agenda),
production_orders e recurrence_occurrences (prazos civis e datas efetivas);
schema USER/FIELD/TEXTILE/RECURRENCE; MC001–044 e M6.2/M14.3.
Única ampliação de servidor: read model mínimo de calendário sobre tabelas
existentes, transação USER e role derivada no banco. Nenhuma migration, policy,
mutação ou regra de estado nova. WORKER somente visitas no escopo atribuído;
gestão pode ver prazos têxteis e ocorrências materializadas, sem projetar eventos.

Datas passadas exibem o registro atual associado à data: não se promete replay
de janelas anteriores a reagendamentos. Limite por fonte e consulta separada do
dia impedem que truncamento mensal esconda o dia selecionado silenciosamente.
Os gráficos usam os mesmos dados/contratos do relatório: fluxo e saldo separados,
sem somar subconjuntos, converter dinheiro a float, inventar funil ou tendência.

Sem redesenho global, dependências novas, consultas de IA, alteração de métricas,
RLS, schemas, integrações, push, merge ou deploy. Banco descartável exclusivo
para provas SQL; preview preservado em3300. Coordenador único escritor,
scout/revisor somente leitura conforme AGENTS §17.

IMPLEMENTATION_DECISION-FOREST-003: períodos civis do calendário são resolvidos
em PostgreSQL com o fuso da organização, incluindo datas históricas com mudança
de horário de verão. O DTO preserva primeiro/último dia efetivamente sobreposto,
subtraindo1µs do fim para não incluir indevidamente o próximo dia.

IMPLEMENTATION_DECISION-FOREST-004: gráficos em HTML/CSS/SVG sem biblioteca nova;
valores permanecem string/bigint. Apenas a razão limitada de geometria vira Number.
Não existem linhas temporais porque o DTO não fornece buckets de tempo.
