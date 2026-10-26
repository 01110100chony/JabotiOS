import { recordLink } from "@/app/navigation-context";
import { CommandForm } from "@/app/components/command-form";
import { textileErrors } from "@/app/components/textile-controls";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  productionBoard,
  assignedOperations,
  orderProgress,
} from "@/server/execution/textile-queries";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { teamRoster } from "@/server/access/team-queries";
import { createProductionOrderAction } from "@/app/actions/textile";
import {
  TextileHidden,
  TextileItemFields,
  TextileRouteFields,
  TextileError,
  textileStatus,
} from "@/app/components/textile-controls";
export const dynamic = "force-dynamic";
export default async function OrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    error?: string;
    offset?: string;
    customerQuery?: string;
    customerOffset?: string;
  }>;
}) {
  const session = await requireVerifiedSession(),
    { slug } = await params,
    {
      error,
      offset: offsetText,
      customerQuery = "",
      customerOffset: customerOffsetText,
    } = await searchParams,
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  const query = { organizationId: org.id, verifiedUserId: session.userId },
    management = org.role !== "WORKER",
    customerOffset =
      customerOffsetText && /^[0-9]{1,6}$/u.test(customerOffsetText)
        ? Number(customerOffsetText)
        : 0,
    offset =
      offsetText && /^[0-9]{1,6}$/u.test(offsetText) ? Number(offsetText) : 0;
  const own = management
      ? []
      : await assignedOperations(pool, { ...query, limit: 25, offset }),
    board = management
      ? await productionBoard(pool, { ...query, limit: 25, offset })
      : (
          await Promise.all(
            [...new Set(own.map((o) => o.order_id))].map((orderId) =>
              orderProgress(pool, { ...query, orderId }),
            ),
          )
        ).filter((o) => o !== null),
    customerResult = management
      ? await customerSearch(pool, query, {
          status: "ACTIVE",
          prefix: customerQuery,
          offset: customerOffset,
          limit: 50,
        })
      : { items: [], total: 0 },
    customers = customerResult.items,
    members = management
      ? (await teamRoster(pool, query)).filter((m) => m.status === "ACTIVE")
      : [];
  const base = `/o/${org.slug}`,
    listContext = `${base}/orders?${new URLSearchParams({ offset: String(offset), customerQuery, customerOffset: String(customerOffset) })}`;
  return (
    <main className="app-shell textile-page">
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>
            {management ? "Ordens de produção" : "Minhas operações têxteis"}
          </h1>
          <p>Etapas, perdas, retrabalho e entregas por item.</p>
        </div>
        <Link href={`/o/${org.slug}`}>Início</Link>
      </header>
      <TextileError code={error} />
      <section className="workspace-card">
        <h2>{management ? "Ordens" : "Ordens com operações atribuídas"}</h2>
        {board.length ? (
          <ol className="quote-items">
            {board.map((o) => (
              <li key={o.id}>
                <Link
                  href={recordLink(`${base}/orders/${o.id}`, listContext, base)}
                >
                  <strong>{o.title}</strong>
                </Link>
                <p>
                  {textileStatus(o.status)} · Prazo {o.due_date}
                </p>
                {!management
                  ? own
                      .filter((p) => p.order_id === o.id)
                      .map((p) => (
                        <p key={p.id}>
                          {p.sequence_no}. {p.name} · {textileStatus(p.status)}
                        </p>
                      ))
                  : null}
              </li>
            ))}
          </ol>
        ) : (
          <p>Nenhuma ordem neste recorte.</p>
        )}
        <nav aria-label="Paginação de ordens">
          {offset > 0 ? (
            <Link href={`?offset=${Math.max(0, offset - 25)}`}>Anteriores</Link>
          ) : null}
          {(management ? board.length : own.length) === 25 ? (
            <Link href={`?offset=${offset + 25}`}>Próximas</Link>
          ) : null}
        </nav>
      </section>
      {management ? (
        <section className="workspace-card">
          <h2>Nova ordem de produção</h2>
          <form method="get" className="stack-form">
            <label htmlFor="customer-query">
              Buscar cliente pelo início do nome
            </label>
            <input
              id="customer-query"
              name="customerQuery"
              defaultValue={customerQuery}
              maxLength={200}
            />
            <button>Buscar clientes</button>
          </form>
          <nav aria-label="Páginas de clientes">
            {customerOffset > 0 ? (
              <Link
                href={`?customerQuery=${encodeURIComponent(customerQuery)}&customerOffset=${Math.max(0, customerOffset - 50)}`}
              >
                Clientes anteriores
              </Link>
            ) : null}
            {customerOffset + customers.length < customerResult.total ? (
              <Link
                href={`?customerQuery=${encodeURIComponent(customerQuery)}&customerOffset=${customerOffset + 50}`}
              >
                Mais clientes
              </Link>
            ) : null}
          </nav>
          <CommandForm
            messages={textileErrors}
            action={createProductionOrderAction}
            className="stack-form"
          >
            <TextileHidden slug={org.slug} />
            <label htmlFor="order-customer">Cliente</label>
            <select id="order-customer" name="customerId" required>
              <option value="">Selecione</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
            </select>
            <label htmlFor="order-title">Título da ordem</label>
            <input id="order-title" name="title" required maxLength={200} />
            <label htmlFor="order-due">Prazo de entrega</label>
            <input id="order-due" name="dueDate" type="date" required />
            <TextileItemFields prefix="create" />
            <TextileRouteFields prefix="create" members={members} />
            <button type="submit">Criar ordem</button>
          </CommandForm>
        </section>
      ) : null}
    </main>
  );
}
