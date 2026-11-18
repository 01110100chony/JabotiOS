import { Brand } from "@/app/components/brand";
import { CommandForm } from "@/app/components/command-form";
import { OperationKey } from "@/app/components/operation-key";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { getPublicPool } from "@/server/db/pool";
import { assertSameOriginAction } from "@/server/auth/session";
import {
  resolvePresentedQuoteCapability,
  acceptQuotePublic,
  publicAcceptanceReceipt,
} from "@/server/customers-sales/public-quote";
import {
  QuotePresentation,
  quoteStatusLabel,
} from "@/app/components/quote-presentation";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Orçamento",
  robots: { index: false, follow: false },
};
export default async function PresentedQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ receipt?: string; error?: string }>;
}) {
  const { token } = await params,
    { receipt, error } = await searchParams;
  if (!/^[A-Za-z0-9_-]{43}$/u.test(token)) notFound();
  const pool = getPublicPool();
  if (receipt) {
    const accepted = await publicAcceptanceReceipt(pool, token, receipt).catch(
      () => false,
    );
    if (!accepted) notFound();
    return (
      <main className="app-shell public-quote">
        <header className="public-quote-header">
          <Brand />
          <span>Um combinado claro. Um trabalho bem feito.</span>
        </header>
        <section className="workspace-card">
          <h1>Aceite registrado</h1>
          <p>
            A confirmação desta revisão foi preservada. Você pode fechar esta
            página.
          </p>
        </section>
      </main>
    );
  }
  const presented = await resolvePresentedQuoteCapability(pool, token).catch(
    () => null,
  );
  if (!presented) notFound();
  const operation = randomUUID();
  async function accept(form: FormData) {
    "use server";
    await assertSameOriginAction();
    const rawName = form.get("acceptorName"),
      rawReference = form.get("acceptorReference"),
      submittedOperation = form.get("clientOperationId");
    if (
      typeof submittedOperation !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
        submittedOperation,
      )
    )
      return { error: "accept_failed" };
    try {
      if (typeof rawName !== "string") throw Error("INVALID_ACCEPTOR");
      await acceptQuotePublic(getPublicPool(), {
        token,
        clientOperationId: submittedOperation,
        correlationId: randomUUID(),
        acceptorName: rawName,
        acceptorReference:
          typeof rawReference === "string" ? rawReference : null,
      });
    } catch {
      return { error: "accept_failed" };
    }
    return {
      error: "",
      nextOperationId: randomUUID(),
      redirectTo: `/q/${token}?receipt=${submittedOperation}`,
    };
  }
  return (
    <main className="app-shell public-quote">
      <header className="public-quote-header">
        <Brand />
        <span>Um combinado claro. Um trabalho bem feito.</span>
      </header>
      <header>
        <h1>Orçamento apresentado</h1>
        <p>{quoteStatusLabel(presented.status)}</p>
      </header>
      <QuotePresentation snapshot={presented.snapshot} />
      {presented.pdfReady ? (
        <a className="secondary-button" href={`/q/${token}/pdf`}>
          Baixar PDF
        </a>
      ) : (
        <p>O PDF está sendo preparado.</p>
      )}
      {error ? (
        <p role="alert">
          Não foi possível registrar o aceite. Atualize e confira a
          disponibilidade deste link.
        </p>
      ) : null}
      {presented.canAccept ? (
        <section className="workspace-card">
          <h2>Aceitar esta revisão</h2>
          <p>
            Confira os itens, valores e condições acima. A confirmação se refere
            exatamente a esta revisão.
          </p>
          <CommandForm
            action={accept}
            messages={{
              accept_failed:
                "Não foi possível registrar o aceite. Confira os dados e a disponibilidade deste link.",
            }}
            className="stack-form"
          >
            <OperationKey initialValue={operation} />
            <label htmlFor="acceptorName">Seu nome</label>
            <input
              id="acceptorName"
              name="acceptorName"
              required
              maxLength={200}
            />
            <label htmlFor="acceptorReference">Referência (opcional)</label>
            <input
              id="acceptorReference"
              name="acceptorReference"
              maxLength={512}
            />
            <button type="submit">Confirmar aceite</button>
          </CommandForm>
        </section>
      ) : null}
    </main>
  );
}
