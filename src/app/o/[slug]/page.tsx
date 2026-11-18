import Link from "next/link";
import { redirect } from "next/navigation";
import { chooseOrganizationAction } from "@/app/actions/organization";
import { AttentionList } from "@/app/components/attention-list";
import {
  myOrganizationChoices,
  resolveOrganizationBySlug,
} from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";
import { attentionOverview } from "@/server/execution/attention-queries";
import { pilotEnabled } from "@/server/ai/config";
import { Icon } from "@/app/components/brand";
import { JabotiAsciiScene } from "@/app/components/jaboti-ascii-scene";
export const dynamic = "force-dynamic";
export default async function OrganizationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { slug } = await params,
    { error } = await searchParams;
  const session = await requireVerifiedSession().catch(() => null);
  if (!session) redirect(`/login?next=${encodeURIComponent(`/o/${slug}`)}`);
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  const base = `/o/${org.slug}`,
    management = org.role !== "WORKER";
  const [result, choices] = await Promise.all([
    attentionOverview(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
    }).catch((error) => {
      if (error instanceof Error && error.message === "FORBIDDEN") return null;
      throw error;
    }),
    myOrganizationChoices(pool, session.userId),
  ]);
  if (!result)
    return (
      <main className="app-shell">
        <h1>A operação não está disponível no seu acesso.</h1>
        <p>Confira sua equipe e a situação de acesso com um responsável.</p>
        <Link href="/organizations">Escolher uma equipe disponível</Link>
      </main>
    );
  const activeGroups = result.groups.filter((group) => group.items.length > 0);
  return (
    <main className="app-shell attention-page">
      <header className="shell-header forest-home-intro">
        <JabotiAsciiScene className="home-jaboti" />
        <div>
          <p className="eyebrow">{org.name}</p>
          <p className="home-greeting">Olá. Vamos cuidar do próximo passo?</p>
          <h1>
            {management ? "Visão da operação" : "Meu trabalho para continuar"}
          </h1>
          <p className="supporting-copy">
            Entenda o que pede uma ação e abra o registro para continuar.
          </p>
        </div>
        <div className="overview-actions">
          {management && pilotEnabled() ? (
            <Link className="button button-outline" href={`${base}/copilot`}>
              <Icon name="copilot" size={17} />
              Consultar copiloto
            </Link>
          ) : null}
          <Link className="button" href={`${base}/calendar`}>
            <Icon name="calendar" size={17} />
            Abrir minha agenda
          </Link>
          <Link className="button button-outline" href="#operation-modules">
            Abrir módulos
          </Link>
        </div>
      </header>
      {error === "FORBIDDEN" || error === "owner_required" ? (
        <p role="alert" className="error-message">
          Seu acesso não permite essa ação. Continue pelas áreas disponíveis
          para você.
        </p>
      ) : null}

      <section className="attention-intro" aria-labelledby="attention-heading">
        <h2 id="attention-heading">
          {management ? "Situações para encaminhar" : "No seu escopo"}
        </h2>
        <details className="attention-order">
          <summary>Como esta fila é organizada</summary>
          <p>
            Agrupado por situação; em cada grupo, as datas mais antigas aparecem
            primeiro. A data usada aparece em cada situação.
          </p>
          <p>
            Aceites e entregas registram acontecimentos. Os prazos de cada
            trabalho ficam no registro de origem.
          </p>
        </details>
        {!activeGroups.length ? (
          <div className="empty-state">
            <h3>
              {result.hasOperationalData
                ? "Nenhuma situação nesta fila agora."
                : "Ainda não há registros de trabalho no seu acesso."}
            </h3>
            <p>
              {result.hasOperationalData
                ? "Há registros na operação, mas nenhum atende aos critérios desta visão. Seus módulos continuam disponíveis nesta página e no menu."
                : management
                  ? "Comece pelo cliente e pela demanda, ou crie um serviço ou uma ordem quando já houver um trabalho combinado."
                  : "Seus serviços e operações aparecem quando houver uma atribuição. Consulte a agenda ou um responsável pela equipe."}
            </p>
            {management && !result.hasOperationalData ? (
              <Link
                className="button button-outline"
                href={`${base}/customers`}
              >
                Começar pelos clientes
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>
      {activeGroups.map((group) => (
        <AttentionList
          key={group.kind}
          group={group}
          base={base}
          timezone={org.timezone}
          preview
        />
      ))}
      <h2>Áreas da operação</h2>
      <nav
        id="operation-modules"
        tabIndex={-1}
        className="operation-shortcuts"
        aria-label="Acesso aos módulos"
      >
        <Link href={`${base}/jobs`}>
          <Icon name="jobs" />
          Abrir serviços
          <Icon name="arrow" size={16} />
        </Link>
        <Link href={`${base}/orders`}>
          <Icon name="orders" />
          Abrir produção têxtil
          <Icon name="arrow" size={16} />
        </Link>
        {management ? (
          <>
            <Link href={`${base}/intake`}>
              <Icon name="intake" />
              Abrir demandas
              <Icon name="arrow" size={16} />
            </Link>
            <Link href={`${base}/quotes`}>
              <Icon name="quotes" />
              Abrir orçamentos
              <Icon name="arrow" size={16} />
            </Link>
            <Link href={`${base}/customers`}>
              <Icon name="customers" />
              Abrir clientes
              <Icon name="arrow" size={16} />
            </Link>
            <Link href={`${base}/receivables`}>
              <Icon name="receivables" />
              Abrir contas a receber
              <Icon name="arrow" size={16} />
            </Link>
            <Link href={`${base}/payments`}>
              <Icon name="payments" />
              Abrir recebimentos
              <Icon name="arrow" size={16} />
            </Link>
            <Link href={`${base}/recurrence`}>
              <Icon name="recurrence" />
              Abrir recorrências
              <Icon name="arrow" size={16} />
            </Link>
          </>
        ) : null}
        <Link href={`${base}/analytics`}>
          <Icon name="analytics" />
          {management ? "Abrir indicadores" : "Abrir meus indicadores"}
          <Icon name="arrow" size={16} />
        </Link>
      </nav>
      <p className="supporting-copy">
        Esta visão acompanha seu acesso atual. Abra a origem para conferir os
        detalhes e executar a ação permitida.
      </p>
      {choices.length > 1 ? (
        <section className="workspace-card">
          <h2>Trocar de equipe</h2>
          <form action={chooseOrganizationAction} className="inline-form">
            <label htmlFor="organizationId">Equipe</label>
            <select
              id="organizationId"
              name="organizationId"
              defaultValue={org.id}
            >
              {choices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                </option>
              ))}
            </select>
            <button>Trocar</button>
          </form>
        </section>
      ) : null}
    </main>
  );
}
