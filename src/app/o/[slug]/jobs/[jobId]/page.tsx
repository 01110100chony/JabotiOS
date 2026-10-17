import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { teamRoster } from "@/server/access/team-queries";
import { getApplicationPool } from "@/server/db/pool";
import {
  jobDetail,
  assignedVisits,
  jobChecklist,
  jobTeam,
  visitTeam,
} from "@/server/execution/field-queries";
import {
  assignedCustomerContext,
  assignedOperationalContacts,
} from "@/server/customers-sales/crm-queries";
import {
  prepareJobAction,
  startJobAction,
  holdJobAction,
  scheduleVisitAction,
  assignJobAction,
  revokeJobAssignmentAction,
  assignVisitAction,
  revokeVisitAssignmentAction,
  instantiateChecklistAction,
  startVisitAction,
  completeVisitAction,
  markNoShowAction,
  cancelVisitAction,
  rescheduleVisitAction,
} from "@/app/actions/field";
import {
  FieldHidden,
  fieldStatusLabel,
  fieldErrorMessage,
} from "@/app/components/field-controls";
import { civilInput } from "@/app/actions/quote-input";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
export const dynamic = "force-dynamic";
export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; jobId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { slug, jobId } = await params,
    { error: code } = await searchParams,
    session = await requireVerifiedSession().catch(() => null);
  if (!session)
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/jobs/${jobId}`)}`);
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  const identity = { organizationId: org.id, verifiedUserId: session.userId },
    job = await jobDetail(pool, { ...identity, jobId });
  if (!job) notFound();
  const management = org.role !== "WORKER",
    open = job.status !== "COMPLETED" && job.status !== "CANCELLED";
  const [visits, checklist, assignments, members, customer, contacts] =
    await Promise.all([
      assignedVisits(pool, { ...identity, jobId }),
      jobChecklist(pool, { ...identity, jobId }),
      jobTeam(pool, { ...identity, jobId }),
      management ? teamRoster(pool, identity) : Promise.resolve([]),
      assignedCustomerContext(pool, identity, job.customer_id),
      assignedOperationalContacts(pool, identity, job.customer_id),
    ]);
  const visitAssignments = await Promise.all(
      visits.map((v) => visitTeam(pool, { ...identity, visitId: v.id })),
    ),
    label = (id: string) =>
      members.find((m) => m.id === id)?.display_name ?? "Atribuição atual",
    error = fieldErrorMessage(code),
    date = (d: Date) => d.toLocaleString("pt-BR", { timeZone: org.timezone }),
    nextPosition = Math.max(0, ...checklist.map((c) => c.position)) + 1;
  return (
    <main className="app-shell field-page">
      <ClientScopeCleaner scope={`${session.userId}:${org.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">{job.public_number}</p>
          <h1>{job.title}</h1>
          <p>
            <strong>{fieldStatusLabel(job.status)}</strong> · Versão{" "}
            {job.version}
          </p>
        </div>
        <Link href={`/o/${org.slug}/jobs`}>Serviços</Link>
      </header>
      <nav className="shell-nav" aria-label="Field">
        <Link href={`/o/${org.slug}/calendar`}>Agenda</Link>
        <Link href={`/o/${org.slug}/jobs?customer=${job.customer_id}`}>
          Histórico do cliente
        </Link>
      </nav>
      {error ? (
        <p role="alert" className="error-message">
          {error}
        </p>
      ) : null}
      <section className="workspace-card">
        <h2>Atendimento</h2>
        <p>{customer?.display_name}</p>
        <p className="preserve-lines">{job.description}</p>
        <p>{job.address_snapshot}</p>
        {contacts.map((c) => (
          <p key={c.id}>
            {c.name} · {c.phone} {c.email}
          </p>
        ))}
        {job.no_visit_exception_reason ? (
          <p>Atendimento sem visita: {job.no_visit_exception_reason}</p>
        ) : null}
      </section>
      {management && open ? (
        <section className="workspace-card" aria-labelledby="job-controls">
          <h2 id="job-controls">Controle do serviço</h2>
          {job.status === "DRAFT" ? (
            <form action={prepareJobAction} className="stack-form">
              <FieldHidden
                slug={org.slug}
                jobId={job.id}
                version={job.version}
              />
              <label htmlFor="exception">
                Justificativa de atendimento sem visita (opcional)
              </label>
              <textarea
                id="exception"
                name="noVisitExceptionReason"
                maxLength={10000}
              />
              <button>Preparar serviço</button>
            </form>
          ) : null}
          {job.status === "READY" || job.status === "ON_HOLD" ? (
            <form action={startJobAction}>
              <FieldHidden
                slug={org.slug}
                jobId={job.id}
                version={job.version}
              />
              <button>
                {job.status === "ON_HOLD"
                  ? "Retomar serviço"
                  : "Iniciar serviço"}
              </button>
            </form>
          ) : null}
          {job.status === "READY" || job.status === "IN_PROGRESS" ? (
            <form action={holdJobAction} className="inline-form">
              <FieldHidden
                slug={org.slug}
                jobId={job.id}
                version={job.version}
              />
              <label htmlFor="hold-reason">Motivo da pausa</label>
              <input
                id="hold-reason"
                name="reason"
                required
                maxLength={10000}
              />
              <button className="secondary-button">Pausar serviço</button>
            </form>
          ) : null}
        </section>
      ) : null}
      <section className="workspace-card" aria-labelledby="team-title">
        <h2 id="team-title">Equipe do serviço</h2>
        {assignments
          .filter((a) => !a.revoked_at)
          .map((a) => (
            <div className="action-row" key={a.id}>
              <span>{label(a.membership_id)}</span>
              {management ? (
                <form action={revokeJobAssignmentAction}>
                  <FieldHidden
                    slug={org.slug}
                    jobId={job.id}
                    version={a.version}
                  />
                  <input type="hidden" name="assignmentId" value={a.id} />
                  <button className="secondary-button">
                    Revogar atribuição do serviço
                  </button>
                </form>
              ) : null}
            </div>
          ))}
        {management && open ? (
          <form action={assignJobAction} className="inline-form">
            <FieldHidden slug={org.slug} jobId={job.id} version={job.version} />
            <label htmlFor="job-member">Integrante do serviço</label>
            <select id="job-member" name="membershipId" required>
              {members
                .filter((m) => m.status === "ACTIVE")
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}
                  </option>
                ))}
            </select>
            <button>Atribuir serviço</button>
          </form>
        ) : null}
        {!management ? (
          <p>
            Atribuições por visita aparecem apenas nas visitas autorizadas
            abaixo.
          </p>
        ) : null}
      </section>
      <section className="workspace-card" aria-labelledby="visits-title">
        <h2 id="visits-title">Visitas</h2>
        {!visits.length ? <p>Nenhuma visita neste escopo.</p> : null}
        <div className="entity-list">
          {visits.map((v, index) => (
            <article
              key={v.id}
              className="entity-card"
              aria-label={`Visita ${index + 1}`}
            >
              <h3>
                {v.kind === "FIRST" ? "Primeira visita" : "Visita de retorno"} ·{" "}
                {fieldStatusLabel(v.status)}
              </h3>
              <p>
                {date(v.scheduled_start)} — {date(v.scheduled_end)} (
                {org.timezone})
              </p>
              <p>{v.address_snapshot}</p>
              {v.outcome_note ? <p>{v.outcome_note}</p> : null}
              {v.operational_note ? <p>{v.operational_note}</p> : null}
              {(visitAssignments[index] ?? [])
                .filter((a) => !a.revoked_at)
                .map((a) => (
                  <div key={a.id} className="action-row">
                    <span>{label(a.membership_id)}</span>
                    {management ? (
                      <form action={revokeVisitAssignmentAction}>
                        <FieldHidden
                          slug={org.slug}
                          jobId={job.id}
                          version={a.version}
                          visitId={v.id}
                        />
                        <input type="hidden" name="assignmentId" value={a.id} />
                        <button className="secondary-button">
                          Revogar atribuição da visita
                        </button>
                      </form>
                    ) : null}
                  </div>
                ))}
              {management &&
              open &&
              (v.status === "SCHEDULED" || v.status === "IN_PROGRESS") ? (
                <form action={assignVisitAction} className="inline-form">
                  <FieldHidden
                    slug={org.slug}
                    jobId={job.id}
                    version={v.version}
                    visitId={v.id}
                  />
                  <label htmlFor={`member-${v.id}`}>Integrante da visita</label>
                  <select id={`member-${v.id}`} name="membershipId">
                    {members
                      .filter((m) => m.status === "ACTIVE")
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.display_name}
                        </option>
                      ))}
                  </select>
                  <button>Atribuir visita</button>
                </form>
              ) : null}
              {job.status === "IN_PROGRESS" && v.status === "SCHEDULED" ? (
                <form action={startVisitAction} className="stack-form">
                  <FieldHidden
                    slug={org.slug}
                    jobId={job.id}
                    version={v.version}
                    visitId={v.id}
                  />
                  <label htmlFor={`start-note-${v.id}`}>Nota operacional</label>
                  <textarea
                    id={`start-note-${v.id}`}
                    name="operationalNote"
                    maxLength={10000}
                  />
                  <button>Iniciar visita</button>
                </form>
              ) : null}
              {job.status === "IN_PROGRESS" && v.status === "IN_PROGRESS" ? (
                <form action={completeVisitAction} className="stack-form">
                  <FieldHidden
                    slug={org.slug}
                    jobId={job.id}
                    version={v.version}
                    visitId={v.id}
                  />
                  <label htmlFor={`outcome-${v.id}`}>Resultado da visita</label>
                  <textarea
                    id={`outcome-${v.id}`}
                    name="outcomeNote"
                    required
                    maxLength={10000}
                  />
                  <button>Concluir visita</button>
                </form>
              ) : null}
              {management && open && v.status === "SCHEDULED" ? (
                <details>
                  <summary>Reagendar ou encerrar agendamento</summary>
                  <form action={rescheduleVisitAction} className="stack-form">
                    <FieldHidden
                      slug={org.slug}
                      jobId={job.id}
                      version={v.version}
                      visitId={v.id}
                    />
                    <label htmlFor={`start-${v.id}`}>Novo início</label>
                    <input
                      id={`start-${v.id}`}
                      name="scheduledStart"
                      type="datetime-local"
                      required
                      defaultValue={civilInput(v.scheduled_start, org.timezone)}
                    />
                    <label htmlFor={`end-${v.id}`}>Novo fim</label>
                    <input
                      id={`end-${v.id}`}
                      name="scheduledEnd"
                      type="datetime-local"
                      required
                      defaultValue={civilInput(v.scheduled_end, org.timezone)}
                    />
                    <label htmlFor={`address-${v.id}`}>Endereço</label>
                    <textarea
                      id={`address-${v.id}`}
                      name="addressSnapshot"
                      required
                      defaultValue={v.address_snapshot}
                      maxLength={10000}
                    />
                    <label htmlFor={`reason-${v.id}`}>
                      Motivo do reagendamento
                    </label>
                    <input
                      id={`reason-${v.id}`}
                      name="reason"
                      required
                      maxLength={10000}
                    />
                    <button>Reagendar visita</button>
                  </form>
                  <form action={markNoShowAction} className="inline-form">
                    <FieldHidden
                      slug={org.slug}
                      jobId={job.id}
                      version={v.version}
                      visitId={v.id}
                    />
                    <label htmlFor={`noshow-${v.id}`}>Motivo da ausência</label>
                    <input
                      id={`noshow-${v.id}`}
                      name="reason"
                      required
                      maxLength={10000}
                    />
                    <button>Registrar ausência</button>
                  </form>
                  <form action={cancelVisitAction} className="inline-form">
                    <FieldHidden
                      slug={org.slug}
                      jobId={job.id}
                      version={v.version}
                      visitId={v.id}
                    />
                    <label htmlFor={`cancel-${v.id}`}>
                      Motivo do cancelamento da visita
                    </label>
                    <input
                      id={`cancel-${v.id}`}
                      name="reason"
                      required
                      maxLength={10000}
                    />
                    <button className="secondary-button">
                      Cancelar visita
                    </button>
                  </form>
                </details>
              ) : null}
            </article>
          ))}
        </div>
        {management && open ? (
          <form
            action={scheduleVisitAction}
            className="stack-form"
            aria-label="Agendar visita"
          >
            <h3>Agendar visita</h3>
            <FieldHidden slug={org.slug} jobId={job.id} version={job.version} />
            <label htmlFor="scheduledStart">Início da visita</label>
            <input
              id="scheduledStart"
              name="scheduledStart"
              type="datetime-local"
              required
            />
            <label htmlFor="scheduledEnd">Fim da visita</label>
            <input
              id="scheduledEnd"
              name="scheduledEnd"
              type="datetime-local"
              required
            />
            <p>Horários em {org.timezone}.</p>
            <label htmlFor="visitAddress">Endereço da visita</label>
            <textarea
              id="visitAddress"
              name="addressSnapshot"
              required
              maxLength={10000}
              defaultValue={job.address_snapshot ?? ""}
            />
            <button>Agendar visita</button>
          </form>
        ) : null}
      </section>
      <section className="workspace-card" aria-labelledby="checklist-title">
        <h2 id="checklist-title">Checklist</h2>
        <ul className="entity-list">
          {checklist.map((c) => (
            <li key={c.id} className="entity-card">
              {c.done ? "Feito" : "Pendente"}: {c.label}
              {c.required ? " · Obrigatório" : ""}
              {c.visit_id ? " · Da visita" : " · Do serviço"}
            </li>
          ))}
        </ul>
        {management && job.status === "DRAFT" ? (
          <form action={instantiateChecklistAction} className="stack-form">
            <FieldHidden slug={org.slug} jobId={job.id} version={job.version} />
            <input type="hidden" name="position" value={nextPosition} />
            <label htmlFor="checklist-label">Item do checklist</label>
            <input id="checklist-label" name="label" required maxLength={512} />
            <label htmlFor="checklist-scope">Escopo do item</label>
            <select id="checklist-scope" name="visitId">
              <option value="">Serviço inteiro</option>
              {visits.map((v, i) => (
                <option key={v.id} value={v.id}>
                  Visita {i + 1}
                </option>
              ))}
            </select>
            <label className="checkbox-row">
              <input type="checkbox" name="required" defaultChecked />
              Obrigatório
            </label>
            <button>Adicionar item ao checklist</button>
          </form>
        ) : null}
      </section>
    </main>
  );
}
