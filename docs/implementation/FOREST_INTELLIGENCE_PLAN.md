# FOREST — Forest Intelligence, plano visual v1.0

Autorização: pedido direto do usuário em 30/10/2026 e prompt visual anexado.
Base limpa: `40b085079acf379ffcd9d9f01e2653d69bcad6c3`, posterior a M14 e com
copiloto real COP-1–3. Plano principal: `docs/implementation/06_IMPLEMENTATION_PLAN.md`
v1.1-final, SHA256 LF `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d`.
Complementa FRONTEND_DIRECTION/UI_M11_INTEGRATION_PLAN; não reclassifica milestones.

Contratos: Freeze princípios 3/4/8, §§5–8/15–17; domínio E01/E02 e escopo
OWNER/MANAGER/WORKER; schema USER e isolamento; MC-001–044 permanecem somente
leitura; AMENDMENT-AI-001 e AI_COPILOT_PLAN preservados integralmente.

| Item     | Dependência e objetivo         | Superfície permitida                          | Aceite                                                                       |
| -------- | ------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------- |
| FOREST-0 | preflight, inventário, preview | docs/status, harness local                    | base/contratos, acesso sintético verificável e captura antes                 |
| FOREST-1 | 0; tokens e tema               | globals.css, root layout, componentes de tema | Claro/Escuro/Sistema persistidos, sem flash, sem alterar sessão              |
| FOREST-2 | 1; shell, ícones e navegação   | brand, workspace-shell, CSS                   | ícones únicos, foco, menu mobile, navegação existente                        |
| FOREST-3 | 2; identidade e home           | JabotiAsciiScene, home, CSS                   | ASCII autoral decorativo, pausa/reduced motion, filas e fontes preservadas   |
| FOREST-4 | 3; copiloto e módulos          | copilot-panel, CSS compartilhado              | fluxo real/propostas/providers preservados, abas e superfícies coerentes     |
| FOREST-5 | 4; revisão e validação         | testes UI, evidência, docs/status             | static/unit/build, browser real, screenshots claro/escuro e 320/390/768/1440 |

Sem objetos de banco, migrations, servidor de domínio, queries, fórmulas,
prompts/tools, dependências novas, dados inventados na UI, push/merge/deploy.
Ambiente de mutações/testes exclusivo; preview existente não será resetado.
Coordenador único escritor; scout e revisor somente leitura, conforme AGENTS §17.

## Decisões de implementação

- IMPLEMENTATION_DECISION-FOREST-001: tema local ao dispositivo, chave independente
  dos dados de tenant; bootstrap antes da hidratação e listener de preferência do
  sistema; nenhuma dependência adicional. Compatibilidade: guias instalados
  Next16.3.5 `preventing-flash-before-hydration` e `use-client` consultados.
- IMPLEMENTATION_DECISION-FOREST-002: ASCII próprio em SVG pré-renderizado;
  quatro camadas de caracteres, CSS em passos lentos somente em desktop e pausa
  por visibilidade. Sem Canvas/RAF/DPR ou listeners de ponteiro; custo menor,
  resolução vetorial e fallback estático idêntico. Nenhuma imagem/código externo.
- Referências consultadas em 30/10: screenshot DeepOcean fornecida pelo usuário,
  [template](https://www.framer.com/marketplace/templates/deepocean/),
  [Linear 2024](https://linear.app/now/how-we-redesigned-the-linear-ui) e
  [Linear 2026](https://linear.app/now/behind-the-latest-design-refresh).
  Composição, espaço e hierarquia são inspiração; nenhum asset é importado,
  portanto nenhuma licença do template é necessária para o código produzido.
