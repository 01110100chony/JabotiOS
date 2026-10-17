import type { QuoteSnapshot } from "@/server/files/quote-pdf";
import { formatBrl } from "@/server/files/quote-pdf";
export function QuotePresentation({ snapshot }: { snapshot: QuoteSnapshot }) {
  const date = new Intl.DateTimeFormat("pt-BR", {
    timeZone: snapshot.timezone,
    dateStyle: "short",
    timeStyle: "short",
  });
  return (
    <section
      className="workspace-card quote-presentation"
      aria-label="Orçamento apresentado"
    >
      <p className="eyebrow">{snapshot.organizationName}</p>
      <h2>
        {snapshot.publicNumber} · Revisão {snapshot.revisionNo}
      </h2>
      <p>
        <strong>{snapshot.customerName}</strong>
        {snapshot.customerDocument ? (
          <>
            <br />
            {snapshot.customerDocument}
          </>
        ) : null}
        {snapshot.customerAddress ? (
          <>
            <br />
            {snapshot.customerAddress}
          </>
        ) : null}
      </p>
      <p>
        Emitido em {date.format(new Date(snapshot.sentAt))} · Válido até{" "}
        {date.format(new Date(snapshot.validUntil))}
      </p>
      <ol className="quote-items">
        {snapshot.items.map((i) => (
          <li key={i.position}>
            <strong>
              {i.position}. {i.description}
            </strong>
            <p>
              {i.quantity.replace(".", ",")} {i.unit} ×{" "}
              {formatBrl(i.unitPriceMinor)} · Desconto{" "}
              {formatBrl(i.discountMinor)}
            </p>
            <p>
              Subtotal: <strong>{formatBrl(i.lineTotalMinor)}</strong>
            </p>
          </li>
        ))}
      </ol>
      <p className="quote-total">
        Total: <strong>{formatBrl(snapshot.totalMinor)}</strong>
      </p>
      {snapshot.terms ? (
        <>
          <h3>Condições</h3>
          <p>{snapshot.terms}</p>
        </>
      ) : null}
    </section>
  );
}
export function quoteStatusLabel(status: string) {
  const labels: Record<string, string> = {
    DRAFT: "Rascunho",
    SENT: "Emitido",
    ACCEPTED: "Aceito",
    REJECTED: "Recusado",
    SUPERSEDED: "Substituído",
    CANCELLED: "Cancelado",
    EXPIRED: "Expirado",
  };
  return labels[status] ?? "Indisponível";
}
