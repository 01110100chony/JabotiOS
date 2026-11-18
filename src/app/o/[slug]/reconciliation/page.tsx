import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  connectedAccountMetadata,
  pendingReconciliation,
  reconciliationHistory,
  inboxLag,
  failedInbox,
} from "@/server/finance/external-payment-queries";
import {
  RejectEvidenceForm,
  ReplayInboxForm,
} from "@/app/components/reconciliation-forms";

export const dynamic = "force-dynamic";
const labels: Record<string, string> = {
  ACTIVE: "Conectada",
  DISABLED: "Desativada",
  REVOKED: "Revogada",
  PENDING: "Em revisão",
  LINKED: "Vinculado",
  DISTINCT: "Recebimento distinto",
  REJECTED: "Evidência rejeitada",
  READY: "Aguardando processamento",
  CLAIMED: "Em processamento",
  PROCESSED: "Processado",
  RECONCILIATION: "Conciliação necessária",
  TERMINAL: "Falha de processamento",
};
const reasons: Record<string, string> = {
  DUPLICATE_CANDIDATE: "Possível correspondência com recebimento manual",
  PAYMENT_IDENTITY_UNRESOLVED: "Recebimento ainda não identificado",
  REVERSAL_IDENTITY_UNRESOLVED: "Reversão ainda não identificada",
  ACCOUNT_IDENTITY_MISMATCH:
    "A evidência não corresponde à conta do recebimento",
};
function Status({ value }: { value: string }) {
  return (
    <span
      className={`badge ${["PENDING", "TERMINAL", "RECONCILIATION"].includes(value) ? "badge-open" : "badge-closed"}`}
    >
      {labels[value] ?? "Revisão necessária"}
    </span>
  );
}
function failureRow(value: unknown) {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "string" ||
    !("version" in value) ||
    typeof value.version !== "string" ||
    !("status" in value) ||
    typeof value.status !== "string" ||
    !("attempts" in value) ||
    typeof value.attempts !== "number" ||
    !Number.isSafeInteger(value.attempts) ||
    !("received_at" in value) ||
    typeof value.received_at !== "string" ||
    !("last_error_code" in value) ||
    (value.last_error_code !== null &&
      typeof value.last_error_code !== "string")
  )
    throw Error("INVALID_INBOX_STATUS_DTO");
  return {
    id: value.id,
    version: value.version,
    status: value.status,
    attempts: value.attempts,
    receivedAt: value.received_at,
    lastErrorCode: value.last_error_code,
  };
}

export default async function ReconciliationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    result?: string;
    error?: string;
    historyOffset?: string;
    inboxOffset?: string;
  }>;
}) {
  const session = await requireVerifiedSession();
  const { slug } = await params;
  const search = await searchParams;
  const pool = getApplicationPool();
  const org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  const identity = { organizationId: org.id, verifiedUserId: session.userId };
  const historyOffset =
    search.historyOffset && /^\d{1,6}$/u.test(search.historyOffset)
      ? Number(search.historyOffset)
      : 0;
  const inboxOffset =
    search.inboxOffset && /^\d{1,6}$/u.test(search.inboxOffset)
      ? Number(search.inboxOffset)
      : 0;
  const [accounts, pending, history, lag, failureRows] = await Promise.all([
    connectedAccountMetadata(pool, identity),
    pendingReconciliation(pool, identity),
    reconciliationHistory(pool, { ...identity, offset: historyOffset }),
    inboxLag(pool, identity),
    failedInbox(pool, { ...identity, offset: inboxOffset }),
  ]);
  if (!lag) throw Error("INBOX_LAG_UNAVAILABLE");
  const failures = failureRows.map(failureRow);
  const base = `/o/${org.slug}/reconciliation`;
  const date = (value: string) =>
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: org.timezone,
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(value));
  return (
    <main className="app-shell finance-page">
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name} · Recebimentos</p>
          <h1>Conciliação de recebimentos</h1>
          <p className="supporting-copy">
            Revise pendências e acompanhe o histórico das evidências recebidas.
          </p>
        </div>
        <Link className="secondary-button" href={`/o/${org.slug}/payments`}>
          Ver recebimentos
        </Link>
      </header>
      {search.result === "rejected" ? (
        <p role="status" className="success-message">
          Evidência rejeitada. O motivo foi registrado no histórico.
        </p>
      ) : null}
      {search.result === "replayed" ? (
        <p role="status" className="success-message">
          Nova tentativa de processamento solicitada.
        </p>
      ) : null}
      {search.error ? (
        <p role="alert" className="error-message">
          Não foi possível concluir. Atualize a página e confira o registro.
        </p>
      ) : null}
      <section className="workspace-card" aria-labelledby="processing-title">
        <h2 id="processing-title">Acompanhamento do processamento</h2>
        <p data-testid="inbox-pending-count">
          Eventos aguardando ou em processamento: {lag.pending_count}
        </p>
        {lag.oldest_received_at ? (
          <p>Mais antigo recebido em {date(lag.oldest_received_at)}.</p>
        ) : (
          <p>Nenhum evento aguardando processamento.</p>
        )}
      </section>
      <section className="workspace-card" aria-labelledby="accounts-title">
        <h2 id="accounts-title">Contas conectadas</h2>
        {accounts.length ? (
          <ul className="quote-items">
            {accounts.map((account) => (
              <li key={account.id} style={{ overflowWrap: "anywhere" }}>
                <strong>{account.provider_key}</strong>{" "}
                <Status value={account.status} />
                <p>Conta: {account.external_account_id}</p>
                <p>
                  {account.environment === "TEST"
                    ? "Ambiente de testes"
                    : "Produção"}{" "}
                  · Conectada em {date(account.connected_at)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty-state">
            <p>Nenhuma conta conectada.</p>
            <Link href={`/o/${org.slug}/payments`}>
              Registrar recebimento manual
            </Link>
          </div>
        )}
      </section>
      <section className="workspace-card" aria-labelledby="pending-title">
        <div className="section-heading">
          <h2 id="pending-title">Pendências para revisar</h2>
          <small>Até 50 pendências</small>
        </div>
        {pending.length ? (
          <div className="recent-list">
            {pending.map((item) => (
              <article
                key={item.id}
                data-testid={`reconciliation-case-${item.id}`}
                style={{ overflowWrap: "anywhere" }}
              >
                <h3>
                  {reasons[item.reason_code] ?? "Evidência precisa de revisão"}
                </h3>
                <Status value={item.status} />
                <p>Referência externa: {item.external_resource_id}</p>
                <p className="preserve-lines">{item.evidence_summary}</p>
                {item.candidate_payment_id ? (
                  <Link
                    href={`/o/${org.slug}/payments/${item.candidate_payment_id}`}
                  >
                    Conferir recebimento candidato
                  </Link>
                ) : null}
                <RejectEvidenceForm
                  slug={org.slug}
                  caseId={item.id}
                  expectedVersion={item.version}
                  initialOperationId={randomUUID()}
                />
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <p>Nenhuma pendência de conciliação para revisar.</p>
          </div>
        )}
      </section>
      <section className="workspace-card" aria-labelledby="failures-title">
        <div className="section-heading">
          <h2 id="failures-title">Eventos que precisam de atenção</h2>
          <small>Até 50 eventos por página</small>
        </div>
        {failures.length ? (
          <div className="recent-list">
            {failures.map((item) => (
              <article
                key={item.id}
                data-testid={`inbox-event-${item.id}`}
                style={{ overflowWrap: "anywhere" }}
              >
                <h3>Evento recebido em {date(item.receivedAt)}</h3>
                <Status value={item.status} />
                <p>Tentativas realizadas: {item.attempts}</p>
                {item.lastErrorCode ? (
                  <p>
                    {reasons[item.lastErrorCode] ??
                      "Confira a evidência e o motivo da falha antes de tentar novamente."}
                  </p>
                ) : null}
                {org.role === "OWNER" ? (
                  <ReplayInboxForm
                    slug={org.slug}
                    inboxId={item.id}
                    expectedVersion={item.version}
                    initialOperationId={randomUUID()}
                  />
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <p>
              Nenhum evento com falha ou aguardando conciliação nesta página.
            </p>
          </div>
        )}
        <nav className="shell-nav" aria-label="Páginas dos eventos">
          {inboxOffset > 0 ? (
            <Link
              href={`${base}?inboxOffset=${Math.max(0, inboxOffset - 50)}&historyOffset=${historyOffset}`}
            >
              Eventos anteriores
            </Link>
          ) : null}
          {failures.length === 50 ? (
            <Link
              href={`${base}?inboxOffset=${inboxOffset + 50}&historyOffset=${historyOffset}`}
            >
              Mais eventos
            </Link>
          ) : null}
        </nav>
      </section>
      <section className="workspace-card" aria-labelledby="history-title">
        <div className="section-heading">
          <h2 id="history-title">Histórico de conciliação</h2>
          <small>Até 50 registros por página</small>
        </div>
        {history.length ? (
          <ul className="quote-items">
            {history.map((item) => (
              <li
                key={item.id}
                data-testid={`reconciliation-history-${item.id}`}
                style={{ overflowWrap: "anywhere" }}
              >
                <Status value={item.status} />
                <p>Referência externa: {item.external_resource_id}</p>
                {item.resolved_at ? (
                  <p>Resolvida em {date(item.resolved_at)}</p>
                ) : null}
                {item.resolution_note ? (
                  <p className="preserve-lines">{item.resolution_note}</p>
                ) : null}
                {item.resolved_payment_id ? (
                  <Link
                    href={`/o/${org.slug}/payments/${item.resolved_payment_id}`}
                  >
                    Conferir recebimento
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty-state">
            <p>Nenhum registro de conciliação nesta página.</p>
          </div>
        )}
        <nav className="shell-nav" aria-label="Páginas do histórico">
          {historyOffset > 0 ? (
            <Link
              href={`${base}?historyOffset=${Math.max(0, historyOffset - 50)}&inboxOffset=${inboxOffset}`}
            >
              Histórico anterior
            </Link>
          ) : null}
          {history.length === 50 ? (
            <Link
              href={`${base}?historyOffset=${historyOffset + 50}&inboxOffset=${inboxOffset}`}
            >
              Mais histórico
            </Link>
          ) : null}
        </nav>
      </section>
    </main>
  );
}
