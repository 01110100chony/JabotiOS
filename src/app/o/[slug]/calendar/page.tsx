import Link from "next/link";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  operationalCalendar,
  type CalendarEvent,
} from "@/server/execution/calendar-queries";
import { civilInput } from "@/app/actions/quote-input";
import { fieldStatusLabel } from "@/app/components/field-controls";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { Icon } from "@/app/components/brand";
import {
  calendarDate,
  calendarDayOffset,
  calendarMonth,
  calendarDayLabel,
} from "@/app/components/calendar-dates";
export const dynamic = "force-dynamic";
const names = {
  VISIT: "Visita de serviço",
  TEXTILE_DUE: "Prazo têxtil",
  RECURRENCE: "Recorrência",
};
const statuses: Readonly<Record<string, string>> = {
  DUE: "A tratar",
  SNOOZED: "Adiada",
  CONVERTED: "Convertida",
  DISMISSED: "Dispensada",
  DRAFT: "Rascunho",
  RELEASED: "Liberada",
  READY_FOR_DELIVERY: "Pronta para entregar",
  DELIVERED: "Entregue",
};
export default async function CalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string; history?: string }>;
}) {
  const { slug } = await params,
    filter = await searchParams,
    session = await requireVerifiedSession().catch(() => null);
  if (!session)
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/calendar`)}`);
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  const base = `/o/${org.slug}`,
    today = civilInput(new Date(), org.timezone).slice(0, 10);
  let day: string;
  try {
    day = calendarDate(filter.date ?? today);
    if (day > "9998-12-31") throw Error("INVALID_CALENDAR_DATE");
  } catch {
    redirect(`${base}/calendar`);
  }
  const month = calendarMonth(day),
    includeCancelled = filter.history === "1";
  const scope = {
    organizationId: org.id,
    verifiedUserId: session.userId,
    includeCancelled,
  };
  const [monthly, daily] = await Promise.all([
    operationalCalendar(pool, {
      ...scope,
      start: month.start,
      end: month.end,
    }),
    operationalCalendar(pool, {
      ...scope,
      start: day,
      end: calendarDayOffset(day, 1),
    }),
  ]);
  const href = (value: string) =>
    `${base}/calendar?date=${value}${includeCancelled ? "&history=1" : ""}`;
  const eventHref = (event: CalendarEvent) =>
    event.kind === "VISIT"
      ? `${base}/jobs/${event.sourceId}`
      : event.kind === "TEXTILE_DUE"
        ? `${base}/orders/${event.sourceId}`
        : `${base}/recurrence?occurrence=${event.sourceId}`;
  function onDay(event: CalendarEvent, value: string) {
    return event.date <= value && event.lastDate >= value;
  }
  const time = (instant: string) =>
    new Intl.DateTimeFormat("pt-BR", {
      timeStyle: "short",
      timeZone: org.timezone,
    }).format(new Date(instant));
  return (
    <main className="app-shell field-page calendar-page">
      <ClientScopeCleaner scope={`${session.userId}:${org.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>Agenda</h1>
          <p className="supporting-copy">
            Seu trabalho, dia a dia. Consulte também datas anteriores ·{" "}
            {org.timezone}
          </p>
        </div>
        <Link href={`${base}/jobs`}>
          Abrir serviços <Icon name="arrow" size={16} />
        </Link>
      </header>
      <section
        className="calendar-toolbar workspace-card"
        aria-label="Navegar por datas"
      >
        <div className="calendar-month-navigation">
          <Link
            className="icon-button"
            aria-label="Mês anterior"
            href={href(
              month.previous < "2000-01-01" ? month.start : month.previous,
            )}
          >
            ‹
          </Link>
          <h2 id="calendar-month-title">{month.label}</h2>
          <Link
            className="icon-button"
            aria-label="Próximo mês"
            href={href(month.next > "9998-12-31" ? month.start : month.next)}
          >
            ›
          </Link>
          <Link className="button button-outline" href={href(today)}>
            Hoje
          </Link>
        </div>
        <form className="calendar-date-form">
          <label htmlFor="day">Dia da agenda</label>
          <input
            id="day"
            name="date"
            type="date"
            required
            min="2000-01-01"
            max="9998-12-31"
            defaultValue={day}
            key={day}
          />
          <label className="calendar-history-control">
            <input
              type="checkbox"
              name="history"
              value="1"
              defaultChecked={includeCancelled}
            />
            Incluir visitas canceladas
          </label>
          <button>Consultar agenda</button>
        </form>
      </section>
      <div className="calendar-legend">
        <span>
          <i className="calendar-marker VISIT" />
          Visitas de serviços
        </span>
        {org.role !== "WORKER" ? (
          <>
            <span>
              <i className="calendar-marker TEXTILE_DUE" />
              Prazos de entrega têxtil
            </span>
            <span>
              <i className="calendar-marker RECURRENCE" />
              Datas de recorrência
            </span>
          </>
        ) : null}
      </div>
      {monthly.limited.length ? (
        <p role="status" className="form-message">
          Exibição parcial do mês: limite de 500 registros por fonte. Selecione
          um dia para consultar sua lista separadamente.
        </p>
      ) : null}
      <div className="calendar-workspace">
        <section
          className="calendar-board"
          aria-labelledby="calendar-month-title"
        >
          <table className="calendar-grid">
            <caption className="sr-only">Calendário de {month.label}</caption>
            <thead>
              <tr>
                {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(
                  (label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 6 }, (_, week) => (
                <tr key={week}>
                  {month.days.slice(week * 7, week * 7 + 7).map((date) => {
                    const current = date >= month.start && date < month.end,
                      events = current
                        ? monthly.events.filter((event) => onDay(event, date))
                        : [];
                    return (
                      <td
                        key={date}
                        className={`${current ? "" : "outside-month"} ${date === day ? "selected-day" : ""} ${date === today ? "today" : ""}`}
                      >
                        {date < "2000-01-01" || date > "9998-12-31" ? (
                          <span>{Number(date.slice(-2))}</span>
                        ) : (
                          <Link
                            className="calendar-day-link"
                            href={href(date)}
                            aria-current={date === day ? "date" : undefined}
                            aria-label={`${calendarDayLabel(date)}${date === today ? ", hoje" : ""}${events.length ? `, ${monthly.limited.length ? "ao menos " : ""}${events.length} registros` : ""}`}
                          >
                            <span className="calendar-day-number">
                              {Number(date.slice(-2))}
                            </span>
                            <span className="calendar-cell-events">
                              {events.slice(0, 2).map((event) => (
                                <span
                                  className={`calendar-event-chip ${event.kind}`}
                                  key={`${event.kind}:${event.id}`}
                                >
                                  <i
                                    className={`calendar-marker ${event.kind}`}
                                  />
                                  {event.start ? `${time(event.start)} · ` : ""}
                                  {event.title}
                                </span>
                              ))}
                            </span>
                            {events.length ? (
                              <span className="calendar-day-count">
                                {events.length}
                                {monthly.limited.length ? "+" : ""}
                                <span className="calendar-count-label">
                                  {" "}
                                  registro{events.length === 1 ? "" : "s"}
                                </span>
                              </span>
                            ) : null}
                          </Link>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section
          className="workspace-card calendar-day-detail"
          aria-labelledby="calendar-day-title"
        >
          <p className="eyebrow">
            {day < today
              ? "Data anterior"
              : day === today
                ? "Hoje"
                : "Próximos trabalhos"}
          </p>
          <h2 id="calendar-day-title">{calendarDayLabel(day)}</h2>
          {daily.events.length ? (
            <ul className="calendar-event-list">
              {daily.events.map((event) => (
                <li
                  key={`${event.kind}:${event.id}`}
                  className={`calendar-event ${event.kind}`}
                >
                  <p className="eyebrow">
                    <i className={`calendar-marker ${event.kind}`} />
                    {names[event.kind]}
                  </p>
                  <h3>
                    <Link href={eventHref(event)}>{event.title}</Link>
                  </h3>
                  <p>
                    <span className="badge">
                      {statuses[event.status] ?? fieldStatusLabel(event.status)}
                    </span>
                  </p>
                  {event.start && event.end ? (
                    <p className="calendar-event-time">
                      {time(event.start)} — {time(event.end)}
                      {civilInput(new Date(event.start), org.timezone).slice(
                        0,
                        10,
                      ) !==
                      civilInput(new Date(event.end), org.timezone).slice(0, 10)
                        ? " · atravessa a meia-noite"
                        : ""}
                    </p>
                  ) : (
                    <p>
                      {event.kind === "TEXTILE_DUE"
                        ? "Prazo civil de entrega"
                        : "Data de tratamento registrada"}
                    </p>
                  )}
                  {event.detail ? (
                    <p className="supporting-copy">
                      {event.kind === "RECURRENCE"
                        ? "Fuso da recorrência: "
                        : ""}
                      {event.detail}
                    </p>
                  ) : null}
                  <Link className="text-link" href={eventHref(event)}>
                    Abrir{" "}
                    {event.kind === "VISIT"
                      ? "serviço"
                      : event.kind === "TEXTILE_DUE"
                        ? "ordem"
                        : "recorrência"}{" "}
                    <Icon name="arrow" size={14} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="calendar-empty">
              <Icon name="calendar" size={28} />
              <p>Nenhuma visita disponível neste dia.</p>
              {org.role !== "WORKER" ? (
                <p className="supporting-copy">
                  Também não há prazo têxtil ou ocorrência de recorrência
                  registrada nesta data.
                </p>
              ) : null}
            </div>
          )}
          {daily.limited.length ? (
            <p role="status">
              Limite de 500 registros por fonte neste dia. Consulte os módulos
              de origem para conferir os demais.
            </p>
          ) : null}
        </section>
      </div>
      <p className="calendar-explanation supporting-copy">
        As datas mostram os registros atuais, inclusive visitas concluídas e não
        realizadas. Reagendamentos aparecem na janela atual; esta visão não
        reconstrói janelas anteriores. Serviços sem visita não recebem uma data
        inventada. Prazos de entrega e recorrências não são horários de visita.
      </p>
    </main>
  );
}
