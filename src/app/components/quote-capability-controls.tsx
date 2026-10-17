import { randomUUID } from "node:crypto";
import { generateQuoteCapabilityToken } from "@/server/customers-sales/quote-commands";
import {
  issueManagementQuoteLink,
  type CapabilityLinkState,
} from "@/server/customers-sales/quote-link-management";
import { QuoteLinkForm } from "./quote-link-form";
export function QuoteCapabilityControls({
  slug,
  quoteId,
  expiresAt,
}: {
  slug: string;
  quoteId: string;
  expiresAt: string;
}) {
  const viewToken = generateQuoteCapabilityToken(),
    acceptToken = generateQuoteCapabilityToken(),
    viewOperation = randomUUID(),
    acceptOperation = randomUUID();
  async function view(_previous: CapabilityLinkState, _form: FormData) {
    "use server";
    void _previous;
    void _form;
    return issueManagementQuoteLink({
      slug,
      quoteId,
      expiresAt,
      token: viewToken,
      operation: viewOperation,
      action: "VIEW_QUOTE",
    });
  }
  async function accept(_previous: CapabilityLinkState, _form: FormData) {
    "use server";
    void _previous;
    void _form;
    return issueManagementQuoteLink({
      slug,
      quoteId,
      expiresAt,
      token: acceptToken,
      operation: acceptOperation,
      action: "ACCEPT_QUOTE",
    });
  }
  return (
    <section className="workspace-card">
      <h2>Compartilhar orçamento</h2>
      <p>
        Os links valem até o vencimento desta revisão. O link de aceite permite
        uma única confirmação. Guarde o link gerado para compartilhar com o
        cliente.
      </p>
      <QuoteLinkForm action={view} label="Gerar link de visualização" />
      <QuoteLinkForm action={accept} label="Gerar link de aceite" />
    </section>
  );
}
