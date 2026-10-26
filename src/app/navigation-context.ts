const queryKeys = new Set([
  "page",
  "offset",
  "status",
  "customer",
  "prefix",
  "query",
  "search",
  "customerQuery",
  "customerOffset",
  "customerId",
  "overdue",
  "type",
  "cursor",
  "rulesAfter",
  "occurrencesAfter",
  "through",
  "request",
  "occurrence",
  "historyAfter",
  "historyType",
  "originKind",
  "originId",
  "originKey",
  "retryOperation",
  "sourceKind",
  "sourceId",
  "allocationOffset",
  "operationOffset",
  "historyOffset",
  "quantityItem",
  "quantityOperation",
  "quantityFilter",
  "quantityCursor",
  "quantityEvent",
  "eventCursor",
  "focusOperation",
  "returnTo",
]);
const transientKeys = new Set([
  "error",
  "result",
  "issued",
  "created",
  "updated",
]);
const modulePath =
  /^\/(?:customers|quotes|jobs|orders|receivables)(?:\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$|^\/(?:intake|recurrence|attention)$/iu;

/** Navigation metadata only. Every destination still authenticates its request. */
export function recordReturnPath(
  value: string | undefined,
  base: string,
): string | null {
  if (
    !value ||
    value.length > 2000 ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  )
    return null;
  try {
    const url = new URL(value, "http://navigation.invalid");
    if (
      url.origin !== "http://navigation.invalid" ||
      !(
        url.pathname === base ||
        (url.pathname.startsWith(base + "/") &&
          modulePath.test(url.pathname.slice(base.length)))
      )
    )
      return null;
    if (url.hash && !/^#[a-z][a-z0-9-]{0,100}$/iu.test(url.hash)) return null;
    const keys = [...url.searchParams.keys()];
    if (keys.length > 12) return null;
    for (const key of keys) {
      if (transientKeys.has(key)) {
        url.searchParams.delete(key);
        continue;
      }
      if (
        !queryKeys.has(key) ||
        url.searchParams.getAll(key).length !== 1 ||
        (url.searchParams.get(key)?.length ?? 0) >
          (key === "returnTo" ? 1600 : 500)
      )
        return null;
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
export function recordLink(
  destination: string,
  from: string | undefined,
  base: string,
): string {
  const target = recordReturnPath(destination, base);
  if (!target) throw Error("INVALID_RECORD_DESTINATION");
  const back = recordReturnPath(from, base);
  if (!back) return destination;
  const url = new URL(destination, "http://navigation.invalid");
  url.searchParams.set("returnTo", back);
  return url.pathname + url.search + url.hash;
}
export function recordReturnLabel(path: string, base: string): string {
  const parts = new URL(path, "http://navigation.invalid").pathname
    .slice(base.length)
    .split("/")
    .filter(Boolean);
  const detail = parts.length > 1;
  switch (parts[0]) {
    case "customers":
      return detail ? "Voltar ao cliente" : "Voltar à lista de clientes";
    case "quotes":
      return detail ? "Voltar ao orçamento" : "Voltar aos orçamentos";
    case "jobs":
      return detail ? "Voltar ao serviço" : "Voltar aos serviços";
    case "orders":
      return detail ? "Voltar à ordem" : "Voltar à produção";
    case "receivables":
      return detail ? "Voltar à obrigação" : "Voltar às contas a receber";
    case "intake":
      return "Voltar às demandas";
    case "recurrence":
      return "Voltar às recorrências";
    case "attention":
      return "Voltar às situações";
    default:
      return "Voltar à visão geral";
  }
}
