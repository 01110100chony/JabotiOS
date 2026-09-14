# Tese Congelada — Field Service + Textile Operations OS
## Documento-base de negócio, mercado, GTM e escopo do MVP
**Região inicial:** Apucarana / Vale do Ivaí / Norte do Paraná  
**Status:** escopo de negócio congelado para validação e MVP  
**Data-base:** setembro de 2026  
**Observação:** a arquitetura técnica abaixo é apenas uma hipótese recomendada e **não está congelada**. Ela deverá passar por planejamento técnico separado antes da implementação.

---

# 1. Resumo executivo

A tese inicial é construir um **SaaS vertical B2B**, simples e mobile-first, para pequenas empresas e prestadores que executam serviços técnicos, manutenção, instalação e trabalhos operacionais recorrentes.

O produto **não deve nascer como ERP generalista para pequenas empresas**.

O posicionamento inicial recomendado é:

> **Um sistema simples para organizar orçamentos, serviços, equipe, cobranças e recorrência — do primeiro contato ao pagamento.**

O primeiro mercado-alvo será composto por dois grupos próximos:

1. **Prestadores e pequenas empresas de serviços de campo**
   - manutenção geral;
   - elétrica;
   - climatização;
   - energia solar;
   - segurança eletrônica / instalação de câmeras e alarmes;
   - assistência técnica;
   - construção, pequenas reformas e equipes de execução;
   - hidráulica, limpeza especializada, dedetização, piscinas, portões, telecom e serviços adjacentes.

2. **Serviços e pequenas empresas do ecossistema têxtil/confecção de Apucarana**
   - facções;
   - costura terceirizada;
   - corte;
   - bordado;
   - estamparia/silk;
   - personalização;
   - acabamento;
   - produção sob encomenda;
   - uniformes;
   - pequenos fornecedores e prestadores da cadeia de confecção.

A hipótese de expansão de longo prazo é:

**SaaS vertical → base regional de prestadores/empresas → rede B2B → marketplace → integrações com oportunidades privadas e públicas.**

O marketplace **não faz parte do MVP**.

---

# 2. Decisões congeladas

## 2.1. Tese principal

**SaaS de nicho primeiro > ERP generalista primeiro.**

O mercado inicial deve ser relativamente estreito, porém grande o suficiente para permitir expansão regional.

A vantagem é obter:

- linguagem comercial específica;
- onboarding simples;
- workflow comum entre clientes;
- menor complexidade técnica;
- menor concorrência frontal com grandes ERPs;
- ROI mais fácil de demonstrar;
- possibilidade de cobrar recorrência;
- possibilidade de crescimento por indicação local.

---

## 2.2. Tipo de cliente inicial

### ICP primário

Pequena empresa ou prestador que:

- execute serviços para clientes residenciais ou empresariais;
- tenha entre aproximadamente **1 e 20 trabalhadores**;
- faça vários atendimentos ou ordens por mês;
- envie orçamentos com frequência;
- organize parte da operação por WhatsApp, papel ou planilha;
- tenha dificuldade em acompanhar serviços, cobranças, retornos ou manutenção recorrente;
- já tenha volume suficiente para sentir custo administrativo;
- aceite pagar para economizar tempo ou evitar perda de receita.

### ICP têxtil

Pequenas operações de confecção/serviço que trabalhem principalmente sob encomenda ou terceirização e tenham problemas como:

- pedidos espalhados em WhatsApp;
- dificuldade de acompanhar estágio do trabalho;
- prazos;
- cliente;
- quantidade;
- peças;
- materiais;
- responsável;
- entrega;
- cobrança;
- retrabalho;
- histórico de pedidos.

### Anti-ICP inicial

Evitar, na V1:

- empresas industriais com PCP complexo;
- grandes confecções que exigem MRP/BOM avançado;
- varejo com PDV e estoque como função central;
- supermercados;
- restaurantes;
- clínicas com prontuário;
- empresas que precisem substituir um ERP fiscal/contábil completo;
- clientes que exijam customizações exclusivas antes da validação do produto.

---

# 3. Por que este recorte faz sentido

## 3.1. Prestadores de serviços compartilham praticamente o mesmo workflow

Fluxo-base:

**Cliente → necessidade → orçamento → aceite → agenda → execução → materiais → evidências → conclusão → cobrança → pós-venda/recorrência**

Isso aparece, com pequenas variações, em:

- elétrica;
- climatização;
- câmeras;
- assistência técnica;
- limpeza especializada;
- manutenção;
- pequenas reformas;
- energia solar;
- hidráulica;
- portões;
- dedetização;
- manutenção preventiva.

Portanto, vários nichos podem usar o mesmo produto sem necessidade de criar sete sistemas diferentes.

---

## 3.2. O têxtil entra como vertical adjacente, não como ERP industrial

A realidade de Apucarana justifica um segundo perfil de produto para confecção e serviços têxteis.

O fluxo pode ser modelado como:

**Cliente → orçamento/pedido → ordem de trabalho → etapas → responsável → materiais/quantidade → conclusão → entrega → cobrança**

O mesmo núcleo de `customers`, `quotes`, `jobs/orders`, `tasks`, `attachments`, `payments` e `history` pode ser reaproveitado.

### Regra de escopo

O sistema poderá atender **operações simples de serviço/produção sob encomenda**.

Não deverá tentar resolver na V1:

- PCP industrial completo;
- MRP;
- BOM complexa;
- planejamento de capacidade avançado;
- chão de fábrica industrial;
- fiscal completo;
- custos industriais detalhados;
- WMS.

---

# 4. Evidência de mercado local/regional

A tese tem boa compatibilidade com o ambiente local.

### Paraná

O Sebrae/PR informa em seu Panorama das Empresas de 2026 que **micro e pequenas empresas representam 94% dos negócios ativos no estado**, e que **serviços concentram o maior número de empresas**.

Fonte: Sebrae/PR — Panorama das Empresas no Paraná, 2026  
https://sebraepr.com.br/impulsiona/panorama-das-empresas-no-parana-julho-2026/

### Apucarana — dinamismo empresarial

Levantamento divulgado pela Prefeitura informa que **1.947 empresas foram abertas em Apucarana apenas no primeiro semestre de 2025**, sendo **72,4% MEIs**. Em todo 2024, foram 2.905 novas empresas.

Fonte: Prefeitura de Apucarana  
https://www.apucarana.pr.gov.br/site/prefeitura-apresenta-estudo-e-busca-solucoes-estrategicas-para-acelerar-crescimento-da-economia/

### Apucarana — setor de confecção

Em março de 2026, a Prefeitura informou, com base em levantamento da Secretaria Municipal de Indústria e Comércio em parceria com o Sebrae, **crescimento de 36,2% no número de empresas do setor de confecção entre 2020 e 2026**, com média aproximada de 158 novos negócios por ano.

Fonte: Prefeitura de Apucarana  
https://www.apucarana.pr.gov.br/site/apucarana-amplia-formalizacao-de-empresas-e-fortalece-setor-de-confeccao-com-mais-emprego-e-renda/

### Conclusão

O produto não depende de conquistar uma parcela grande do mercado estadual.

Uma base de dezenas ou poucas centenas de clientes locais/regionais já pode formar um negócio economicamente relevante.

---

# 5. Proposta de valor

## Mensagem externa recomendada

Evitar vender:

> “ERP”, “Business OS”, “plataforma de transformação digital” ou “software com IA”.

Preferir:

> **Do orçamento ao pagamento, em um só lugar.**

ou:

> **Organize seus serviços e faça seus clientes voltarem.**

ou:

> **Orçamentos, agenda, equipe, serviços e cobranças sem depender de planilhas e conversas perdidas no WhatsApp.**

Para o têxtil:

> **Do pedido à entrega: acompanhe clientes, ordens, etapas, prazos e cobranças em um só lugar.**

---

# 6. Problemas que o produto deve resolver

O MVP deve focar em dores monetizáveis:

- orçamento demorado;
- orçamento esquecido;
- cliente sem follow-up;
- agenda desorganizada;
- técnico sem saber o próximo serviço;
- dificuldade de acompanhar status;
- fotos e evidências espalhadas;
- falta de histórico do cliente;
- cobrança esquecida;
- inadimplência não acompanhada;
- manutenção periódica não reativada;
- falta de visão simples sobre serviços em aberto e dinheiro a receber;
- no têxtil: pedido/ordem sem rastreabilidade, etapas e prazo dispersos.

O software deve gerar percepção de ROI em uma destas formas:

1. **economiza tempo;**
2. **evita serviço perdido;**
3. **recupera orçamento;**
4. **acelera cobrança;**
5. **gera recompra/recorrência;**
6. **reduz retrabalho e esquecimento.**

---

# 7. Workflow congelado do MVP

## 7.1. Serviços de campo

```text
Lead/Cliente
    ↓
Orçamento
    ↓
Aceite
    ↓
Agenda
    ↓
Ordem de Serviço
    ↓
Responsável / Equipe
    ↓
Checklist + Fotos + Materiais + Notas
    ↓
Conclusão
    ↓
Cobrança / Recebimento
    ↓
Histórico
    ↓
Próxima manutenção / follow-up
```

## 7.2. Têxtil/confecção

```text
Cliente
    ↓
Orçamento / Pedido
    ↓
Ordem de Trabalho
    ↓
Quantidade / Modelo / Serviço
    ↓
Etapas
    ↓
Responsável
    ↓
Prazo
    ↓
Conclusão
    ↓
Entrega
    ↓
Cobrança
    ↓
Histórico / Recompra
```

---

# 8. Escopo funcional congelado da V1

## Essencial

- autenticação;
- organizações/workspaces;
- usuários e equipe;
- clientes;
- contatos;
- catálogo simples de serviços;
- orçamentos;
- itens do orçamento;
- PDF do orçamento;
- aceite simples;
- agenda;
- ordens de serviço / ordens de trabalho;
- status;
- responsável/equipe;
- checklists;
- fotos e anexos;
- notas;
- materiais utilizados de forma simples;
- valor final;
- contas a receber / recebido;
- dashboard operacional simples;
- histórico do cliente;
- recorrência / próxima manutenção;
- filtros e busca;
- UX mobile-first;
- permissões mínimas por organização.

## Perfil têxtil

Adicionar apenas o necessário para permitir:

- quantidade;
- tipo de peça/serviço;
- prazo;
- etapas;
- responsável;
- observações;
- anexos/referências;
- status;
- entrega.

Preferir **campos configuráveis** ou metadados antes de criar domínios totalmente separados.

---

# 9. Fora de escopo da V1

Não implementar inicialmente:

- ERP contábil;
- contabilidade;
- folha;
- fiscal completo;
- estoque/WMS completo;
- PCP industrial;
- MRP;
- BOM complexa;
- emissão fiscal sofisticada;
- Open Finance;
- marketplace;
- app iOS/Android nativo;
- roteirização avançada;
- geolocalização obrigatória;
- IA como função central;
- licitações;
- compras públicas automatizadas;
- assinatura eletrônica jurídica avançada;
- e-commerce;
- PDV;
- CRM enterprise;
- BI avançado.

Qualquer uma dessas funções deve entrar apenas após evidência concreta de demanda.

---

# 10. Diferencial funcional prioritário

Uma função de alto valor e baixa complexidade para o mercado de serviços é **recorrência**.

Exemplos:

- limpeza de caixa d'água;
- higienização de ar-condicionado;
- manutenção preventiva;
- inspeção elétrica;
- manutenção de câmeras;
- limpeza de placas solares;
- dedetização;
- piscina;
- portão;
- equipamentos.

Após o serviço, o sistema pode registrar uma próxima data recomendada e gerar tarefas/follow-ups.

Isso transforma o SaaS de “organizador” em **ferramenta de retenção e recompra**.

---

# 11. IA: posição no produto

IA não deve ser o produto.

Uso permitido na V1/V1.5:

- melhorar texto de orçamento;
- converter descrição informal em descrição profissional;
- resumir histórico;
- sugerir follow-up;
- auxiliar busca e preenchimento.

Exemplo:

Entrada:

> trocar 2 tomada arruma fio chuveiro

Saída:

> Substituição de duas tomadas elétricas e revisão das conexões do circuito destinado ao chuveiro.

IA deve ser **assistiva**, nunca uma dependência operacional central.

---

# 12. Modelo de negócio

## Receita principal

SaaS recorrente B2B.

Hipótese inicial de planos:

### Solo
**R$ 79–99/mês**

- 1 usuário;
- clientes;
- orçamentos;
- agenda;
- ordens;
- histórico.

### Pro
**R$ 179–249/mês**

- equipe;
- recorrência;
- financeiro operacional;
- automações;
- relatórios;
- recursos de comunicação.

### Equipe
**R$ 349–599/mês**

- mais usuários;
- técnicos;
- permissões;
- operação ampliada;
- automações avançadas.

Esses preços são hipóteses de validação, não preços congelados.

---

## Receita complementar

Possibilidades futuras:

- onboarding/implantação;
- migração/importação;
- usuário/técnico adicional;
- automação WhatsApp;
- emissão fiscal;
- integrações;
- assinatura de plano anual;
- white-label/parcerias;
- marketplace/comissão no longo prazo.

### Onboarding

Pode existir implantação entre aproximadamente **R$300 e R$1.000+**, dependendo do porte e do serviço prestado.

O objetivo é entregar um ambiente já configurado, não um login vazio.

---

# 13. Cenários simples de receita

Usando ticket médio ilustrativo de **R$200/mês**:

| Clientes | MRR ilustrativo |
|---:|---:|
| 10 | R$2.000 |
| 25 | R$5.000 |
| 50 | R$10.000 |
| 100 | R$20.000 |
| 250 | R$50.000 |
| 500 | R$100.000 |

Isso é receita bruta hipotética, não projeção garantida.

O objetivo inicial não deve ser 500 clientes.

Milestones melhores:

**3 usuários reais → 10 pagantes → 30 pagantes → 100 pagantes.**

---

# 14. Estratégia de validação

O fundador já possui acesso informal a prestadores e pessoas conectadas ao setor.

Isso reduz a necessidade de uma fase longa de pesquisa de mercado.

## Antes/durante a implementação

Fazer somente **sanity checks rápidos** com 2–5 pessoas próximas:

- como fazem orçamento;
- como marcam serviço;
- onde registram cliente;
- como cobram;
- como guardam fotos;
- como lembram manutenção;
- quais informações precisam numa OS;
- no têxtil: como acompanham pedido, etapas e entrega.

O objetivo é evitar construir fluxos obviamente errados.

Não é necessário transformar isso em aquisição comercial agora.

---

# 15. Go-to-market recomendado

## Ordem

```text
MVP
↓
3–5 conhecidos usando
↓
correções
↓
cases e métricas
↓
networking institucional
↓
10 clientes pagos
↓
30 clientes
↓
expansão regional
```

Não chegar a aceleradoras somente com uma ideia.

Idealmente chegar com:

- produto funcionando;
- usuários;
- número de ordens processadas;
- feedback;
- métricas;
- depoimentos;
- algum cliente pagante.

---

# 16. Rede local de aceleração e distribuição

## 16.1. Sebrae/PR / Sebrae Apucarana

Uso recomendado:

- validação de modelo;
- mentorias;
- contato com empresas;
- eventos;
- capacitação;
- aproximação com empresários;
- possíveis programas para startups;
- apoio na formalização e gestão.

O Sebrae/PR mantém portfólio para empresas em fase de ideação e início, incluindo soluções para startups.

Fonte:
https://sebraepr.com.br/momento/iniciando-um-negocio/

### Pedido ideal

Não pedir “investimento”.

Propor:

> “Estamos selecionando pequenas empresas locais para um piloto de digitalização de orçamento, operação e cobrança.”

---

## 16.2. sprinT — Incubadora da UTFPR

A UTFPR possui seleção de empreendimentos em fluxo contínuo em 2026 e existe seleção específica da sprinT-AP no campus Apucarana.

Potenciais benefícios:

- incubação;
- legitimidade;
- mentoria;
- professores;
- networking;
- apoio empresarial;
- conexão com ecossistema;
- espaço e eventos;
- recrutamento de futuros colaboradores/estagiários.

Fontes:

https://www.utfpr.edu.br/editais/relacoes-empresariais-e-comunitarias/reitoria/edital-diragi-no-01-2026-selecao-de-empreendimentos-para-a-incubadora-sprint-da-utfpr

https://www.utfpr.edu.br/editais/relacoes-empresariais-e-comunitarias/apucarana/edital-de-chamada-publica-selecao-de-fluxo-continuo-no-004-2024-direc-ap

---

## 16.3. Conecta Apucarana

O Conecta foi criado para estimular inovação, startups, novos negócios, incubadoras e conexões entre empresas, universidades, poder público e demais atores.

Em 2026 continua ativo e integrado à governança local de inovação.

Uso recomendado:

- apresentação do case;
- networking;
- eventos;
- contato com empresários;
- aproximação com prefeitura;
- visibilidade;
- possíveis pilotos;
- conexão com parceiros.

Fontes:

https://www.acianet.com.br/

https://www.apucarana.pr.gov.br/site/conecta-apucarana-propoe-incentivo-a-inovacao/

---

## 16.4. ACIA — Associação Comercial, Industrial e de Serviços de Apucarana

A ACIA é particularmente valiosa porque concentra empresas e relacionamento empresarial local e também está ligada ao Conecta.

Uso recomendado:

- acesso a associados;
- apresentações;
- eventos;
- networking;
- piloto coletivo;
- palestras sobre digitalização de serviços;
- parcerias de indicação;
- coleta de dores de setores específicos.

Fonte:
https://www.acianet.com.br/

### Estratégia

Uma apresentação para 20–30 empresários pode ter mais valor que dezenas de cold calls isoladas.

---

## 16.5. Compra Apucarana

O Programa Compra Apucarana busca ampliar a participação de micro e pequenas empresas locais e regionais nas compras públicas municipais.

Ele **não deve integrar o MVP**, mas é relevante como canal futuro.

Possibilidades posteriores:

- alertas;
- organização documental;
- acompanhamento de oportunidades;
- checklist de participação;
- gestão do pipeline de propostas;
- conexão entre operação do prestador e oportunidades públicas.

O programa inclui tratamento diferenciado para MPEs locais/regionais e possui ações em parceria com Sebrae/PR.

Fontes:

https://compra.apucarana.pr.gov.br/sobre-o-programa/

https://compra.apucarana.pr.gov.br/quero-vender/pessoa-fisica-e-mei/

---

## 16.6. Sandbox Regulatório / fomento municipal

Em agosto/setembro de 2026, Apucarana lançou ambiente regulatório de testes e edital de fomento à inovação.

O anúncio divulgado pela Prefeitura e pelo Sebrae menciona **R$280 mil disponíveis** para iniciativas de inovação.

Isso pode ser relevante caso o produto evolua para solução com impacto municipal, rede de prestadores, digitalização de pequenos negócios ou integração inovadora com serviços locais.

Fontes:

https://www.apucarana.pr.gov.br/site/apucarana-cria-ambiente-para-startups-testarem-solucoes-aplicadas-a-realidade-e-anuncia-fomento-de-r280-mil-para-iniciativas-de-inovacao-aplicadas-no-municipio/

https://pr.agenciasebrae.com.br/inovacao-e-tecnologia/apucarana-anuncia-sandbox-regulatorio-e-edital-de-fomento-a-inovacao/

---

## 16.7. Sala do Empreendedor

Pode funcionar como porta complementar para compreender MEIs/MEs locais e políticas municipais.

Fonte:
https://www.apucarana.pr.gov.br/saladoempreendedor/

---

## 16.8. Ecossistema adicional

O próprio Conecta reúne ou já reuniu atores como:

- Prefeitura;
- Sebrae;
- ACIA;
- UTFPR;
- Unespar;
- FAP;
- UFPR Jandaia do Sul;
- Senai / Sistema Fiep;
- Senac;
- Sicoob;
- empresas locais.

Esses atores podem ser avaliados como canais, parceiros, mentores ou potenciais clientes/indicadores.

---

# 17. Como apresentar o projeto para instituições

Evitar:

> “Eu fiz um ERP com IA.”

Usar:

> **“Estamos criando uma plataforma simples para digitalizar a operação de pequenos prestadores e empresas locais, começando por orçamento, ordens, equipe, cobrança e recorrência. O objetivo é reduzir trabalho administrativo e aumentar retenção de clientes.”**

Quando houver usuários:

> **“Já temos X empresas utilizando, Y ordens processadas e Z resultado observado. Queremos ampliar um piloto regional.”**

O segundo discurso é muito mais forte.

---

# 18. Estratégia comercial inicial

## Canal 1 — rede pessoal e indicação

Provavelmente o canal mais importante na primeira etapa.

- familiares;
- prestadores conhecidos;
- fornecedores;
- clientes desses prestadores;
- contadores;
- empresas parceiras;
- indicações.

Objetivo: primeiros 3–10 clientes.

---

## Canal 2 — parceria institucional

- Sebrae;
- ACIA;
- Conecta;
- sprinT;
- eventos;
- Sala do Empreendedor;
- Senai/Fiep;
- associações de setores.

Objetivo: sair de 10 para dezenas de empresas e construir legitimidade.

---

## Canal 3 — contadores

Contadores conhecem dezenas ou centenas de pequenos empresários.

Uma parceria de indicação pode ter forte poder de distribuição.

---

## Canal 4 — conteúdo e SEO local

Criar páginas específicas:

- sistema para eletricistas;
- sistema para empresa de ar-condicionado;
- ordem de serviço para manutenção;
- software para instaladores de câmeras;
- gestão para assistência técnica;
- sistema para facção;
- gestão de pedidos para estamparia/bordado;
- sistema para pequenas confecções.

O backend pode ser o mesmo, enquanto a mensagem comercial é vertical.

---

# 19. Tráfego pago

Tráfego pago **não deve ser o canal inicial principal**.

Primeiro provar:

- conversão;
- ticket;
- retenção;
- onboarding;
- mensagem;
- nicho.

Depois testar:

### Google Ads

Alta intenção:

- “sistema ordem de serviço”
- “software empresa ar condicionado”
- “programa para eletricista”
- “sistema assistência técnica”
- “sistema para confecção pequena”

### Meta Ads

Melhor para:

- remarketing;
- reconhecimento;
- depoimentos;
- demonstrações;
- conteúdo educativo.

### Regra

Não aumentar mídia paga enquanto não houver evidência de que:

**LTV > CAC com margem confortável.**

---

# 20. Outras formas de aumentar engajamento e aquisição

- programa de indicação;
- desconto por plano anual;
- onboarding presencial/local;
- importação gratuita na fase inicial;
- depoimentos em vídeo;
- cases;
- “cliente fundador”;
- eventos pequenos;
- workshops;
- demonstração em associações;
- parceria com contadores;
- parceria com fornecedores;
- WhatsApp comercial;
- blog/SEO vertical;
- vídeos curtos de fluxo;
- presença no Google Business;
- LinkedIn para B2B;
- Instagram para nichos locais;
- patrocínio seletivo de eventos do setor;
- parceria com cursos técnicos/Senai;
- landing pages por segmento.

---

# 21. Estratégia de produto para retenção

Recursos que aumentam switching cost de forma legítima:

- histórico de clientes;
- fotos;
- ordens antigas;
- recorrência;
- modelos de orçamento;
- catálogo de serviços;
- histórico financeiro;
- relatórios;
- equipe;
- automações.

A retenção deve ocorrer porque o produto vira parte da operação, não por aprisionamento artificial.

---

# 22. Arquitetura candidata — NÃO CONGELADA

A arquitetura deverá ser planejada separadamente.

Uma hipótese coerente para um MVP é:

### Frontend

- Next.js;
- TypeScript;
- React;
- design responsivo/mobile-first;
- PWA.

### Backend / dados

- PostgreSQL;
- Supabase ou backend equivalente;
- Auth;
- Storage;
- Row Level Security / controle por organização.

### Hospedagem

- Vercel ou plataforma equivalente.

### Modelo multi-tenant

Entidades principais podem incluir:

```text
organizations
memberships
users

customers
contacts

services

quotes
quote_items

jobs / service_orders
job_assignments
job_checklists
job_materials
job_attachments
job_events

appointments

receivables / payments

recurrences
notifications
```

### Modelo flexível

Campos específicos de segmentos podem inicialmente usar:

- templates;
- tipos de serviço;
- custom fields;
- JSONB;
- configurações por organização.

Evitar duplicar toda a arquitetura por setor.

---

# 23. Integrações candidatas futuras

Não congeladas:

- WhatsApp Business Platform;
- Pix/gateway de pagamentos;
- NFS-e;
- assinatura;
- e-mail transacional;
- calendário;
- maps/geocoding;
- Open Finance;
- APIs de IA;
- serviços públicos.

Cada integração deve entrar somente com justificativa econômica.

---

# 24. WhatsApp

O WhatsApp é estrategicamente importante, mas a integração oficial pode ser adicionada gradualmente.

V1 pode começar com:

- botão para abrir WhatsApp;
- texto pré-preenchido;
- compartilhamento de orçamento;
- link de cobrança.

Posteriormente:

- templates oficiais;
- lembretes;
- follow-up;
- notificações;
- recorrência.

A Meta exige consentimento apropriado para mensagens iniciadas pela empresa e utiliza modelos aprovados fora da janela de atendimento aplicável.

Fonte:
https://business.whatsapp.com/policy/preview?lang=pt_BR

---

# 25. Segurança e LGPD mínimas

Mesmo em MVP:

- isolamento rigoroso por tenant;
- princípio de menor privilégio;
- dados minimizados;
- HTTPS;
- secrets fora do código;
- backups;
- logs essenciais;
- política de privacidade;
- termos;
- rotina de exclusão/exportação;
- controle de acesso;
- auditoria de operações sensíveis;
- cuidado com anexos;
- rate limiting;
- validação de input.

Como o produto lidará com dados de clientes de terceiros, a LGPD deve fazer parte do desenho desde o início.

---

# 26. Custos técnicos iniciais

Os valores abaixo são apenas orçamento de referência.

## Desenvolvimento/protótipo

É possível testar grande parte do produto em tiers gratuitos.

Entretanto, o plano Hobby da Vercel é descrito pela empresa como voltado a projetos pessoais/não comerciais. Para operação comercial, considerar plano profissional.

### Vercel

- Hobby: USD 0;
- Pro: **USD 20/mês**, com crédito de uso incluído conforme política atual.

Fonte:
https://vercel.com/pricing

### Supabase

- Free: USD 0;
- Pro: **USD 25/mês**, com recursos adicionais, backups e compute base incluído na estrutura atual do plano.

Fonte:
https://supabase.com/pricing

### Base mínima de produção

Vercel Pro + Supabase Pro:

**aprox. USD 45/mês antes de impostos e uso excedente.**

Na cotação consultada em 14/09/2026, USD 45 equivalia a aproximadamente **R$230**, antes de impostos/taxas e variações cambiais.

---

## Outros custos possíveis

### Domínio
Baixo custo anual, dependendo de TLD/registrador.

### E-mail transacional
Pode iniciar em free tier e migrar para plano pago conforme volume.

### WhatsApp
Custo variável conforme modelo, categoria e volume de mensagens.

### Storage
Inicialmente pode caber na franquia do backend; fotos podem aumentar custo com o tempo.

### IA
Pode ser praticamente irrelevante no início se usada apenas como recurso assistivo.

### Monitoramento
Pode começar em free tier.

### Pagamentos
Normalmente custo variável por transação.

---

## Faixas práticas

### Piloto / poucos usuários
**~R$0–300/mês**, dependendo de planos e serviços escolhidos.

### MVP comercial pequeno
**~R$250–800/mês + custos variáveis**.

### Operação com dezenas/centenas de clientes
O custo passa a depender principalmente de:

- banco;
- armazenamento de fotos;
- mensagens;
- e-mail;
- compute;
- observabilidade;
- integrações.

O modelo deve manter margem bruta de SaaS elevada.

---

# 27. Uso de Codex/IA no desenvolvimento

Codex pode reduzir fortemente o custo de:

- CRUD;
- migrations;
- componentes;
- testes;
- APIs;
- refactors;
- autenticação;
- CI;
- documentação;
- dashboards;
- integrações.

Isso não elimina a necessidade de:

- revisão;
- segurança;
- testes;
- arquitetura;
- domínio;
- UX;
- validação.

O principal gargalo da empresa tende a migrar de **“programar o software”** para **“vender, implantar e reter”**.

---

# 28. Métricas que realmente importam

## Produto

- empresas ativas;
- usuários ativos;
- ordens por empresa;
- orçamentos enviados;
- conversão orçamento → serviço;
- tempo para criar orçamento;
- valores a receber;
- recorrências geradas;
- uso semanal/mensal.

## Negócio

- MRR;
- ARPA/ARPU;
- churn;
- CAC;
- payback;
- LTV;
- trial → paid;
- indicação;
- receita de implantação;
- ticket médio.

## Validação inicial

Mais importante que downloads:

1. **3 empresas usando de verdade;**
2. **10 clientes pagando;**
3. **retenção após alguns meses;**
4. **indicações espontâneas.**

---

# 29. Sinais de product-market fit local

Sinais positivos:

- usuário pede para cadastrar funcionário;
- usuário começa a registrar todos os serviços;
- cliente reclama quando sistema está indisponível;
- empresa recomenda para outra;
- empresa aceita pagar sem forte negociação;
- cliente pede integração em vez de questionar o valor básico;
- histórico vira parte do processo;
- recorrência gera serviço adicional.

Sinais negativos:

- usam apenas quando lembram;
- continuam duplicando tudo no papel;
- ninguém paga após piloto;
- todas as empresas pedem features completamente diferentes;
- principal motivação é somente “ajudar o estudante”;
- alta necessidade de suporte manual para tarefas básicas.

---

# 30. Moat potencial

No início, código não será o moat.

Possíveis vantagens defensáveis:

- distribuição local;
- relacionamento;
- onboarding;
- conhecimento dos workflows;
- casos de sucesso;
- dados estruturados da operação;
- templates por vertical;
- integração com ecossistema local;
- marca;
- rede de prestadores;
- marketplace posterior;
- parcerias;
- histórico de clientes no sistema.

A combinação:

**software + presença local + rede + dados + distribuição**

é mais difícil de copiar que apenas features.

---

# 31. Riscos principais

## Escopo

Maior risco: virar ERP genérico.

Mitigação:
- congelar V1;
- rejeitar features fora do workflow central.

## Customização

Cada empresa pode pedir algo diferente.

Mitigação:
- só generalizar pedido repetido;
- usar custom fields/templates;
- cobrar customização excepcional.

## Baixa disposição a pagar

Mitigação:
- focar empresas com volume;
- demonstrar ROI;
- cobrar implantação;
- não focar somente microprestador de baixa renda.

## Concorrência

Mitigação:
- especialização;
- UX;
- onboarding;
- presença local;
- simplicidade.

## Churn

Mitigação:
- recorrência;
- histórico;
- automações;
- onboarding;
- integração ao processo diário.

## Dependência do fundador

Mitigação:
- documentação;
- onboarding replicável;
- self-service gradual;
- suporte estruturado.

---

# 32. Evolução possível do negócio

## Fase A — SaaS vertical

Prestadores e empresas têxteis simples.

## Fase B — expansão regional

Apucarana → Vale do Ivaí → Arapongas → Londrina → Maringá e outras cidades.

## Fase C — múltiplos verticais próximos

Novos tipos de prestadores sem abandonar o core.

## Fase D — rede B2B

Empresas passam a encontrar/contratar prestadores cadastrados.

## Fase E — marketplace

B2B/B2C baseado em oferta já existente.

## Fase F — oportunidades públicas

Integrações/fluxos para compras e oportunidades governamentais.

Essa evolução deve ocorrer **somente se a tese SaaS funcionar por si só**.

---

# 33. Norte estratégico

A tese congelada é:

> **Construir um SaaS vertical, mobile-first e simples, inicialmente para prestadores e pequenas empresas de serviços técnicos/operacionais, com adaptação adjacente ao forte ecossistema têxtil/confecção de Apucarana. O produto deverá resolver o fluxo entre cliente, orçamento/pedido, execução, equipe, evidências, cobrança e recorrência.**

Não competir inicialmente como ERP.

Não construir marketplace inicialmente.

Não usar IA como justificativa principal.

Não desenvolver integrações complexas antes da validação.

Usar a vantagem local de:

- contatos diretos;
- Sebrae;
- ACIA;
- Conecta;
- UTFPR/sprinT;
- Sala do Empreendedor;
- Compra Apucarana;
- Sandbox/fomento;
- ecossistema têxtil.

O objetivo inicial é provar que pequenas empresas da região **usam e pagam** por uma ferramenta que simplifica sua operação.

---

# 34. Decisão final de escopo

## CONGELADO

**Produto:** SaaS vertical operacional.  
**Mercado:** prestadores/pequenas empresas de serviços + serviços têxteis/confecção simples.  
**Região inicial:** Apucarana e entorno.  
**Cliente:** operação pequena com dor administrativa real.  
**Core:** cliente → orçamento/pedido → trabalho → cobrança → recorrência.  
**Canal inicial:** rede pessoal + ecossistema empresarial/institucional.  
**Estratégia:** SaaS primeiro; marketplace depois, se houver tração.  
**Posicionamento:** simplicidade e resultado operacional, não “ERP” ou “IA”.

## NÃO CONGELADO

- framework;
- provedor cloud;
- banco;
- linguagem;
- design system;
- gateway;
- API de WhatsApp;
- fornecedor de IA;
- arquitetura detalhada;
- preços finais;
- nome/marca;
- estratégia fiscal;
- integrações;
- modelo de marketplace futuro.

Esses pontos devem passar por planejamento técnico/comercial separado.

---

# 35. Próximo artefato recomendado

Após este documento, o próximo passo técnico ideal é produzir um documento separado:

**`MVP_PRODUCT_REQUIREMENTS_AND_ARCHITECTURE.md`**

Ele deverá transformar esta tese em:

- personas;
- user journeys;
- requisitos funcionais;
- requisitos não funcionais;
- schema;
- RBAC;
- multi-tenancy;
- estados;
- telas;
- API;
- segurança;
- testes;
- deploy;
- roadmap de implementação.

A arquitetura só deve ser congelada nesse segundo estágio.

---

# Referências consultadas

1. Sebrae/PR — Panorama das Empresas no Paraná 2026  
   https://sebraepr.com.br/impulsiona/panorama-das-empresas-no-parana-julho-2026/

2. Prefeitura de Apucarana — abertura de empresas / cenário econômico  
   https://www.apucarana.pr.gov.br/site/prefeitura-apresenta-estudo-e-busca-solucoes-estrategicas-para-acelerar-crescimento-da-economia/

3. Prefeitura de Apucarana — setor de confecção 2026  
   https://www.apucarana.pr.gov.br/site/apucarana-amplia-formalizacao-de-empresas-e-fortalece-setor-de-confeccao-com-mais-emprego-e-renda/

4. Compra Apucarana  
   https://compra.apucarana.pr.gov.br/sobre-o-programa/

5. ACIA Apucarana  
   https://www.acianet.com.br/

6. Conecta Apucarana / Prefeitura  
   https://www.apucarana.pr.gov.br/site/conecta-apucarana-propoe-incentivo-a-inovacao/

7. sprinT UTFPR — fluxo contínuo 2026  
   https://www.utfpr.edu.br/editais/relacoes-empresariais-e-comunitarias/reitoria/edital-diragi-no-01-2026-selecao-de-empreendimentos-para-a-incubadora-sprint-da-utfpr

8. sprinT-AP — Campus Apucarana  
   https://www.utfpr.edu.br/editais/relacoes-empresariais-e-comunitarias/apucarana/edital-de-chamada-publica-selecao-de-fluxo-continuo-no-004-2024-direc-ap

9. Sandbox Regulatório / fomento Apucarana 2026  
   https://www.apucarana.pr.gov.br/site/apucarana-cria-ambiente-para-startups-testarem-solucoes-aplicadas-a-realidade-e-anuncia-fomento-de-r280-mil-para-iniciativas-de-inovacao-aplicadas-no-municipio/

10. Sebrae — Sandbox/fomento Apucarana  
    https://pr.agenciasebrae.com.br/inovacao-e-tecnologia/apucarana-anuncia-sandbox-regulatorio-e-edital-de-fomento-a-inovacao/

11. Vercel Pricing  
    https://vercel.com/pricing

12. Supabase Pricing  
    https://supabase.com/pricing

13. WhatsApp Business Policy  
    https://business.whatsapp.com/policy/preview?lang=pt_BR

---

**Fim do documento.**
