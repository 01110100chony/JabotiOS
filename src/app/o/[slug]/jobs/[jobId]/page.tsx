import { jobWorkContext } from "@/server/execution/work-context";
import { WorkRelations, RecordBack } from "@/app/components/work-relations";
import { recordLink } from "@/app/navigation-context";
import { fieldReadiness } from "@/server/execution/field-readiness";
import { FieldReadinessPanel } from "@/app/components/field-readiness";
import { CommandForm } from "@/app/components/command-form";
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
  visitTeams,
  jobMaterials,
  authorizedAggregateAttachments,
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
  completeChecklistAction,
  undoChecklistAction,
  recordMaterialAction,
  voidMaterialAction,
  completeJobAction,
  cancelJobAction,
  returnJobAction,
  generateJobPdfAction,
  discardFieldReservationAction,
} from "@/app/actions/field";
import { FieldUpload } from "@/app/components/field-upload";
import {
  FieldHidden,
  fieldStatusLabel,
  fieldErrorMessage,
  fieldMessages,
} from "@/app/components/field-controls";
import { civilInput } from "@/app/actions/quote-input";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
export const dynamic = "force-dynamic";
export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; jobId: string }>;
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const { slug, jobId } = await params,
    { error: code, returnTo } = await searchParams,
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
  const [visits, checklist, assignments] = await Promise.all([
    assignedVisits(pool, { ...identity, jobId }),
    jobChecklist(pool, { ...identity, jobId }),
    jobTeam(pool, { ...identity, jobId }),
  ]);
  const [members, customer, contacts] = await Promise.all([
    management ? teamRoster(pool, identity) : Promise.resolve([]),
    assignedCustomerContext(pool, identity, job.customer_id),
    assignedOperationalContacts(pool, identity, job.customer_id),
  ]);
  const [materials, attachments, readiness] = await Promise.all([
    jobMaterials(pool, { ...identity, jobId }),
    authorizedAggregateAttachments(pool, { ...identity, jobId }),
    management && open
      ? fieldReadiness(pool, { ...identity, jobId })
      : Promise.resolve(null),
  ]);
  const allVisitAssignments = await visitTeams(pool, {
    ...identity,
    visitIds: visits.map((visit) => visit.id),
  });
  const visitAssignments = visits.map((visit) =>
      allVisitAssignments.filter(
        (assignment) => assignment.visit_id === visit.id,
      ),
    ),
    label = (id: string) =>
      members.find((m) => m.id === id)?.display_name ?? "Atribuição atual",
    error = fieldErrorMessage(code),
    date = (d: Date) => d.toLocaleString("pt-BR", { timeZone: org.timezone }),
    nextPosition = Math.max(0, ...checklist.map((c) => c.position)) + 1,
    jobScope = management || assignments.some((a) => !a.revoked_at);
  const base = `/o/${org.slug}`,
    current = recordLink(`${base}/jobs/${jobId}`, returnTo, base),
    workContext = management
      ? await jobWorkContext(pool, {
          organizationId: org.id,
          verifiedUserId: session.userId,
          jobId,
        })
      : null;
  return (
    <main className="app-shell field-page">
      <ClientScopeCleaner scope={`${session.userId}:${org.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">{job.public_number}</p>
          <h1>{job.title}</h1>
          <p>
            <strong>{fieldStatusLabel(job.status)}</strong>
          </p>
        </div>
        <Link href={`/o/${org.slug}/jobs`}>Serviços</Link>
      </header>
      <nav className="shell-nav" aria-label="Field">
        {management ? (
          <Link
            href={recordLink(
              `/o/${org.slug}/receivables?sourceKind=JOB&sourceId=${job.id}`,
              current,
              base,
            )}
          >
            Emitir obrigação
          </Link>
        ) : null}
        <Link href={`/o/${org.slug}/calendar`}>Agenda</Link>
        {management ? (
          <Link href={`/o/${org.slug}/customers/${job.customer_id}`}>
            Contexto do cliente
          </Link>
        ) : null}
      </nav>
      {error ? (
        <p role="alert" className="error-message">
          {error}
        </p>
      ) : null}
      <RecordBack
        worker={!management}
        base={base}
        returnTo={returnTo}
        fallback={`${base}/jobs`}
        label="Voltar à lista"
      />
      {management && job.status !== "IN_PROGRESS" ? (
        <section
          className="workspace-card work-next"
          aria-labelledby="next-work-title"
        >
          <p className="eyebrow">Próximo passo</p>
          <h2 id="next-work-title">
            {
              (
                {
                  DRAFT: "Preparar o atendimento",
                  READY: "Iniciar o serviço",
                  ON_HOLD: "Retomar o serviço",
                  COMPLETED: "Consultar a entrega realizada",
                  CANCELLED: "Consultar o trabalho cancelado",
                } as Record<string, string>
              )[job.status]
            }
          </h2>
          <p>
            {job.status === "DRAFT"
              ? "Confira o escopo, agende as visitas e prepare os requisitos do atendimento. Se não haverá visita, registre a justificativa autorizada."
              : job.status === "READY"
                ? "A preparação foi registrada. Inicie o serviço para conduzir as visitas e a execução."
                : job.status === "ON_HOLD"
                  ? "O serviço está pausado. Confira o motivo e retome quando puder continuar."
                  : job.status === "COMPLETED"
                    ? "A entrega operacional está registrada. Consulte as evidências e a ordem de serviço; um retorno técnico cria outro atendimento."
                    : "O histórico permanece disponível. O cancelamento operacional não apaga compromissos financeiros."}
          </p>
          <Link
            className="button button-outline"
            href={open ? "#job-controls" : "#completion-title"}
          >
            {open ? "Abrir controle do serviço" : "Consultar fechamento"}
          </Link>
        </section>
      ) : null}
      {readiness ? <FieldReadinessPanel readiness={readiness} /> : null}
      {workContext ? (
        <WorkRelations context={workContext} base={base} current={current} />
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
            <CommandForm
              messages={fieldMessages}
              action={prepareJobAction}
              className="stack-form"
            >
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
            </CommandForm>
          ) : null}
          {job.status === "READY" || job.status === "ON_HOLD" ? (
            <CommandForm messages={fieldMessages} action={startJobAction}>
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
            </CommandForm>
          ) : null}
          {job.status === "READY" || job.status === "IN_PROGRESS" ? (
            <CommandForm
              messages={fieldMessages}
              action={holdJobAction}
              className="inline-form"
            >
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
            </CommandForm>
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
                <CommandForm
                  messages={fieldMessages}
                  action={revokeJobAssignmentAction}
                >
                  <FieldHidden
                    slug={org.slug}
                    jobId={job.id}
                    version={a.version}
                  />
                  <input type="hidden" name="assignmentId" value={a.id} />
                  <button className="secondary-button">
                    Revogar atribuição do serviço
                  </button>
                </CommandForm>
              ) : null}
            </div>
          ))}
        {management && open ? (
          <CommandForm
            messages={fieldMessages}
            action={assignJobAction}
            className="inline-form"
          >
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
          </CommandForm>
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
              id={`visit-${v.id}`}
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
                      <CommandForm
                        messages={fieldMessages}
                        action={revokeVisitAssignmentAction}
                      >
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
                      </CommandForm>
                    ) : null}
                  </div>
                ))}
              {management &&
              open &&
              (v.status === "SCHEDULED" || v.status === "IN_PROGRESS") ? (
                <CommandForm
                  messages={fieldMessages}
                  action={assignVisitAction}
                  className="inline-form"
                >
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
                </CommandForm>
              ) : null}
              {job.status === "IN_PROGRESS" && v.status === "SCHEDULED" ? (
                <CommandForm
                  messages={fieldMessages}
                  action={startVisitAction}
                  className="stack-form"
                >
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
                </CommandForm>
              ) : null}
              {job.status === "IN_PROGRESS" && v.status === "IN_PROGRESS" ? (
                <CommandForm
                  messages={fieldMessages}
                  action={completeVisitAction}
                  className="stack-form"
                >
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
                </CommandForm>
              ) : null}
              {management && open && v.status === "SCHEDULED" ? (
                <details>
                  <summary>Reagendar ou encerrar agendamento</summary>
                  <CommandForm
                    messages={fieldMessages}
                    action={rescheduleVisitAction}
                    className="stack-form"
                  >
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
                  </CommandForm>
                  <CommandForm
                    messages={fieldMessages}
                    action={markNoShowAction}
                    className="inline-form"
                  >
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
                  </CommandForm>
                  <CommandForm
                    messages={fieldMessages}
                    action={cancelVisitAction}
                    className="inline-form"
                  >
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
                  </CommandForm>
                </details>
              ) : null}
            </article>
          ))}
        </div>
        {management && open ? (
          <CommandForm
            messages={fieldMessages}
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
          </CommandForm>
        ) : null}
      </section>
      <section className="workspace-card" aria-labelledby="checklist-title">
        <h2 id="checklist-title">Checklist</h2>
        <ul className="entity-list">
          {checklist.map((c) => (
            <li key={c.id} id={`checklist-${c.id}`} className="entity-card">
              {c.done ? "Feito" : "Pendente"}: {c.label}
              {c.required ? " · Obrigatório" : ""}
              {c.visit_id ? " · Da visita" : " · Do serviço"}
              {open ? (
                <CommandForm
                  messages={fieldMessages}
                  action={
                    c.done ? undoChecklistAction : completeChecklistAction
                  }
                  className="stack-form"
                >
                  <FieldHidden
                    slug={org.slug}
                    jobId={job.id}
                    version={c.version}
                  />
                  <input type="hidden" name="checklistItemId" value={c.id} />
                  <label htmlFor={`check-note-${c.id}`}>Nota do item</label>
                  <input
                    id={`check-note-${c.id}`}
                    name="note"
                    defaultValue={c.note ?? ""}
                    maxLength={10000}
                  />
                  <button>
                    {c.done ? "Desmarcar item" : "Marcar item feito"}
                  </button>
                </CommandForm>
              ) : null}
            </li>
          ))}
        </ul>
        {management && job.status === "DRAFT" ? (
          <CommandForm
            messages={fieldMessages}
            action={instantiateChecklistAction}
            className="stack-form"
          >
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
          </CommandForm>
        ) : null}
      </section>
      <section className="workspace-card" aria-labelledby="materials-title">
        <h2 id="materials-title">Materiais utilizados</h2>
        <ul className="entity-list">
          {materials.map((m) => (
            <li className="entity-card" key={m.id}>
              <p>
                {m.description} · {m.quantity} {m.unit}
                {m.voided_at ? " · Anulado" : ""}
              </p>
              {management &&
              m.cost_minor !== undefined &&
              m.cost_minor !== null ? (
                <p>Custo informado: {m.cost_minor} centavos</p>
              ) : null}
              {m.void_reason ? <p>{m.void_reason}</p> : null}
              {!m.voided_at ? (
                <CommandForm
                  messages={fieldMessages}
                  action={voidMaterialAction}
                  className="stack-form"
                >
                  <FieldHidden
                    slug={org.slug}
                    jobId={job.id}
                    version={m.version}
                  />
                  <input type="hidden" name="materialUsageId" value={m.id} />
                  <label htmlFor={`void-${m.id}`}>Motivo da anulação</label>
                  <input
                    id={`void-${m.id}`}
                    name="reason"
                    required
                    maxLength={1000}
                  />
                  <button className="secondary-button">
                    Anular apontamento
                  </button>
                </CommandForm>
              ) : null}
            </li>
          ))}
        </ul>
        {open ? (
          <CommandForm
            messages={fieldMessages}
            action={recordMaterialAction}
            className="stack-form"
          >
            <FieldHidden slug={org.slug} jobId={job.id} version={job.version} />
            <label htmlFor="material-scope">Escopo do material</label>
            <select id="material-scope" name="visitId">
              {jobScope ? <option value="">Serviço inteiro</option> : null}
              {visits.map((v, i) => (
                <option key={v.id} value={v.id}>
                  Visita {i + 1}
                </option>
              ))}
            </select>
            <label htmlFor="material-description">Material utilizado</label>
            <input
              id="material-description"
              name="description"
              required
              maxLength={512}
            />
            <label htmlFor="material-unit">Unidade</label>
            <select id="material-unit" name="unit">
              <option>UN</option>
              <option>M</option>
              <option>KG</option>
              <option>H</option>
            </select>
            <label htmlFor="material-scale">
              Casas decimais (UN:0; M/KG:3; H:2)
            </label>
            <input
              id="material-scale"
              name="quantityScale"
              type="number"
              min="0"
              max="6"
              defaultValue="0"
              required
            />
            <label htmlFor="material-quantity">
              Quantidade (use ponto decimal)
            </label>
            <input
              id="material-quantity"
              name="quantity"
              inputMode="decimal"
              required
              pattern="[0-9]+(\.[0-9]+)?"
            />
            {management ? (
              <>
                <label htmlFor="material-cost">
                  Custo opcional em centavos
                </label>
                <input
                  id="material-cost"
                  name="costMinor"
                  inputMode="numeric"
                  pattern="[0-9]+"
                />
              </>
            ) : null}
            <button>Registrar material</button>
          </CommandForm>
        ) : null}
      </section>
      <section className="workspace-card" aria-labelledby="files-title">
        <h2 id="files-title">Evidências e documentos</h2>
        <p>Evidências exigidas para concluir: {job.evidence_required_count}.</p>
        <ul className="entity-list">
          {attachments.map((a, i) => (
            <li className="entity-card" key={a.id}>
              {a.status === "READY" ? (
                <a href={`/o/${org.slug}/files/${a.stored_object_id}`}>
                  {a.purpose === "PDF"
                    ? "Baixar ordem de serviço PDF"
                    : `Baixar evidência ${i + 1}`}
                </a>
              ) : (
                <span>
                  {a.purpose === "PDF" ? "Ordem de serviço PDF" : "Arquivo"} ·{" "}
                  {a.status === "PENDING"
                    ? ["TERMINAL", "RECONCILIATION"].includes(
                        a.document_status ?? "",
                      )
                      ? "Falha no processamento — descarte a reserva e solicite novamente"
                      : a.expires_at.getTime() <= Date.now()
                        ? "Reserva expirada — descarte e solicite novamente"
                        : "Aguardando processamento"
                    : a.status === "REJECTED"
                      ? "Reserva descartada"
                      : "Indisponível"}
                </span>
              )}
              {a.status === "PENDING" && (management || a.purpose !== "PDF") ? (
                <CommandForm
                  messages={fieldMessages}
                  action={discardFieldReservationAction}
                >
                  <FieldHidden
                    slug={org.slug}
                    jobId={job.id}
                    version={a.version}
                  />
                  <input
                    type="hidden"
                    name="objectId"
                    value={a.stored_object_id}
                  />
                  <button className="secondary-button">
                    Descartar reserva pendente
                  </button>
                </CommandForm>
              ) : null}
            </li>
          ))}
        </ul>
        {open ? (
          <FieldUpload
            slug={org.slug}
            jobId={job.id}
            version={job.version}
            jobScope={jobScope}
            visits={visits.map((v, i) => ({
              id: v.id,
              label: `Visita ${i + 1}`,
            }))}
          />
        ) : null}
        {management ? (
          <CommandForm messages={fieldMessages} action={generateJobPdfAction}>
            <FieldHidden slug={org.slug} jobId={job.id} version={job.version} />
            <button>Gerar ordem de serviço PDF</button>
            <p>
              Novas emissões usam o modelo OS 2, com os registros operacionais
              desta solicitação. Documentos anteriores permanecem preservados.
              Atualize esta página após o processamento.
            </p>
          </CommandForm>
        ) : null}
      </section>
      {management ? (
        <section className="workspace-card" aria-labelledby="completion-title">
          <h2 id="completion-title">Fechamento e retorno</h2>
          {job.status === "IN_PROGRESS" ? (
            <CommandForm
              messages={fieldMessages}
              action={completeJobAction}
              className="stack-form"
            >
              <FieldHidden
                slug={org.slug}
                jobId={job.id}
                version={job.version}
              />
              <label htmlFor="delivery-note">Registro da entrega</label>
              <textarea
                id="delivery-note"
                name="deliveryNote"
                required
                maxLength={10000}
              />
              <label className="checkbox-row">
                <input type="checkbox" name="deliveryAcknowledged" required />
                Confirmo que a entrega operacional foi reconhecida.
              </label>
              <button>Concluir serviço</button>
            </CommandForm>
          ) : null}
          {open ? (
            <CommandForm
              messages={fieldMessages}
              action={cancelJobAction}
              className="stack-form"
            >
              <FieldHidden
                slug={org.slug}
                jobId={job.id}
                version={job.version}
              />
              <label htmlFor="cancel-job">
                Motivo do cancelamento do serviço
              </label>
              <input id="cancel-job" name="reason" required maxLength={10000} />
              <button className="secondary-button">Cancelar serviço</button>
              <p>
                Uma visita em andamento precisa ter seu resultado registrado
                antes do cancelamento.
              </p>
            </CommandForm>
          ) : null}
          {job.status === "COMPLETED" ? (
            <CommandForm
              messages={fieldMessages}
              action={returnJobAction}
              className="stack-form"
            >
              <FieldHidden
                slug={org.slug}
                jobId={job.id}
                version={job.version}
              />
              <label htmlFor="return-reason">Motivo do retorno técnico</label>
              <textarea
                id="return-reason"
                name="reason"
                required
                maxLength={10000}
              />
              <button>Criar retorno técnico</button>
            </CommandForm>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
