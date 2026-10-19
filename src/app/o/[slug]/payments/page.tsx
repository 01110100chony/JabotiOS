import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { canonicalPayments } from "@/server/finance/payment-queries";
import { formatMoneyMinor } from "@/server/finance/money";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { PaymentRegistrationForm } from "@/app/components/payment-forms";
export const dynamic = "force-dynamic";
export default async function PaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    offset?: string;
    customerOffset?: string;
    customerQuery?: string;
    only?: string;
  }>;
}) {
  const session = await requireVerifiedSession(),
    { slug } = await params,
    s = await searchParams,
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  const q = { organizationId: org.id, verifiedUserId: session.userId },
    offset = s.offset && /^\d{1,6}$/u.test(s.offset) ? Number(s.offset) : 0,
    customerOffset =
      s.customerOffset && /^\d{1,6}$/u.test(s.customerOffset)
        ? Number(s.customerOffset)
        : 0,
    base = `/o/${org.slug}/payments`;
  const [payments, customers] = await Promise.all([
    canonicalPayments(pool, {
      ...q,
      limit: 25,
      offset,
      unallocatedOnly: s.only === "unallocated",
    }),
    customerSearch(pool, q, {
      status: "ACTIVE",
      prefix: s.customerQuery ?? "",
      offset: customerOffset,
      limit: 50,
    }),
  ]);
  return (
    <main className="app-shell finance-page">
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>Recebimentos</h1>
          <p>
            Registre o valor recebido e escolha como liquidar as obrigações.
          </p>
        </div>
        <Link href={`/o/${org.slug}`}>Início</Link>
      </header>
      <nav className="shell-nav">
        <Link href={`/o/${org.slug}/reconciliation`}>Conciliação</Link>
        <Link href={`/o/${org.slug}/receivables`}>Contas a receber</Link>
        <Link href={base}>Todos</Link>
        <Link href={`${base}?only=unallocated`}>Com saldo sem alocação</Link>
      </nav>
      <section className="workspace-card">
        <h2>Recebimentos</h2>
        {payments.length ? (
          <ol className="quote-items">
            {payments.map((p) => (
              <li key={p.payment_id}>
                <Link href={`${base}/${p.payment_id}`}>
                  <strong>{p.payer_name_snapshot}</strong>
                </Link>
                <p>
                  Recebido: R$ {formatMoneyMinor(p.gross_minor)} · Sem alocar:
                  R$ {formatMoneyMinor(p.unallocated_minor)}
                </p>
                <p>
                  {new Intl.DateTimeFormat("pt-BR", {
                    timeZone: org.timezone,
                    dateStyle: "short",
                    timeStyle: "short",
                  }).format(new Date(p.confirmed_at))}{" "}
                  ·{" "}
                  {(
                    {
                      CASH: "Dinheiro",
                      PIX: "Pix",
                      TRANSFER: "Transferência",
                      BOLETO: "Boleto",
                      CARD: "Cartão",
                      OTHER: "Outro",
                    } as Record<string, string>
                  )[p.method] ?? p.method}{" "}
                  · Manual
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p>Nenhum recebimento encontrado.</p>
        )}
        <nav className="shell-nav">
          {offset > 0 ? (
            <Link
              href={`${base}?offset=${Math.max(0, offset - 25)}&only=${s.only ?? ""}`}
            >
              Anteriores
            </Link>
          ) : null}
          {payments.length === 25 ? (
            <Link href={`${base}?offset=${offset + 25}&only=${s.only ?? ""}`}>
              Próximos
            </Link>
          ) : null}
        </nav>
      </section>
      <section className="workspace-card">
        <h2>Registrar recebimento</h2>
        <form method="get">
          <label htmlFor="customerQuery">Buscar pagador</label>
          <input
            id="customerQuery"
            name="customerQuery"
            defaultValue={s.customerQuery ?? ""}
          />
          <button>Buscar</button>
        </form>
        <nav className="shell-nav">
          {customerOffset > 0 ? (
            <Link
              href={`${base}?customerQuery=${encodeURIComponent(s.customerQuery ?? "")}&customerOffset=${Math.max(0, customerOffset - 50)}`}
            >
              Clientes anteriores
            </Link>
          ) : null}
          {customerOffset + customers.items.length < customers.total ? (
            <Link
              href={`${base}?customerQuery=${encodeURIComponent(s.customerQuery ?? "")}&customerOffset=${customerOffset + 50}`}
            >
              Mais clientes
            </Link>
          ) : null}
        </nav>
        <PaymentRegistrationForm
          slug={org.slug}
          customers={customers.items}
          initialOperationId={randomUUID()}
          initialConfirmedAt={new Date().toISOString().slice(0, 16)}
        />
      </section>
    </main>
  );
}
