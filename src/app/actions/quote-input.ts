import "server-only";
import { parseMoneyMinor } from "../../server/finance/money";
export function field(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== "string") return "";
  return value;
}
export function brlInput(value: string): string {
  const match = /^(\d+)(?:,(\d{1,2}))?$/u.exec(value.trim());
  if (!match || !match[1]) throw Error("INVALID_PRICE");
  return parseMoneyMinor(
    (
      BigInt(match[1]) * 100n +
      BigInt((match[2] ?? "").padEnd(2, "0"))
    ).toString(),
  ).toString();
}
export function civilInput(instant: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const p = (type: Intl.DateTimeFormatPartTypes) => {
    const v = parts.find((p) => p.type === type)?.value;
    if (!v) throw Error("INVALID_QUOTE_VALIDITY");
    return v;
  };
  return `${p("year")}-${p("month")}-${p("day")}T${p("hour")}:${p("minute")}`;
}
export function parseCivilInput(value: string, zone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(value);
  if (!m) throw Error("INVALID_QUOTE_VALIDITY");
  const year = Number(m[1]),
    month = Number(m[2]),
    day = Number(m[3]),
    hour = Number(m[4]),
    minute = Number(m[5]),
    target = Date.UTC(year, month - 1, day, hour, minute);
  if (
    year < 2000 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    !Number.isFinite(target)
  )
    throw Error("INVALID_QUOTE_VALIDITY");
  let guess = target;
  for (let i = 0; i < 4; i++) {
    const local = civilInput(new Date(guess), zone),
      asUtc = Date.parse(local + ":00Z");
    guess += target - asUtc;
  }
  if (civilInput(new Date(guess), zone) !== value)
    throw Error("INVALID_LOCAL_TIME");
  for (const minutes of [-120, -90, -60, -30, 30, 60, 90, 120])
    if (civilInput(new Date(guess + minutes * 60000), zone) === value)
      throw Error("AMBIGUOUS_LOCAL_TIME");
  return new Date(guess).toISOString();
}
export function quoteErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  const messages: Record<string, string> = {
    STALE_VERSION: "O orçamento mudou. Confira os dados e tente novamente.",
    QUOTE_PDF_NOT_READY:
      "O PDF ainda está sendo preparado. Atualize em instantes.",
    QUOTE_INELIGIBLE: "Esta revisão não está disponível para aceite.",
    SERIES_ALREADY_ACCEPTED:
      "Este orçamento já foi aceito. Crie outra oportunidade para um novo compromisso.",
    INVALID_PRICE: "Informe o valor em reais, por exemplo 125,50.",
    INVALID_LOCAL_TIME:
      "O horário escolhido não existe neste fuso. Escolha outro.",
    AMBIGUOUS_LOCAL_TIME: "O horário é ambíguo neste fuso. Escolha outro.",
    OBJECT_QUOTA_EXCEEDED: "Não há espaço disponível para este arquivo.",
    UNREPRESENTABLE_QUOTE_TEXT:
      "O texto contém um caractere que o PDF não representa. Revise o texto.",
    INVALID_QUOTE_SNAPSHOT:
      "Inclua ao menos um item e confira os dados do orçamento.",
  };
  return (
    messages[code] ??
    "Não foi possível concluir. Confira os dados, atualize a página e tente novamente."
  );
}
