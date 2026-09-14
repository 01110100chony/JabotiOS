# PATCH RESOLUTION LOG — ARCHITECTURE CANDIDATE v1.1

**Target:** `ARCHITECTURE_CANDIDATE_v1.1.md`  
**Review scope:** somente `PATCH-001` a `PATCH-009` de `ARCHITECTURE_CROSS_AUDIT_v1.md`  
**Purpose:** targeted re-review; detalhes encaminhados ao Detailed Schema não reabrem decisões arquiteturais.

| Finding | Status | Resolution applied | Candidate v1.1 location |
|---|---|---|---|
| FIN-001 | `RESOLVED` | Fechadas as equações `G/R/A/U`, limites por allocation/reversal, regra de `x`, atomicidade, write-off/adjustment, restauração e locks comuns a todos os writers. | §§7, 9.3–9.4, 17, 21, 24–25 |
| TENANT-001 | `RESOLVED` | Definidos modos User/Public Capability/System, origem confiável do tenant, contexto SQL fail-closed, role runtime sem bypass e escopo distinto para tasks de plataforma. | §§8, 10, 12, 16–17 |
| TENANT-002 | `RESOLVED` | Storage agora autoriza cada operação por role/assignment/visibilidade, reserva upload e sela objetos READY; correção cria objeto novo. | §§8, 11, 16–17 |
| TENANT-003 | `RESOLVED` | Cache privado exige autenticação anterior, chave por organization+permission scope e dados PWA namespaced/limpos. | §§8, 13, 16–17 |
| FIN-002 | `RESOLVED` | Separadas event identity e payment identity canônica; manual+PSP ambíguo vai à reconciliação sem dupla contabilização. | §§9.5, 10, 12, 21 |
| FIN-003 | `RESOLVED` | Separadas confirmação, settlement, fee, disputa, reversal efetivo e restauração; removida promessa de net cash completo. | §§7, 9.5–9.6, 10, 13 |
| QUOTE-001 | `RESOLVED` | Nova revisão torna anterior inelegível; aceite coordena série e valida expiração; snapshot/PDF são preservados; conversão é exclusiva e idempotente. | §§6.2–6.3, 7, 21–22 |
| FIELD-001 | `DEFERRED_TO_DETAILED_SCHEMA` | Freeze fixa zero visits apenas em preparação, no-show sem entrega e novo job vinculado como default de retorno; campos/guards finais seguem ao schema. | §§7, 14, 22, 24 |
| TEXTILE-001 | `RESOLVED` | Conservação ocorre por item+unidade; good é por operação; saldo pronto, rework, correção, skip e entrega parcial possuem contrato mínimo. | §§7, 14, 21–22 |
| REC-001 | `DEFERRED_TO_DETAILED_SCHEMA` | Freeze fixa nominal_due_date imutável, snoozed_until separado, conversão exclusiva e edição prospectiva; DDL/intervalos finais seguem ao schema. | §§7, 13, 22 |
| ASYNC-001 | `RESOLVED` | Adicionados claim token/generation, finalização condicional, budgets, retry terminal, replay auditado, resultado externo incerto e inbox atômica/idempotente. | §§10, 12, 17, 21–23 |
| ANALYTICS-001 | `DEFERRED_TO_DETAILED_SCHEMA` | Freeze fixa fato/data/timezone/coorte e separa fluxo de saldo; SQL, goldens e janelas finais seguem ao schema. | §§9.6, 13, 22, 24 |
| OPS-001 | `RESOLVED` | Backup de objetos tornou-se processo contínuo com catálogo, frequência, manifest, alerta, restore DB↔Storage e reconciliação pós-restore. | §§11, 16–17, 23 |
| DOC-001 | `RESOLVED` | Consolidada cardinalidade job 0:N em preparação, três roles como FREEZE NOW e quote series como identidade coordenada com forma física deixada ao schema. | §§2.2, 6.1–6.2, 7–8, 20–22 |
| MONEY-001 | `DEFERRED_TO_DETAILED_SCHEMA` | Freeze exige minor units, arredondamento único, limites e transporte TypeScript exato; algoritmo/escala final seguem ao schema. | §§6.3, 9.4, 22 |
| SCOPE-001 | `RESOLVED` | Expense completo, planejamento/competência/AP e net cash foram removidos da baseline; material cost permanece apenas dado operacional opcional. | §§5, 9.1, 13, 21, 26 |
| BILLING-001 | `RESOLVED` | Preservada separação Platform Billing & Access; subscription/events/checkout/trial automático foram diferidos e V1 mantém somente acesso/plano/limites administrativos. | §§5, 9.1, 21, 26 |
| STORAGE-001 | `RESOLVED` | Retirada garantia implícita de segurança por MIME; adicionados limits de decode/processamento, quota reservada, entrega sem preview ativo e sanitização/scanner condicionais. | §§11, 16–17 |
| PRIVACY-001 | `RESOLVED` | Fatos/dedupe mínimos foram separados do raw payload; definidos redaction, acesso, retenção, purge e reaplicação de policy após restore. | §§10–11, 16–17, 21 |

**Targeted re-review check:** confirmar o texto de FIN-001 e verificar somente se cada linha acima está refletida sem contradição em `ARCHITECTURE_CANDIDATE_v1.1.md`.
