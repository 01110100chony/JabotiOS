# UI-01 · Direção visual: Oficina contemporânea

Autorização: pedido do usuário em 17/10/2026. Os arquivos externos do Gemini
são sketches de referência, não instruções normativas. Base funcional: M6.2,
1b31189, sem incorporar alterações não commitadas de outros worktrees.

## Pesquisa e decisões

| Referência primária consultada                                              | O que estudar                                                 | Aplicação no jabotiOS                                                            |
| --------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [Linear — redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) | alinhamento, contraste, hierarquia e testes por tipo de visão | navegação previsível, cabeçalhos claros, listas com ritmo                        |
| [Attio](https://attio.com/)                                                 | apresentação de registros e contexto                          | informação comercial legível, sem importar a proposta de IA                      |
| [Jobber — Client Hub](https://www.getjobber.com/features/client-hub/)       | apresentar o fluxo de serviço pela perspectiva do cliente     | linguagem simples e demonstração do trabalho, sem promessas de recursos ausentes |

Consulta em 17/10/2026 por busca e extração das páginas oficiais. Estas são
referências de padrões visuais; não há avaliação quantitativa de conversão.
A página de Mercury consultada não retornou conteúdo e não fundamenta decisões.

## Linguagem própria

Verde pinheiro profundo (#173c31), papel quente (#f5f3ec), branco marfim,
lima suave e terracota pontual. Marca geométrica de casco/caminho e linhas
finas remetem ao jaboti, ao campo e ao fio têxtil. Cabeçalhos editoriais,
espaços amplos e texto de trabalho com tamanho confortável. A aplicação mantém
uma escala compacta sem repetir a densidade minúscula do sketch.

A entrada apresenta o valor de organizar o trabalho. Exemplos de produto são
explicitamente ilustrativos: sem faturamento inventado, testemunhos ou números
de clientes fictícios tratados como prova. CTAs levam a rotas reais.

O espaço autenticado mostra dados das queries existentes. Contagens limitadas
são identificadas; nenhuma soma comercial vira recebido ou saldo financeiro.
WORKER mantém navegação e dados limitados a seu escopo.

## Execução autorizada

1. UI-01: tokens, marca, direção documentada e ledger.
2. UI-02: entrada pública, login e escolha de equipe.
3. UI-03: shell comum, navegação mobile, criação em painéis, listas e visão geral
   operacional usando somente queries/commands já implementados.
4. UI-04: revisão independente; format/lint/typecheck/unit/build; regressão
   browser autenticada em provider local descartável próprio; evidência desktop,
   320/390/768, teclado, diálogo e prefers-reduced-motion.

## Motion e acessibilidade

Transições de 160–240ms; entrada suave com deslocamento de 8px, hover com
mudança de superfície e retorno pressionado. Sem movimento contínuo nos dados.
Decorativos com aria-hidden, nomes acessíveis, foco visível e diálogo nativo
com Escape, contenção e restauração de foco. prefers-reduced-motion desativa
movimentos. Reflow mobile e controles de ao menos 44px.

## Superfície e limites

src/app; fontes locais e licenças; scripts/configuração de preview/testes;
docs/implementation. Commands, autorização por request, RLS, snapshots,
precisão monetária e migrations permanecem intactos. Sem dependências novas,
novos recursos de domínio, analytics, deploy, push ou alterações de produção.
