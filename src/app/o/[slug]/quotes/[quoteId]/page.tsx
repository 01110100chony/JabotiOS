import { quoteWorkContext } from "@/server/execution/work-context";
import { WorkRelations, RecordBack } from "@/app/components/work-relations";
import { recordLink } from "@/app/navigation-context";
import { OperationKey } from "@/app/components/operation-key";
import { CommandForm } from "@/app/components/command-form";
import { textileErrors } from "@/app/components/textile-controls";
import Link from "next/link";
import { QuoteCapabilityControls } from "@/app/components/quote-capability-controls";
import { notFound, redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import {
  presentedQuote,
  quoteLines,
  quoteSeriesHistory,
  quoteCapabilityMetadata,
  acceptedExecution,
  type QuoteLineRow,
} from "@/server/customers-sales/quote-queries";
import { getApplicationPool } from "@/server/db/pool";
import { parseQuoteSnapshot, formatBrl } from "@/server/files/quote-pdf";
import { civilInput, quoteErrorMessage } from "@/app/actions/quote-input";
import {
  createRevisionAction,
  editQuoteAction,
  addQuoteItemAction,
  editQuoteItemAction,
  removeQuoteItemAction,
  sendQuoteAction,
  rejectQuoteAction,
  cancelQuoteAction,
  acceptQuoteManualAction,
  retryQuotePdfAction,
  revokeQuoteLinkAction,
} from "@/app/actions/quotes";
import {
  QuotePresentation,
  quoteStatusLabel,
} from "@/app/components/quote-presentation";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { convertAcceptedQuoteToFieldAction } from "@/app/actions/field";
import { acceptedOperationalDescription } from "@/server/execution/field-lifecycle";
import { convertAcceptedQuoteToTextileAction } from "@/app/actions/textile";
import {
  TextileHidden,
  TextileRouteFields,
} from "@/app/components/textile-controls";
export const dynamic = "force-dynamic";
function Hidden({
  slug,
  quoteId,
  version,
}: {
  slug: string;
  quoteId: string;
  version: string;
}) {
  return (
    <>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="quoteId" value={quoteId} />
      <input type="hidden" name="expectedVersion" value={version} />
      <OperationKey initialValue={crypto.randomUUID()} />
    </>
  );
}
function price(value: string) {
  const n = BigInt(value);
  return `${n / 100n},${(n % 100n).toString().padStart(2, "0")}`;
}
function ItemFields({ line, next }: { line?: QuoteLineRow; next: number }) {
  const suffix = line?.id ?? "new";
  return (
    <>
      <label htmlFor={`description-${suffix}`}>Descrição do item</label>
      <textarea
        id={`description-${suffix}`}
        name="description"
        defaultValue={line?.description ?? ""}
        required
        maxLength={10000}
      />
      <label htmlFor={`position-${suffix}`}>Posição</label>
      <input
        id={`position-${suffix}`}
        name="position"
        type="number"
        min="1"
        step="1"
        defaultValue={line?.position ?? next}
        required
      />
      <label htmlFor={`unit-${suffix}`}>Unidade</label>
      <select
        id={`unit-${suffix}`}
        name="unit"
        defaultValue={line?.unit ?? "UN"}
      >
        <option value="UN">Unidade</option>
        <option value="M">Metro</option>
        <option value="KG">Quilograma</option>
        <option value="H">Hora</option>
        {line && !["UN", "M", "KG", "H"].includes(line.unit) ? (
          <option value={line.unit}>{line.unit}</option>
        ) : null}
      </select>
      <input
        type="hidden"
        name="quantityScale"
        value={line?.quantity_scale ?? 0}
      />
      <label htmlFor={`quantity-${suffix}`}>Quantidade</label>
      <input
        id={`quantity-${suffix}`}
        name="quantity"
        inputMode="decimal"
        defaultValue={
          line
            ? line.quantity
                .replace(/(\.\d*?[1-9])0+$|\.0+$/u, "$1")
                .replace(".", ",")
            : "1"
        }
        required
      />
      <label htmlFor={`price-${suffix}`}>Preço unitário (R$)</label>
      <input
        id={`price-${suffix}`}
        name="unitPrice"
        inputMode="decimal"
        defaultValue={price(line?.unit_price_minor ?? "0")}
        required
      />
      <label htmlFor={`discount-${suffix}`}>Desconto (R$)</label>
      <input
        id={`discount-${suffix}`}
        name="discount"
        inputMode="decimal"
        defaultValue={price(line?.discount_minor ?? "0")}
        required
      />
    </>
  );
}
export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; quoteId: string }>;
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const { slug, quoteId } = await params,
    { error: code, returnTo } = await searchParams;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(quoteId))
    notFound();
  const session = await requireVerifiedSession().catch(() => null);
  if (!session)
    redirect(
      `/login?next=${encodeURIComponent(`/o/${slug}/quotes/${quoteId}`)}`,
    );
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role !== "OWNER" && org.role !== "MANAGER")
    return (
      <main className="app-shell detail-page">
        <h1>Acesso negado</h1>
        <Link href={`/o/${org.slug}`}>Voltar</Link>
      </main>
    );
  const identity = { organizationId: org.id, verifiedUserId: session.userId },
    q = await presentedQuote(pool, { ...identity, quoteId });
  if (!q) notFound();
  const [lines, history, capabilities, execution] = await Promise.all([
    quoteLines(pool, { ...identity, quoteId }),
    quoteSeriesHistory(pool, { ...identity, seriesId: q.series_id }),
    quoteCapabilityMetadata(pool, { ...identity, quoteId: q.id }),
    acceptedExecution(pool, { ...identity, quoteId: q.id }),
  ]);
  const issued =
      q.presented_snapshot !== null
        ? parseQuoteSnapshot(q.presented_snapshot)
        : null,
    expired =
      q.status === "SENT" &&
      q.valid_until !== null &&
      q.valid_until.getTime() <= Date.now(),
    ready = q.pdf_status === "READY",
    error = quoteErrorMessage(code),
    path = `/o/${org.slug}/quotes/${q.id}`;
  const base = `/o/${org.slug}`,
    current = recordLink(`${base}/quotes/${quoteId}`, returnTo, base),
    workContext = await quoteWorkContext(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      quoteId,
    });
  return (
    <main className="app-shell detail-page">
      <ClientScopeCleaner scope={`${session.userId}:${org.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>{q.public_number}</h1>
          <p>
            Revisão {q.revision_no} ·{" "}
            <strong>{quoteStatusLabel(expired ? "EXPIRED" : q.status)}</strong>
          </p>
        </div>
        <Link href={`/o/${org.slug}/quotes`}>Orçamentos</Link>
      </header>
      <RecordBack
        base={base}
        returnTo={returnTo}
        fallback={`${base}/quotes`}
        label="Voltar à lista"
      />
      {workContext ? (
        <WorkRelations context={workContext} base={base} current={current} />
      ) : null}
      {q.status === "ACCEPTED" ? (
        <Link
          href={recordLink(
            `/o/${org.slug}/receivables?sourceKind=QUOTE&sourceId=${q.id}`,
            current,
            base,
          )}
        >
          Emitir obrigação
        </Link>
      ) : null}
      {error ? (
        <p role="alert" className="form-message">
          {error}
        </p>
      ) : null}
      <nav className="shell-nav" aria-label="Revisões">
        {history.map((r) => (
          <Link
            key={r.id}
            href={`/o/${org.slug}/quotes/${r.id}`}
            aria-current={r.id === q.id ? "page" : undefined}
          >
            Revisão {r.revision_no}
          </Link>
        ))}
      </nav>
      {q.status === "ACCEPTED" && execution ? (
        <section className="workspace-card">
          <h2 id="quote-conversion">Execução do orçamento aceito</h2>
          {execution.jobId ? (
            <Link
              href={recordLink(
                `${base}/jobs/${execution.jobId}`,
                current,
                base,
              )}
            >
              Abrir serviço convertido
            </Link>
          ) : execution.orderId ? (
            <Link
              href={recordLink(
                `${base}/orders/${execution.orderId}`,
                current,
                base,
              )}
            >
              Abrir ordem de produção convertida
            </Link>
          ) : (
            <>
              <CommandForm
                messages={{}}
                action={convertAcceptedQuoteToFieldAction}
                className="stack-form"
              >
                <input type="hidden" name="slug" value={org.slug} />
                <input
                  type="hidden"
                  name="acceptanceId"
                  value={execution.acceptanceId}
                />
                <input
                  type="hidden"
                  name="expectedVersion"
                  value={execution.version}
                />
                <OperationKey initialValue={crypto.randomUUID()} />
                <label htmlFor="execution-title">Título operacional</label>
                <input
                  id="execution-title"
                  name="title"
                  defaultValue={`Serviço ${q.public_number}`}
                  maxLength={200}
                />
                <label htmlFor="execution-description">
                  Instruções operacionais para a equipe
                </label>
                <textarea
                  id="execution-description"
                  name="description"
                  maxLength={10000}
                  defaultValue={
                    issued ? acceptedOperationalDescription(issued) : ""
                  }
                />
                <p>
                  O orçamento aceito preserva o escopo e os valores originais.
                </p>
                <button>Criar serviço do orçamento aceito</button>
              </CommandForm>
              <details>
                <summary>Converter para produção têxtil</summary>
                <CommandForm
                  messages={textileErrors}
                  action={convertAcceptedQuoteToTextileAction}
                  className="stack-form"
                >
                  <TextileHidden slug={org.slug} version={execution.version} />
                  <input
                    type="hidden"
                    name="acceptanceId"
                    value={execution.acceptanceId}
                  />
                  <label htmlFor="textile-title">Título da produção</label>
                  <input
                    id="textile-title"
                    name="title"
                    maxLength={200}
                    defaultValue={`Produção ${q.public_number}`}
                    required
                  />
                  <label htmlFor="textile-due">Prazo da produção</label>
                  <input id="textile-due" name="dueDate" type="date" required />
                  <TextileRouteFields prefix="quote-textile" />
                  <p>
                    Os itens e quantidades serão copiados do orçamento aceito.
                    Este aceite terá um único destino de execução.
                  </p>
                  <button>Criar produção do orçamento aceito</button>
                </CommandForm>
              </details>
            </>
          )}
        </section>
      ) : null}
      {q.status === "DRAFT" ? (
        <>
          <section className="workspace-card">
            <h2>Dados e condições</h2>
            <CommandForm
              messages={{}}
              action={editQuoteAction}
              className="stack-form"
            >
              <Hidden slug={org.slug} quoteId={q.id} version={q.version} />
              <label htmlFor="customerName">Cliente apresentado</label>
              <input
                id="customerName"
                name="customerName"
                defaultValue={q.customer_name_snapshot}
                maxLength={200}
                required
              />
              <label htmlFor="customerDocument">Documento apresentado</label>
              <input
                id="customerDocument"
                name="customerDocument"
                defaultValue={q.customer_document_snapshot ?? ""}
                maxLength={512}
              />
              <label htmlFor="customerAddress">Endereço apresentado</label>
              <textarea
                id="customerAddress"
                name="customerAddress"
                defaultValue={q.customer_address_snapshot ?? ""}
                maxLength={10000}
              />
              <label htmlFor="quoteTerms">Condições comerciais</label>
              <textarea
                id="quoteTerms"
                name="terms"
                defaultValue={q.terms}
                maxLength={10000}
              />
              <button type="submit">Salvar condições</button>
            </CommandForm>
          </section>
          <section className="workspace-card" aria-labelledby="items-title">
            <h2 id="items-title">Itens</h2>
            <ol className="quote-items">
              {lines.map((line) => (
                <li key={line.id}>
                  <strong>
                    {line.position}. {line.description}
                  </strong>
                  <p>
                    {line.quantity} {line.unit} ·{" "}
                    {formatBrl(line.line_total_minor)}
                  </p>
                  <details>
                    <summary>Editar item</summary>
                    <CommandForm
                      messages={{}}
                      action={editQuoteItemAction}
                      className="stack-form"
                    >
                      <Hidden
                        slug={org.slug}
                        quoteId={q.id}
                        version={q.version}
                      />
                      <input type="hidden" name="itemId" value={line.id} />
                      <input
                        type="hidden"
                        name="itemVersion"
                        value={line.version}
                      />
                      <ItemFields line={line} next={line.position} />
                      <button type="submit">Salvar item</button>
                    </CommandForm>
                  </details>
                  <CommandForm messages={{}} action={removeQuoteItemAction}>
                    <Hidden
                      slug={org.slug}
                      quoteId={q.id}
                      version={q.version}
                    />
                    <input type="hidden" name="itemId" value={line.id} />
                    <input
                      type="hidden"
                      name="itemVersion"
                      value={line.version}
                    />
                    <button className="secondary-button" type="submit">
                      Remover item
                    </button>
                  </CommandForm>
                </li>
              ))}
            </ol>
            <p className="quote-total">Total: {formatBrl(q.total_minor)}</p>
          </section>
          <section className="workspace-card" aria-labelledby="add-item-title">
            <h2 id="add-item-title">Adicionar item</h2>
            <CommandForm
              messages={{}}
              action={addQuoteItemAction}
              className="stack-form"
            >
              <Hidden slug={org.slug} quoteId={q.id} version={q.version} />
              <ItemFields
                next={Math.max(0, ...lines.map((i) => i.position)) + 1}
              />
              <button type="submit">Adicionar item</button>
            </CommandForm>
          </section>
          <section className="workspace-card">
            <h2>Emitir revisão</h2>
            <p>
              Confira os valores e as condições. A emissão preserva estes dados;
              alterações posteriores usam uma nova revisão.
            </p>
            <CommandForm
              messages={{}}
              action={sendQuoteAction}
              className="stack-form"
            >
              <Hidden slug={org.slug} quoteId={q.id} version={q.version} />
              <label htmlFor="validUntil">Válido até · {org.timezone}</label>
              <input
                id="validUntil"
                name="validUntil"
                type="datetime-local"
                defaultValue={civilInput(
                  q.valid_until ?? new Date(Date.now() + 7 * 86400000),
                  org.timezone,
                )}
                required
              />
              <button
                type="submit"
                disabled={!lines.length || q.acceptance_id !== null}
              >
                Emitir orçamento
              </button>
            </CommandForm>
          </section>
        </>
      ) : issued ? (
        <QuotePresentation snapshot={issued} />
      ) : null}
      {issued ? (
        <section className="workspace-card" aria-labelledby="pdf-title">
          <h2 id="pdf-title">PDF emitido</h2>
          {ready ? (
            <a className="secondary-button" href={`${path}/pdf`}>
              Baixar PDF
            </a>
          ) : (
            <>
              <p>
                {q.outbox_status === "TERMINAL" ||
                q.outbox_status === "RECONCILIATION"
                  ? "Não foi possível gerar o PDF."
                  : "O PDF está sendo preparado."}
              </p>
              <Link href={path}>Atualizar</Link>
              {org.role === "OWNER" &&
              (q.outbox_status === "TERMINAL" ||
                q.outbox_status === "RECONCILIATION") ? (
                <CommandForm messages={{}} action={retryQuotePdfAction}>
                  <Hidden slug={org.slug} quoteId={q.id} version={q.version} />
                  <button type="submit">Tentar gerar PDF novamente</button>
                </CommandForm>
              ) : null}
            </>
          )}
        </section>
      ) : null}
      {q.status === "SENT" && ready && !expired && q.valid_until ? (
        <QuoteCapabilityControls
          slug={org.slug}
          quoteId={q.id}
          expiresAt={q.valid_until.toISOString()}
        />
      ) : null}
      {capabilities.length ? (
        <section className="workspace-card">
          <h2>Links emitidos</h2>
          <ul>
            {capabilities.map((cap) => (
              <li key={cap.id} data-capability-id={cap.id}>
                {cap.action === "ACCEPT_QUOTE" ? "Aceite" : "Visualização"} ·{" "}
                {cap.consumed_at
                  ? "Utilizado"
                  : cap.revoked_at
                    ? "Revogado"
                    : cap.expires_at.getTime() <= Date.now()
                      ? "Expirado"
                      : "Ativo"}
                {!cap.consumed_at && !cap.revoked_at ? (
                  <CommandForm messages={{}} action={revokeQuoteLinkAction}>
                    <Hidden
                      slug={org.slug}
                      quoteId={q.id}
                      version={q.version}
                    />
                    <input type="hidden" name="capabilityId" value={cap.id} />
                    <input
                      type="hidden"
                      name="capabilityVersion"
                      value={cap.version}
                    />
                    <button type="submit" className="secondary-button">
                      Revogar link
                    </button>
                  </CommandForm>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {q.status === "SENT" ? (
        <>
          <section className="workspace-card">
            <h2>Registrar aceite manual</h2>
            <p>Registre o aceite recebido do cliente para esta revisão.</p>
            <CommandForm
              messages={{}}
              action={acceptQuoteManualAction}
              className="stack-form"
            >
              <Hidden slug={org.slug} quoteId={q.id} version={q.version} />
              <label htmlFor="acceptorName">Nome de quem aceitou</label>
              <input
                id="acceptorName"
                name="acceptorName"
                required
                maxLength={200}
              />
              <label htmlFor="acceptorReference">
                Referência do aceite (opcional)
              </label>
              <input
                id="acceptorReference"
                name="acceptorReference"
                maxLength={512}
              />
              <button type="submit" disabled={!ready || expired}>
                Registrar aceite
              </button>
            </CommandForm>
          </section>
          <section className="workspace-card">
            <h2>Encerrar revisão</h2>
            <CommandForm
              messages={{}}
              action={rejectQuoteAction}
              className="stack-form"
            >
              <Hidden slug={org.slug} quoteId={q.id} version={q.version} />
              <label htmlFor="rejectReason">Motivo da recusa</label>
              <input
                id="rejectReason"
                name="reason"
                required
                maxLength={1000}
              />
              <button className="secondary-button" type="submit">
                Registrar recusa
              </button>
            </CommandForm>
            <CommandForm
              messages={{}}
              action={cancelQuoteAction}
              className="stack-form"
            >
              <Hidden slug={org.slug} quoteId={q.id} version={q.version} />
              <label htmlFor="cancelReason">Motivo do cancelamento</label>
              <input
                id="cancelReason"
                name="reason"
                required
                maxLength={1000}
              />
              <button className="secondary-button" type="submit">
                Cancelar revisão
              </button>
            </CommandForm>
          </section>
        </>
      ) : null}
      {!q.acceptance_id ? (
        <section className="workspace-card">
          <h2>Nova revisão</h2>
          <CommandForm messages={{}} action={createRevisionAction}>
            <Hidden slug={org.slug} quoteId={q.id} version={q.version} />
            <input type="hidden" name="seriesId" value={q.series_id} />
            <input
              type="hidden"
              name="seriesVersion"
              value={q.series_version}
            />
            <button className="secondary-button" type="submit">
              Criar nova revisão
            </button>
          </CommandForm>
        </section>
      ) : (
        <section className="workspace-card">
          <h2>Aceite registrado</h2>
          <p>O compromisso e a revisão aceita foram preservados.</p>
        </section>
      )}
    </main>
  );
}
