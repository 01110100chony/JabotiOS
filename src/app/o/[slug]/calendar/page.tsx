import Link from "next/link";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { calendar } from "@/server/execution/field-queries";
import { civilInput, parseCivilInput } from "@/app/actions/quote-input";
import { fieldStatusLabel } from "@/app/components/field-controls";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
export const dynamic = "force-dynamic";
export default async function CalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { slug } = await params,
    filter = await searchParams,
    session = await requireVerifiedSession().catch(() => null);
  if (!session)
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/calendar`)}`);
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  const today = civilInput(new Date(), org.timezone).slice(0, 10),
    day =
      filter.date && /^\d{4}-\d{2}-\d{2}$/u.test(filter.date)
        ? filter.date
        : today;
  let start: string, end: string;
  try {
    start = parseCivilInput(`${day}T00:00`, org.timezone);
    const next = new Date(`${day}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    end = parseCivilInput(
      `${next.toISOString().slice(0, 10)}T00:00`,
      org.timezone,
    );
  } catch {
    redirect(`/o/${org.slug}/calendar`);
  }
  const visits = await calendar(pool, {
    organizationId: org.id,
    verifiedUserId: session.userId,
    start,
    end,
  });
  return (
    <main className="app-shell field-page">
      <ClientScopeCleaner scope={`${session.userId}:${org.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>Agenda</h1>
          <p>{org.timezone}</p>
        </div>
        <Link href={`/o/${org.slug}/jobs`}>Serviços</Link>
      </header>
      <section className="workspace-card">
        <form className="inline-form">
          <label htmlFor="day">Dia da agenda</label>
          <input id="day" name="date" type="date" required defaultValue={day} />
          <button>Consultar agenda</button>
        </form>
        <ul className="entity-list">
          {visits.map((v) => (
            <li key={v.id} className="entity-card">
              <Link href={`/o/${org.slug}/jobs/${v.job_id}`}>
                {v.kind === "FIRST" ? "Primeira visita" : "Visita de retorno"} ·{" "}
                {fieldStatusLabel(v.status)}
              </Link>
              <p>
                {v.scheduled_start.toLocaleString("pt-BR", {
                  timeZone: org.timezone,
                })}{" "}
                —{" "}
                {v.scheduled_end.toLocaleString("pt-BR", {
                  timeZone: org.timezone,
                })}
              </p>
              <p>{v.address_snapshot}</p>
            </li>
          ))}
        </ul>
        {!visits.length ? <p>Nenhuma visita disponível neste dia.</p> : null}
        {visits.length === 500 ? (
          <p>
            Limite de 500 visitas atingido. Consulte os serviços para conferir
            outros agendamentos.
          </p>
        ) : null}
      </section>
    </main>
  );
}
