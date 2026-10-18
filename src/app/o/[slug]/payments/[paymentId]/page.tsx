import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect, notFound } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  paymentBalance,
  paymentAllocations,
} from "@/server/finance/payment-queries";
import { receivables } from "@/server/finance/receivable-queries";
import { paymentReceipts } from "@/server/finance/payment-files";
import { formatMoneyMinor } from "@/server/finance/money";
import { PaymentAllocationForm } from "@/app/components/payment-forms";
import {
  PaymentUpload,
  PendingPaymentReceipt,
} from "@/app/components/payment-upload";
export const dynamic = "force-dynamic";
const offsetOf = (s: string | undefined) =>
  s && /^\d{1,6}$/u.test(s) ? Number(s) : 0;
export default async function PaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; paymentId: string }>;
  searchParams: Promise<{
    debtOffset?: string;
    allocationOffset?: string;
    receiptOffset?: string;
  }>;
}) {
  const session = await requireVerifiedSession(),
    { slug, paymentId } = await params,
    s = await searchParams,
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(paymentId))
    notFound();
  const q = { organizationId: org.id, verifiedUserId: session.userId },
    base = `/o/${org.slug}/payments/${paymentId}`,
    debtOffset = offsetOf(s.debtOffset),
    allocationOffset = offsetOf(s.allocationOffset),
    receiptOffset = offsetOf(s.receiptOffset);
  const balance = await paymentBalance(pool, { ...q, paymentId }).catch((e) => {
    if (e instanceof Error && e.message === "FINANCIAL_TARGET_NOT_FOUND")
      notFound();
    throw e;
  });
  const [allocations, debts, receipts] = await Promise.all([
    paymentAllocations(pool, {
      ...q,
      paymentId,
      limit: 25,
      offset: allocationOffset,
    }),
    receivables(pool, {
      ...q,
      limit: 25,
      offset: debtOffset,
      outstandingOnly: true,
    }),
    paymentReceipts(pool, { ...q, paymentId, offset: receiptOffset }),
  ]);
  return (
    <main className="app-shell">
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>Recebimento</h1>
          <p>Bruto confirmado: R$ {formatMoneyMinor(balance.gross_minor)}</p>
          <p data-testid="payment-allocated">
            Alocado: R$ {formatMoneyMinor(balance.allocated_minor)}
          </p>
          <p data-testid="payment-unallocated">
            Sem alocar: R$ {formatMoneyMinor(balance.unallocated_minor)}
          </p>
        </div>
        <Link href={`/o/${org.slug}/payments`}>Recebimentos</Link>
      </header>
      <section className="workspace-card">
        <h2>Alocações</h2>
        {allocations.length ? (
          <ol>
            {allocations.map((a) => (
              <li key={a.id}>
                {a.description} · R$ {formatMoneyMinor(a.amount_minor)}
                {a.third_party_reason ? (
                  <p>Autorização: {a.third_party_reason}</p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p>Nenhuma alocação registrada.</p>
        )}
        <nav className="shell-nav">
          {allocationOffset > 0 ? (
            <Link
              href={`${base}?allocationOffset=${Math.max(0, allocationOffset - 25)}`}
            >
              Alocações anteriores
            </Link>
          ) : null}
          {allocations.length === 25 ? (
            <Link href={`${base}?allocationOffset=${allocationOffset + 25}`}>
              Mais alocações
            </Link>
          ) : null}
        </nav>
      </section>
      <section className="workspace-card">
        <h2>Alocar recebimento</h2>
        {BigInt(balance.unallocated_minor) > 0n ? (
          <>
            <PaymentAllocationForm
              slug={org.slug}
              paymentId={paymentId}
              debts={debts}
              operationId={randomUUID()}
            />
            <nav className="shell-nav">
              {debtOffset > 0 ? (
                <Link
                  href={`${base}?debtOffset=${Math.max(0, debtOffset - 25)}`}
                >
                  Obrigações anteriores
                </Link>
              ) : null}
              {debts.length === 25 ? (
                <Link href={`${base}?debtOffset=${debtOffset + 25}`}>
                  Mais obrigações
                </Link>
              ) : null}
            </nav>
          </>
        ) : (
          <p>Pagamento totalmente alocado.</p>
        )}
      </section>
      <section className="workspace-card">
        <h2>Comprovantes privados</h2>
        <ol>
          {receipts.map((o) => (
            <li key={o.id}>
              {o.status === "READY" ? (
                <>
                  <Link href={`${base}/files/${o.id}`}>Baixar comprovante</Link>
                  <details>
                    <summary>Substituir por novo arquivo</summary>
                    <PaymentUpload
                      slug={org.slug}
                      paymentId={paymentId}
                      replacementOfId={o.id}
                      initialOperations={{
                        reserve: randomUUID(),
                        finalize: randomUUID(),
                        reject: randomUUID(),
                      }}
                    />
                  </details>
                </>
              ) : o.status === "PENDING" ? (
                <PendingPaymentReceipt
                  slug={org.slug}
                  paymentId={paymentId}
                  objectId={o.id}
                  version={o.version}
                  initialOperations={{
                    finalize: randomUUID(),
                    reject: randomUUID(),
                  }}
                />
              ) : (
                <span>Reserva recusada</span>
              )}
            </li>
          ))}
        </ol>
        <nav className="shell-nav">
          {receiptOffset > 0 ? (
            <Link
              href={`${base}?receiptOffset=${Math.max(0, receiptOffset - 25)}`}
            >
              Comprovantes anteriores
            </Link>
          ) : null}
          {receipts.length === 25 ? (
            <Link href={`${base}?receiptOffset=${receiptOffset + 25}`}>
              Mais comprovantes
            </Link>
          ) : null}
        </nav>
        <PaymentUpload
          slug={org.slug}
          paymentId={paymentId}
          initialOperations={{
            reserve: randomUUID(),
            finalize: randomUUID(),
            reject: randomUUID(),
          }}
        />
      </section>
    </main>
  );
}
