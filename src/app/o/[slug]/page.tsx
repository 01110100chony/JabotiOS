import Link from "next/link";
import { redirect } from "next/navigation";
import { chooseOrganizationAction } from "@/app/actions/organization";
import { Brand, Icon } from "@/app/components/brand";
import {
  myOrganizationChoices,
  resolveOrganizationBySlug,
} from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";
import { assignedJobs } from "@/server/execution/field-queries";
import { fieldStatusLabel } from "@/app/components/field-controls";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { openIntake } from "@/server/customers-sales/intake-queries";
export const dynamic = "force-dynamic";
export default async function OrganizationPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string }>;
}>) {
  const { error } = await searchParams;
  const session = await requireVerifiedSession().catch(() => null),
    { slug } = await params;
  if (!session) redirect(`/login?next=${encodeURIComponent(`/o/${slug}`)}`);
  const pool = getApplicationPool(),
    organization = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!organization) redirect("/organizations?error=membership_required");
  const identity = {
      organizationId: organization.id,
      verifiedUserId: session.userId,
    },
    management = organization.role !== "WORKER";
  const [jobs, requests, customers, choices] = await Promise.all([
    assignedJobs(pool, { ...identity, limit: 26 }),
    management
      ? openIntake(pool, { ...identity, limit: 26 })
      : Promise.resolve([]),
    management
      ? customerSearch(pool, identity, { limit: 1 })
      : Promise.resolve({ items: [], total: 0 }),
    myOrganizationChoices(pool, session.userId),
  ]);
  const base = `/o/${organization.slug}`;
  return (
    <main className="app-shell">
      <header className="overview-intro">
        <div>
          <p className="eyebrow">
            <span className="live-dot" />
            {organization.name} · Seu espaço de trabalho
          </p>
          <h1>
            Sua operação, <br />
            <em>no ritmo certo.</em>
          </h1>
          <p className="supporting-copy">
            Um olhar para o que precisa de você.
            <br />E espaço para fazer um bom trabalho.
          </p>
        </div>
        <div className="overview-actions">
          {management ? (
            <Link className="button button-outline" href={`${base}/intake`}>
              Ver demandas
              <Icon name="intake" size={17} />
            </Link>
          ) : null}
          <Link className="button" href={`${base}/calendar`}>
            Abrir minha agenda
            <Icon name="arrow" size={17} />
          </Link>
        </div>
      </header>
      {error === "FORBIDDEN" || error === "owner_required" ? (
        <p role="alert" className="error-message">
          Seu acesso não permite esta ação. Continue pelas áreas disponíveis
          para você.
        </p>
      ) : null}
      <section className="overview-metrics" aria-label="Atalhos da operação">
        {management ? (
          <Link className="metric-card" href={`${base}/intake`}>
            <div>
              <span>Demandas em aberto</span>
              <Icon name="intake" />
            </div>
            <strong>{requests.length > 25 ? "25+" : requests.length}</strong>
            <small>Novas e qualificadas · até 25 nesta visão</small>
          </Link>
        ) : null}
        <Link className="metric-card" href={`${base}/jobs`}>
          <div>
            <span>{management ? "Serviços em aberto" : "Meus serviços"}</span>
            <Icon name="jobs" />
          </div>
          <strong>{jobs.length > 25 ? "25+" : jobs.length}</strong>
          <small>Disponíveis no seu escopo · até 25 nesta visão</small>
        </Link>
        {management ? (
          <Link className="metric-card" href={`${base}/customers`}>
            <div>
              <span>Clientes na base</span>
              <Icon name="customers" />
            </div>
            <strong>{customers.total}</strong>
            <small>Pessoas e empresas · incluindo arquivados</small>
          </Link>
        ) : null}
      </section>
      <section className="workstreams" aria-label="Caminhos do trabalho">
        <Link href={`${base}/orders`} className="workstream textile-stream">
          <span className="workstream-number">01 / Produção</span>
          <Icon name="orders" size={28} />
          <h2>De etapa em etapa.</h2>
          <p>
            {management
              ? "Ordens, apontamentos e entregas. Cada item com seu caminho preservado."
              : "Suas operações atribuídas, apontamentos e evidências de trabalho."}
          </p>
          <strong>
            Produção têxtil <Icon name="arrow" size={18} />
          </strong>
        </Link>
        {management ? (
          <Link
            href={`${base}/receivables`}
            className="workstream finance-stream"
          >
            <span className="workstream-number">02 / Compromissos</span>
            <Icon name="receivables" size={28} />
            <h2>O combinado tem valor.</h2>
            <p>
              Emita obrigações explicitamente e acompanhe saldos e vencimentos
              por cliente.
            </p>
            <strong>
              Contas a receber <Icon name="arrow" size={18} />
            </strong>
          </Link>
        ) : null}
        {management ? (
          <Link href={`${base}/payments`} className="workstream payment-stream">
            <span className="workstream-number">03 / Recebimentos</span>
            <Icon name="payments" size={28} />
            <h2>Cada valor, sua história.</h2>
            <p>
              Registre o que recebeu, escolha as alocações e preserve os
              comprovantes e ajustes.
            </p>
            <strong>
              Recebimentos <Icon name="arrow" size={18} />
            </strong>
          </Link>
        ) : null}
      </section>
      <div className="overview-grid">
        <section className="workspace-card">
          <div className="section-heading">
            <h2>Trabalho em movimento</h2>
            <Link href={`${base}/jobs`}>
              Ver serviços
              <Icon name="arrow" size={15} />
            </Link>
          </div>
          <div className="recent-list">
            {jobs.length ? (
              jobs.slice(0, 5).map((job) => (
                <Link
                  key={job.id}
                  className="recent-job"
                  href={`${base}/jobs/${job.id}`}
                >
                  <span className="job-symbol">
                    <Icon name="jobs" size={18} />
                  </span>
                  <div>
                    <strong>{job.title}</strong>
                    <p>{job.address_snapshot || "Endereço a definir"}</p>
                  </div>
                  <span className="badge badge-open">
                    {fieldStatusLabel(job.status)}
                  </span>
                  <Icon name="arrow" />
                </Link>
              ))
            ) : (
              <div className="empty-state">
                <Icon name="jobs" size={30} />
                <h3>Cada serviço começa por aqui.</h3>
                <p>
                  Seus próximos trabalhos aparecem neste espaço. Acesse Serviços
                  para começar.
                </p>
                <Link className="text-link" href={`${base}/jobs`}>
                  Ir para serviços →
                </Link>
              </div>
            )}
          </div>
        </section>
        <aside className="workspace-card care-card">
          <p className="eyebrow">Um lugar para o seu trabalho</p>
          <h2>
            O cuidado está
            <br />
            nos detalhes.
          </h2>
          <p>
            Cliente com contexto. Combinado preservado. Equipe com direção. É
            assim que um bom trabalho acontece.
          </p>
          <div className="care-detail">
            <div>
              <span>Equipe</span>
              <strong>{organization.name}</strong>
            </div>
            <div>
              <span>Seu acesso</span>
              <strong>
                {organization.role === "OWNER"
                  ? "Proprietário"
                  : organization.role === "MANAGER"
                    ? "Gestor"
                    : "Equipe de campo"}
              </strong>
            </div>
            <div>
              <span>Horário local</span>
              <strong>{organization.timezone}</strong>
            </div>
          </div>
          <span className="closing-pattern" aria-hidden="true" />
        </aside>
      </div>
      <div className="overview-tip">
        <Icon name="shield" size={20} />
        <p>
          O que aparece aqui acompanha o seu acesso na equipe.
          <br />
          Você encontra os detalhes e as ações em cada área.
        </p>
      </div>
      {choices.length > 1 ? (
        <section className="workspace-card" aria-labelledby="switch-title">
          <h2 id="switch-title">Trocar de equipe</h2>
          <form action={chooseOrganizationAction} className="inline-form">
            <label htmlFor="organizationId">Organization</label>
            <select
              defaultValue={organization.id}
              id="organizationId"
              name="organizationId"
            >
              {choices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                </option>
              ))}
            </select>
            <button type="submit">Trocar</button>
          </form>
        </section>
      ) : null}
      <span className="sr-only">
        <Brand />
      </span>
    </main>
  );
}
