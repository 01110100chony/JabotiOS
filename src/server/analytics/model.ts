export const metricCatalog = {
  "MC-001": [
    "finance",
    "Obrigações emitidas líquidas",
    "BRL_MINOR",
    "Fluxo no período",
  ],
  "MC-002": [
    "finance",
    "Recebido bruto",
    "BRL_MINOR",
    "Confirmações canônicas no período",
  ],
  "MC-003": [
    "finance",
    "Estornos líquidos",
    "BRL_MINOR",
    "Estornos menos restaurações no período",
  ],
  "MC-004": [
    "finance",
    "Recebido após estornos",
    "BRL_MINOR",
    "Fluxo no período; pode ser negativo",
  ],
  "MC-005": [
    "finance",
    "Recebido após taxas conhecidas",
    "BRL_MINOR",
    "Taxas atribuídas à coorte de confirmação; sem cobertura completa, sem total",
  ],
  "MC-006": [
    "finance",
    "Saldo a receber",
    "BRL_MINOR",
    "Saldo na data de corte; não é faturamento do período",
  ],
  "MC-007": [
    "finance",
    "Saldo vencido",
    "BRL_MINOR",
    "Vencimento anterior ao dia civil da data de corte",
  ],
  "MC-008": [
    "finance",
    "Baixas sem recebimento",
    "BRL_MINOR",
    "Baixas menos reversões no período",
  ],
  "MC-009": [
    "commercial",
    "Oportunidades criadas",
    "COUNT",
    "Uma série por oportunidade; inclui rascunhos",
  ],
  "MC-010": [
    "commercial",
    "Primeiros envios",
    "COUNT",
    "Primeiro envio da série no período",
  ],
  "MC-011": ["commercial", "Orçamentos aceitos", "COUNT", "Aceites no período"],
  "MC-012": [
    "commercial",
    "Oportunidades rejeitadas atualmente",
    "COUNT",
    "Resultado corrente da última revisão enviada; rejeição no período",
  ],
  "MC-013": [
    "commercial",
    "Conversão da coorte enviada",
    "PERCENT",
    "Primeiro envio no período; aceites até a data de conhecimento",
  ],
  "MC-014": [
    "commercial",
    "Ticket do primeiro orçamento",
    "BRL_MINOR",
    "Média do primeiro envio de cada série da coorte",
  ],
  "MC-015": [
    "commercial",
    "Tempo até primeira resposta",
    "SECONDS",
    "Coorte enviada; pendentes fora da duração média",
  ],
  "MC-016": [
    "field",
    "Serviços em aberto",
    "COUNT",
    "Situação atual; um serviço por compromisso",
  ],
  "MC-017": [
    "field",
    "Serviços concluídos",
    "COUNT",
    "Conclusão explícita no período",
  ],
  "MC-018": [
    "field",
    "Visitas na agenda",
    "COUNT",
    "Agenda atual para o período; agendadas ou em execução",
  ],
  "MC-019": [
    "field",
    "Visitas realizadas",
    "COUNT",
    "Conclusões no período; sem ausências",
  ],
  "MC-020": [
    "field",
    "Visitas sem comparecimento",
    "COUNT",
    "Encerramentos por ausência no período",
  ],
  "MC-021": [
    "field",
    "Primeiros atendimentos realizados",
    "COUNT",
    "Visitas FIRST concluídas no período",
  ],
  "MC-022": [
    "field",
    "Visitas de retorno realizadas",
    "COUNT",
    "Visitas RETURN dentro do mesmo serviço",
  ],
  "MC-023": [
    "field",
    "Ciclo dos serviços concluídos",
    "SECONDS",
    "Da liberação à conclusão; inclui pausas",
  ],
  "MC-024": [
    "field",
    "Carga agendada da equipe",
    "PERSON_SECONDS",
    "Agenda atual recortada ao período; pessoa-tempo, sem capacidade finita",
  ],
  "MC-025": [
    "customers",
    "Novos clientes cadastrados",
    "COUNT",
    "Cadastros criados no período; inclui arquivados",
  ],
  "MC-026": [
    "customers",
    "Clientes que retornaram",
    "COUNT",
    "Servidos no período com conclusão anterior ao início",
  ],
  "MC-027": [
    "customers",
    "Obrigações por cliente devedor",
    "BRL_MINOR",
    "Fluxo no período; identidade do devedor",
  ],
  "MC-028": [
    "customers",
    "Recebido por cliente pagador",
    "BRL_MINOR",
    "Fluxo líquido de estornos; identidade do pagador",
  ],
  "MC-029": [
    "customers",
    "Último serviço por cliente",
    "TIMESTAMP",
    "Última conclusão de serviço ou entrega integral conhecida",
  ],
  "MC-030": [
    "customers",
    "Clientes com serviços repetidos",
    "PERCENT",
    "Servidos no período com pelo menos duas conclusões até seu fim",
  ],
  "MC-031": [
    "recurrence",
    "Recorrências que pedem ação",
    "COUNT",
    "Pendências atuais; considera adiamento e timezone da ocorrência",
  ],
  "MC-032": [
    "recurrence",
    "Recorrências convertidas",
    "COUNT",
    "Conversões no período; uma por ocorrência",
  ],
  "MC-033": [
    "recurrence",
    "Recorrências dispensadas",
    "COUNT",
    "Dispensas explícitas no período",
  ],
  "MC-034": [
    "recurrence",
    "Obrigações atribuídas à recorrência",
    "BRL_MINOR",
    "Fluxo no período; origem comprovada e não atribuídos separados",
  ],
  "MC-035": [
    "recurrence",
    "Principal aplicado à recorrência",
    "BRL_MINOR",
    "Distribuição na data de corte e conhecimento; não é recebimento do período",
  ],
  "MC-036": [
    "textile",
    "Produção em andamento",
    "QUANTITY",
    "Saldo atual por item, unidade e operação; retrabalho incluído no WIP",
  ],
  "MC-037": [
    "textile",
    "Quantidade planejada e acordada",
    "QUANTITY",
    "Saldo atual por item/unidade; ordens não canceladas",
  ],
  "MC-038": [
    "textile",
    "Saída boa por etapa e final",
    "QUANTITY",
    "Histórico por item/unidade; final somente da última etapa aplicável",
  ],
  "MC-039": [
    "textile",
    "Perdas registradas",
    "QUANTITY",
    "Fluxo no período, inclusive ordens canceladas",
  ],
  "MC-040": [
    "textile",
    "Retrabalho pendente e passagens",
    "QUANTITY",
    "Pendência ativa atual e esforço de passagens no período separados",
  ],
  "MC-041": [
    "textile",
    "Quantidade pronta para entregar",
    "QUANTITY",
    "Saldo atual por item/unidade; ordens não canceladas",
  ],
  "MC-042": [
    "textile",
    "Quantidade entregue",
    "QUANTITY",
    "Fluxo no período, inclusive entregas parciais",
  ],
  "MC-043": [
    "textile",
    "Ordens entregues no prazo",
    "PERCENT",
    "Coorte integralmente entregue no período; prazo civil selado",
  ],
  "MC-044": [
    "textile",
    "Tempo até entrega integral",
    "SECONDS",
    "Da liberação à entrega integral; inclui pausas",
  ],
} as const;
export type MetricId = keyof typeof metricCatalog;
export type MetricGroup = (typeof metricCatalog)[MetricId][0];
export type MetricUnit = (typeof metricCatalog)[MetricId][2];
export type Detail = Readonly<Record<string, string | null>>;
export type Metric = Readonly<{
  id: MetricId;
  group: MetricGroup;
  label: string;
  unit: MetricUnit;
  basis: string;
  value: string | null;
  components: Detail;
  rows: readonly Detail[];
}>;
export type QueryParameters = [string, string, string, string, string, boolean];
export function metric(
  id: MetricId,
  value: string | null,
  components: Detail = {},
  rows: readonly Detail[] = [],
): Metric {
  const [group, label, unit, basis] = metricCatalog[id];
  return { id, group, label, unit, basis, value, components, rows };
}
/** Integer HALF_UP division; numerator/denominator remain available in the DTO. */
export function divide(n: string, d: string, places = 2): string | null {
  const numerator = BigInt(n),
    denominator = BigInt(d);
  if (denominator === 0n) return null;
  if (denominator < 0n) throw Error("INVALID_ANALYTICS_DENOMINATOR");
  const sign = numerator < 0n ? "-" : "",
    absolute = numerator < 0n ? -numerator : numerator;
  const scale = 10n ** BigInt(places),
    scaled = (absolute * scale * 2n + denominator) / (denominator * 2n);
  return `${scaled === 0n ? "" : sign}${scaled / scale}${places ? `.${(scaled % scale).toString().padStart(places, "0")}` : ""}`;
}
export function percentage(n: string, d: string): string | null {
  return divide((BigInt(n) * 100n).toString(), d);
}
export const workerMetricIds: readonly MetricId[] = [
  "MC-016",
  "MC-017",
  "MC-018",
  "MC-019",
  "MC-020",
  "MC-021",
  "MC-022",
  "MC-023",
  "MC-024",
  "MC-036",
  "MC-040",
];
export const pilotMetricIds: readonly MetricId[] = [
  "MC-004",
  "MC-006",
  "MC-007",
  "MC-016",
  "MC-018",
  "MC-031",
];
