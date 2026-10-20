import { divide, type MetricUnit } from "./model";
export const groupLabels = {
  pilot: "Essenciais",
  finance: "Financeiro",
  commercial: "Orçamentos",
  field: "Serviços de campo",
  customers: "Clientes",
  recurrence: "Recorrências",
  textile: "Produção têxtil",
  all: "Todos",
} as const;
export const detailLabels: Readonly<Record<string, string>> = {
  principal: "Principal emitido",
  debits: "Débitos",
  credits: "Créditos",
  cancellations: "Cancelamentos",
  nonmonetary_correction_bridge:
    "Correção de registro posterior ao corte de saldo",
  refund: "Reembolsos",
  chargeback: "Chargebacks",
  other: "Outros estornos",
  gross_reversals: "Estornos brutos",
  restorations: "Restaurações",
  known_fee: "Taxas conhecidas",
  coverage_count: "Pagamentos com taxa conhecida",
  cohort_count: "Pagamentos da coorte",
  coverage_amount: "Principal com taxa conhecida",
  cohort_amount: "Principal da coorte",
  known_subtotal: "Subtotal com taxas conhecidas",
  gross_writeoff: "Baixas brutas",
  reversals: "Reversões",
  accepted: "Aceitas",
  sent: "Primeiros envios",
  total_minor: "Total dos primeiros envios",
  median_seconds: "Mediana em segundos",
  responded: "Respondidas",
  censored: "Aguardando resposta",
  sample_count: "Amostra",
  total_microseconds: "Soma em microssegundos",
  warranty_jobs: "Primeiros atendimentos em garantia",
  visits: "Visitas distintas",
  unassigned: "Visitas sem atribuição",
  display_unit: "Unidade de apresentação",
  repeat_customers: "Clientes com pelo menos dois serviços",
  served_customers: "Clientes atendidos",
  unattributed: "Sem origem de recorrência",
  nonrecurrence: "Aplicado fora da recorrência",
  unallocated: "Não alocado",
  net_principal: "Principal líquido no corte",
  orders_wip: "Ordens em execução",
  scope: "Escopo",
  pending_basis: "Pendência",
  passes_basis: "Passagens",
  final_basis: "Produção final",
  basis: "Base",
  orders_distinct: "Ordens com entrega no período",
  on_time: "Ordens no prazo",
  delivered_orders: "Ordens entregues integralmente",
  scope_reduced: "Ordens com redução de escopo",
  input: "Entrada",
  good: "Saída boa",
  loss: "Perda",
  pending: "Retrabalho pendente",
  unclassified: "Ainda sem classificação",
  wip: "Em andamento (inclui retrabalho)",
  original: "Plano original",
  agreed: "Quantidade acordada",
  processing_loss: "Perda em etapas",
  final_loss: "Perda final",
  total: "Total",
  passes: "Passagens",
  ready: "Pronto para entregar",
  final_good: "Produção final boa",
  delivered: "Entregue",
  amount: "Valor",
  identity: "Identidade",
  last_service: "Último serviço",
  seconds: "Pessoa-segundos",
  component: "Componente",
  operation_good: "Saída boa da etapa",
};
export function decimalUnits(value: string): bigint {
  if (!/^-?\d+(?:\.\d{1,6})?$/u.test(value))
    throw Error("INVALID_ANALYTICS_VALUE");
  const negative = value.startsWith("-"),
    [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  return (
    (negative ? -1n : 1n) *
    (BigInt(whole ?? "0") * 1000000n + BigInt(fraction.padEnd(6, "0")))
  );
}
function localized(value: string): string {
  const [whole, fraction] = value.split(".");
  if (!whole || !/^[-]?\d+$/u.test(whole)) return value;
  return `${BigInt(whole).toLocaleString("pt-BR")}${fraction ? "," + fraction : ""}`;
}
export function formatMetric(value: string | null, unit: MetricUnit): string {
  if (value === null)
    return unit === "QUANTITY"
      ? "Por item e unidade"
      : unit === "TIMESTAMP"
        ? "Por cliente"
        : "Sem base";
  if (unit === "BRL_MINOR") {
    const n = BigInt(value),
      absolute = n < 0n ? -n : n;
    return `${n < 0n ? "−" : ""}R$ ${(absolute / 100n).toLocaleString("pt-BR")},${String(absolute % 100n).padStart(2, "0")}`;
  }
  if (unit === "SECONDS" || unit === "PERSON_SECONDS")
    return `${localized(divide(String(decimalUnits(value)), "3600000000", 2) ?? "0")} ${unit === "PERSON_SECONDS" ? "pessoa-h" : "h"}`;
  if (unit === "PERCENT") return `${localized(value)}%`;
  return localized(value);
}
