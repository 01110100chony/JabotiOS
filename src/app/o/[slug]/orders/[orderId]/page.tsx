import {
  textileOrderReadiness,
  textileOperationPrerequisites,
  textileQuantityComposition,
  textileQuantityEvent,
} from "@/server/execution/textile-readiness";
import {
  TextileItemQuantities,
  TextileOperationQuantities,
  TextileOperationRequirements,
  TextileCompletionPanel,
  TextileCompositionPanel,
  quantityEventHref,
  deliveryLimit,
} from "@/app/components/textile-quantities";
import { orderWorkContext } from "@/server/execution/work-context";
import { WorkRelations, RecordBack } from "@/app/components/work-relations";
import { recordLink } from "@/app/navigation-context";
import { CommandForm } from "@/app/components/command-form";
import { textileErrors } from "@/app/components/textile-controls";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { teamRoster } from "@/server/access/team-queries";
import {
  orderProgress,
  productionItems,
  assignedOperations,
  operationDetail,
  operationForOrder,
  textileCustomerContext,
  textileAttachments,
  quantityHistory,
} from "@/server/execution/textile-queries";
import { quantityUnits } from "@/server/execution/textile-balances";
import * as action from "@/app/actions/textile";
import {
  TextileHidden as Hidden,
  TextileItemFields,
  TextileError,
  textileStatus,
  quantityKindLabel,
  displayQuantity as q,
} from "@/app/components/textile-controls";
import { TextileCorrections } from "@/app/components/textile-corrections";
import { TextileUpload } from "@/app/components/textile-upload";
export const dynamic = "force-dynamic";
function offset(value: string | undefined) {
  return value && /^[0-9]{1,6}$/u.test(value) ? Number(value) : 0;
}
export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; orderId: string }>;
  searchParams: Promise<{
    error?: string;
    returnTo?: string;
    operationOffset?: string;
    historyOffset?: string;
    quantityItem?: string;
    quantityOperation?: string;
    quantityFilter?: string;
    quantityCursor?: string;
    quantityEvent?: string;
    eventCursor?: string;
    focusOperation?: string;
  }>;
}) {
  const session = await requireVerifiedSession(),
    { slug, orderId } = await params,
    search = await searchParams,
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(orderId))
    notFound();
  const query = {
      organizationId: org.id,
      verifiedUserId: session.userId,
      orderId,
    },
    order = await orderProgress(pool, query);
  if (!order) notFound();
  const management = org.role !== "WORKER",
    opOffset = offset(search.operationOffset),
    historyOffset = offset(search.historyOffset);
  let focusedOperation = null;
  let focusError = false;
  if (search.focusOperation) {
    try {
      focusedOperation = await operationForOrder(pool, {
        ...query,
        operationId: search.focusOperation,
      });
    } catch (error) {
      if (error instanceof Error && error.message === "INVALID_ID_FORMAT")
        focusError = true;
      else throw error;
    }
  }
  const [
      items,
      ops,
      files,
      history,
      customer,
      members,
      readiness,
      firstList,
      correctionRows,
    ] = await Promise.all([
      productionItems(pool, query),
      search.focusOperation
        ? Promise.resolve(focusedOperation ? [focusedOperation] : [])
        : assignedOperations(pool, { ...query, limit: 50, offset: opOffset }),
      textileAttachments(pool, query),
      quantityHistory(pool, { ...query, limit: 26, offset: historyOffset }),
      textileCustomerContext(pool, query),
      management ? teamRoster(pool, query) : Promise.resolve([]),
      management ? textileOrderReadiness(pool, query) : Promise.resolve(null),
      management
        ? assignedOperations(pool, { ...query, limit: 1 })
        : Promise.resolve([]),
      management
        ? quantityHistory(pool, { ...query, limit: 100 })
        : Promise.resolve([]),
    ]),
    balances = readiness?.items ?? [],
    first = firstList[0],
    finalId = balances[0]?.final_operation_id,
    final =
      management && finalId
        ? await operationDetail(pool, { ...query, operationId: finalId })
        : null,
    activeMembers = members.filter((m) => m.status === "ACTIVE"),
    open = !["DELIVERED", "CANCELLED"].includes(order.status),
    quantityOpen = order.status === "IN_PROGRESS";
  const operationRequirements = await textileOperationPrerequisites(pool, {
    ...query,
    operationIds: ops.map((op) => op.id),
  });
  const pageParams = new URLSearchParams({
    operationOffset: String(opOffset),
    historyOffset: String(historyOffset),
  });
  for (const key of [
    "quantityItem",
    "quantityOperation",
    "quantityFilter",
    "quantityCursor",
    "quantityEvent",
    "eventCursor",
    "focusOperation",
  ] as const) {
    const value = search[key];
    if (typeof value === "string" && value.length <= 400)
      pageParams.set(key, value);
  }
  const base = `/o/${org.slug}`,
    current = recordLink(
      `${base}/orders/${orderId}?${pageParams}`,
      search.returnTo,
      base,
    ),
    workContext = management
      ? await orderWorkContext(pool, {
          organizationId: org.id,
          verifiedUserId: session.userId,
          orderId,
        })
      : null;
  let composition: Awaited<ReturnType<typeof textileQuantityComposition>> =
    null;
  let selectedEvent: Awaited<ReturnType<typeof textileQuantityEvent>> = null;
  let compositionError = "";
  const compositionRequested = Boolean(
    search.quantityItem ||
    search.quantityOperation ||
    search.quantityEvent ||
    search.quantityCursor ||
    search.quantityFilter ||
    search.eventCursor,
  );
  try {
    if (search.quantityEvent)
      selectedEvent = await textileQuantityEvent(pool, {
        ...query,
        eventId: search.quantityEvent,
        ...(search.eventCursor ? { cursor: search.eventCursor } : {}),
      });
    const selectedItem = selectedEvent?.selected.item_id ?? search.quantityItem;
    const selectedOperation =
      selectedEvent?.selected.operation_id ?? search.quantityOperation;
    if (selectedItem)
      composition = await textileQuantityComposition(pool, {
        ...query,
        itemId: selectedItem,
        ...(selectedOperation ? { operationId: selectedOperation } : {}),
        ...(search.quantityFilter ? { filter: search.quantityFilter } : {}),
        ...(search.quantityCursor ? { cursor: search.quantityCursor } : {}),
      });
  } catch (error) {
    if (
      error instanceof Error &&
      [
        "INVALID_ID_FORMAT",
        "INVALID_QUANTITY_CURSOR",
        "INVALID_QUANTITY_FILTER",
        "FORBIDDEN",
      ].includes(error.message)
    )
      compositionError = error.message;
    else throw error;
  }
  const correctionOrigin = selectedEvent?.original ?? selectedEvent?.selected;
  const pageHref = (values: Record<string, string>, hash?: string) => {
    const url = new URL(current, "http://navigation.invalid");
    for (const [key, value] of Object.entries(values)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    url.hash = hash ?? "";
    return url.pathname + url.search + url.hash;
  };
  return (
    <main className="app-shell textile-page textile-detail">
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name} · Operação têxtil</p>
          <h1>{order.title}</h1>
          <p>
            {textileStatus(order.status)} · Prazo{" "}
            {order.due_date.split("-").reverse().join("/")}
          </p>
          {customer ? <p>{customer.display_name}</p> : null}
        </div>
        <Link href={`/o/${org.slug}/orders`}>Ordens</Link>
      </header>
      {management ? (
        <Link
          href={recordLink(
            `/o/${org.slug}/receivables?sourceKind=PRODUCTION_ORDER&sourceId=${order.id}`,
            current,
            base,
          )}
        >
          Emitir obrigação
        </Link>
      ) : null}
      <RecordBack
        worker={!management}
        base={base}
        returnTo={search.returnTo}
        fallback={`${base}/orders`}
        label="Voltar à lista"
      />
      {readiness ? (
        <TextileCompletionPanel
          readiness={readiness}
          current={current}
          timezone={org.timezone}
        />
      ) : null}
      {workContext ? (
        <WorkRelations context={workContext} base={base} current={current} />
      ) : null}
      <TextileError code={search.error} />
      {compositionRequested ? (
        compositionError ? (
          <section className="workspace-card" id="quantity-composition">
            <h2>Confira a composição selecionada</h2>
            <p role="alert">
              {compositionError === "FORBIDDEN"
                ? "Esta composição não está disponível na sua atribuição."
                : "A referência ou o filtro desta composição é inválido."}
            </p>
            <Link
              href={pageHref(
                {
                  quantityItem: "",
                  quantityOperation: "",
                  quantityFilter: "",
                  quantityCursor: "",
                  quantityEvent: "",
                  eventCursor: "",
                },
                "quantity-history-title",
              )}
            >
              Voltar aos apontamentos
            </Link>
          </section>
        ) : (
          <TextileCompositionPanel
            composition={composition}
            event={selectedEvent}
            current={current}
            timezone={org.timezone}
          />
        )
      ) : null}
      {management ? (
        <section className="workspace-card">
          <h2 id="order-controls">Conduzir a ordem</h2>
          <div className="inline-form">
            {order.status === "DRAFT" ? (
              <CommandForm
                messages={textileErrors}
                action={action.releaseProductionOrderAction}
              >
                <Hidden
                  slug={org.slug}
                  orderId={orderId}
                  version={order.version}
                />
                <button>Liberar ordem</button>
              </CommandForm>
            ) : null}
            {["READY", "ON_HOLD"].includes(order.status) ? (
              <CommandForm
                messages={textileErrors}
                action={action.startProductionOrderAction}
              >
                <Hidden
                  slug={org.slug}
                  orderId={orderId}
                  version={order.version}
                />
                <button>
                  {order.status === "ON_HOLD"
                    ? "Retomar produção"
                    : "Iniciar produção"}
                </button>
              </CommandForm>
            ) : null}
            {quantityOpen ? (
              <>
                <CommandForm
                  messages={textileErrors}
                  action={action.holdProductionOrderAction}
                  className="stack-form"
                >
                  <Hidden
                    slug={org.slug}
                    orderId={orderId}
                    version={order.version}
                  />
                  <label htmlFor="hold-reason">Motivo da pausa</label>
                  <input
                    id="hold-reason"
                    name="reason"
                    required
                    maxLength={1000}
                  />
                  <button>Pausar produção</button>
                </CommandForm>
                <CommandForm
                  messages={textileErrors}
                  action={action.markReadyForDeliveryAction}
                >
                  <Hidden
                    slug={org.slug}
                    orderId={orderId}
                    version={order.version}
                  />
                  <button>Marcar pronta para entrega</button>
                </CommandForm>
              </>
            ) : null}
            {order.status === "READY_FOR_DELIVERY" ? (
              <CommandForm
                messages={textileErrors}
                action={action.deliverOrderAction}
              >
                <Hidden
                  slug={org.slug}
                  orderId={orderId}
                  version={order.version}
                />
                <button>Concluir entrega da ordem</button>
              </CommandForm>
            ) : null}
          </div>
          <p>
            A entrega de parte da quantidade mantém a ordem aberta. O
            encerramento exige toda a quantidade acordada.
          </p>
        </section>
      ) : null}
      <section className="workspace-card">
        <h2>Itens da ordem</h2>
        <ol className="quote-items">
          {items.map((i) => (
            <li key={i.id}>
              <strong>
                {i.position}. {i.description}
              </strong>
              <p>
                Plano original: {q(i.planned_quantity)} {i.unit}
              </p>
              {management && order.status === "DRAFT" ? (
                <details>
                  <summary>Editar item</summary>
                  <CommandForm
                    messages={textileErrors}
                    action={action.editDraftProductionItemAction}
                    className="stack-form"
                  >
                    <Hidden
                      slug={org.slug}
                      orderId={orderId}
                      itemId={i.id}
                      version={i.version}
                    />
                    <TextileItemFields prefix={`edit-${i.id}`} item={i} />
                    <button>Salvar item</button>
                  </CommandForm>
                </details>
              ) : null}
            </li>
          ))}
        </ol>
        {management && order.status === "DRAFT" ? (
          <details>
            <summary>Adicionar item</summary>
            <CommandForm
              messages={textileErrors}
              action={action.addProductionItemAction}
              className="stack-form"
            >
              <Hidden
                slug={org.slug}
                orderId={orderId}
                version={order.version}
              />
              <TextileItemFields
                prefix="add"
                position={Math.max(0, ...items.map((i) => i.position)) + 1}
              />
              <button>Adicionar item</button>
            </CommandForm>
          </details>
        ) : null}
      </section>
      <section className="workspace-card">
        <h2>{management ? "Etapas da produção" : "Minhas etapas"}</h2>
        {ops.map((op) => {
          const requirements = operationRequirements.find(
              (p) => p.id === op.id,
            ),
            ownBalances = requirements?.balances ?? [],
            mayStart =
              ownBalances.length > 0 &&
              ownBalances.every((b) => b.previous_closed) &&
              requirements?.responsible_active === true;
          return (
            <article
              className="textile-operation"
              key={op.id}
              id={`operation-${op.id}`}
              aria-label={`Etapa ${op.sequence_no}: ${op.name}`}
            >
              <h3>
                {op.sequence_no}. {op.name}
              </h3>
              <p>
                {textileStatus(op.status)}
                {op.external_executor_label
                  ? ` · Executor externo: ${op.external_executor_label}`
                  : ""}
              </p>
              {management ? (
                <p>
                  Responsável:{" "}
                  {members.find((m) => m.id === op.responsible_membership_id)
                    ?.display_name ?? "Atribuição necessária"}
                </p>
              ) : (
                <p>Operação atribuída a você.</p>
              )}
              {requirements ? (
                <TextileOperationRequirements
                  operation={requirements}
                  orderStatus={order.status}
                  current={current}
                />
              ) : null}
              <details
                className="operation-quantity-details"
                open={op.status === "IN_PROGRESS"}
              >
                <summary>Quantidades desta etapa</summary>
                {ownBalances.map((b) => {
                  const item = items.find((i) => i.id === b.item_id);
                  return item ? (
                    <TextileOperationQuantities
                      key={b.item_id}
                      item={item}
                      operationId={op.id}
                      balance={b}
                      current={current}
                    />
                  ) : null;
                })}
              </details>
              {management &&
              open &&
              ["PENDING", "IN_PROGRESS"].includes(op.status) ? (
                <details>
                  <summary>Atribuir responsável</summary>
                  <CommandForm
                    messages={textileErrors}
                    action={action.assignOperationAction}
                    className="stack-form"
                  >
                    <Hidden
                      slug={org.slug}
                      orderId={orderId}
                      operationId={op.id}
                      version={op.version}
                    />
                    <label htmlFor={`member-${op.id}`}>
                      Responsável interno
                    </label>
                    <select
                      id={`member-${op.id}`}
                      name="membershipId"
                      required
                      defaultValue={op.responsible_membership_id ?? ""}
                    >
                      <option value="">Selecione</option>
                      {activeMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.display_name}
                        </option>
                      ))}
                    </select>
                    <button>Salvar responsável</button>
                  </CommandForm>
                </details>
              ) : null}
              {op.status === "PENDING" && quantityOpen ? (
                <CommandForm
                  messages={textileErrors}
                  action={action.startOperationAction}
                >
                  <Hidden
                    slug={org.slug}
                    orderId={orderId}
                    operationId={op.id}
                    version={op.version}
                  />
                  <button disabled={!mayStart}>Iniciar etapa</button>
                  {!mayStart ? (
                    <p>Aguardando encerramento da etapa anterior.</p>
                  ) : null}
                </CommandForm>
              ) : null}
              {op.status === "IN_PROGRESS" && quantityOpen ? (
                <>
                  <CommandForm
                    messages={textileErrors}
                    action={action.recordQuantityAction}
                    className="stack-form"
                  >
                    <Hidden
                      slug={org.slug}
                      orderId={orderId}
                      operationId={op.id}
                      version={op.version}
                    />
                    <label htmlFor={`item-${op.id}`}>Item do apontamento</label>
                    <select id={`item-${op.id}`} name="itemId" required>
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.description} · {i.unit}
                        </option>
                      ))}
                    </select>
                    <label htmlFor={`kind-${op.id}`}>Tipo de apontamento</label>
                    <select id={`kind-${op.id}`} name="kind">
                      <option value="GOOD">Saída boa</option>
                      <option value="LOSS">Perda no processo</option>
                      <option value="REWORK_OPEN">Abrir retrabalho</option>
                      <option value="REWORK_PASS">
                        Passagem de retrabalho
                      </option>
                      <option value="REWORK_RESOLVE">
                        Resolver retrabalho
                      </option>
                    </select>
                    <label htmlFor={`quantity-${op.id}`}>
                      Quantidade do apontamento
                    </label>
                    <input
                      id={`quantity-${op.id}`}
                      name="quantity"
                      inputMode="decimal"
                      required
                    />
                    <p>
                      Use ponto para decimais. Passagens medem esforço e não
                      criam peças.
                    </p>
                    <button>Registrar apontamento</button>
                  </CommandForm>
                  <CommandForm
                    messages={textileErrors}
                    action={action.completeOperationAction}
                  >
                    <Hidden
                      slug={org.slug}
                      orderId={orderId}
                      operationId={op.id}
                      version={op.version}
                    />
                    <button>Concluir etapa</button>
                  </CommandForm>
                </>
              ) : null}
              {management &&
              op.status === "PENDING" &&
              ["READY", "IN_PROGRESS"].includes(order.status) ? (
                <details>
                  <summary>Pular etapa com autorização</summary>
                  <p>
                    O desvio não registra produção; a próxima etapa recebe
                    apenas a disponibilidade anterior.
                  </p>
                  <CommandForm
                    messages={textileErrors}
                    action={action.skipOperationAction}
                    className="stack-form"
                  >
                    <Hidden
                      slug={org.slug}
                      orderId={orderId}
                      operationId={op.id}
                      version={op.version}
                    />
                    <label htmlFor={`skip-${op.id}`}>Motivo do desvio</label>
                    <input
                      id={`skip-${op.id}`}
                      name="reason"
                      required
                      maxLength={1000}
                    />
                    <button>Pular etapa</button>
                  </CommandForm>
                </details>
              ) : null}
            </article>
          );
        })}
        {search.focusOperation ? (
          <p>
            {focusError
              ? "A referência da etapa é inválida."
              : ops.length
                ? "Etapa selecionada."
                : "Esta etapa não está disponível no seu acesso."}{" "}
            <Link href={pageHref({ focusOperation: "" }, "operations-title")}>
              Ver sequência completa
            </Link>
          </p>
        ) : null}
        <nav aria-label="Paginação de operações">
          {!search.focusOperation && opOffset > 0 ? (
            <Link
              href={pageHref(
                { operationOffset: String(Math.max(0, opOffset - 50)) },
                "operations-title",
              )}
            >
              Etapas anteriores
            </Link>
          ) : null}
          {!search.focusOperation && ops.length === 50 ? (
            <Link
              href={pageHref(
                { operationOffset: String(opOffset + 50) },
                "operations-title",
              )}
            >
              Próximas etapas
            </Link>
          ) : null}
        </nav>
      </section>
      {management ? (
        <section className="workspace-card">
          <h2 id="balances-title">Quantidades e entregas por item</h2>
          {balances.map((b) => (
            <article
              key={b.item_id}
              id={`balance-${b.item_id}`}
              aria-label={`Quantidades e entregas de ${b.description}`}
              className="textile-item"
            >
              <h3>{b.description}</h3>
              <TextileItemQuantities
                item={{ id: b.item_id, description: b.description }}
                balance={b}
                active={open}
                current={current}
              />
              {final &&
              ["IN_PROGRESS", "READY_FOR_DELIVERY"].includes(order.status) ? (
                <CommandForm
                  messages={textileErrors}
                  action={action.recordDeliveryAction}
                  className="stack-form"
                >
                  <Hidden
                    slug={org.slug}
                    orderId={orderId}
                    operationId={final.id}
                    itemId={b.item_id}
                    version={final.version}
                  />
                  <label htmlFor={`delivery-${b.item_id}`}>
                    Quantidade entregue
                  </label>
                  <input
                    id={`delivery-${b.item_id}`}
                    name="quantity"
                    required
                    inputMode="decimal"
                  />
                  <p>
                    Limite desta entrega: {q(deliveryLimit(b))} {b.unit}. A
                    conferência final será feita ao registrar.
                  </p>
                  <button disabled={quantityUnits(deliveryLimit(b)) === 0n}>
                    Registrar entrega parcial ou total
                  </button>
                  {quantityUnits(deliveryLimit(b)) === 0n ? (
                    <p>
                      Confira a produção boa e o restante do combinado antes de
                      registrar outra entrega.
                    </p>
                  ) : null}
                </CommandForm>
              ) : null}
              {final &&
              ["IN_PROGRESS", "READY_FOR_DELIVERY", "DELIVERED"].includes(
                order.status,
              ) ? (
                <details>
                  <summary>Registrar perda final</summary>
                  <CommandForm
                    messages={textileErrors}
                    action={action.recordFinalLossAction}
                    className="stack-form"
                  >
                    <Hidden
                      slug={org.slug}
                      orderId={orderId}
                      operationId={final.id}
                      itemId={b.item_id}
                      version={final.version}
                    />
                    <input
                      type="hidden"
                      name="scopeOperationExpectedVersion"
                      value={first?.version ?? ""}
                    />
                    <label htmlFor={`loss-${b.item_id}`}>
                      Quantidade perdida após produção
                    </label>
                    <input
                      id={`loss-${b.item_id}`}
                      name="quantity"
                      required
                      inputMode="decimal"
                    />
                    <label htmlFor={`loss-scope-${b.item_id}`}>
                      Redução de escopo acordada, se houver
                    </label>
                    <input
                      id={`loss-scope-${b.item_id}`}
                      name="scopeReductionQuantity"
                      inputMode="decimal"
                    />
                    <label htmlFor={`loss-reason-${b.item_id}`}>
                      Motivo e acordo
                    </label>
                    <input
                      id={`loss-reason-${b.item_id}`}
                      name="reason"
                      maxLength={1000}
                      required
                    />
                    <button>Registrar perda final</button>
                  </CommandForm>
                </details>
              ) : null}
              {first &&
              [
                "READY",
                "IN_PROGRESS",
                "ON_HOLD",
                "READY_FOR_DELIVERY",
              ].includes(order.status) ? (
                <details>
                  <summary>Reduzir escopo acordado</summary>
                  <p>
                    A redução preserva o plano original e a produção já
                    registrada.
                  </p>
                  <CommandForm
                    messages={textileErrors}
                    action={action.reduceScopeAction}
                    className="stack-form"
                  >
                    <Hidden
                      slug={org.slug}
                      orderId={orderId}
                      itemId={b.item_id}
                      version={first.version}
                    />
                    <label htmlFor={`scope-${b.item_id}`}>
                      Quantidade a reduzir
                    </label>
                    <input
                      id={`scope-${b.item_id}`}
                      name="quantity"
                      inputMode="decimal"
                      required
                    />
                    <label htmlFor={`scope-reason-${b.item_id}`}>
                      Motivo do acordo
                    </label>
                    <input
                      id={`scope-reason-${b.item_id}`}
                      name="reason"
                      required
                      maxLength={1000}
                    />
                    <button>Confirmar redução de escopo</button>
                  </CommandForm>
                </details>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}
      <section className="workspace-card">
        <h2 id="textile-files-title">Arquivos e evidências</h2>
        {open ? (
          <TextileUpload
            slug={org.slug}
            orderId={orderId}
            version={order.version}
            orderScope={management}
            operations={ops.map((o) => ({
              id: o.id,
              label: `${o.sequence_no}. ${o.name}`,
            }))}
          />
        ) : null}
        <ul>
          {files.map((file) => (
            <li key={file.id}>
              {file.purpose === "REFERENCE" ? "Referência" : "Evidência"} ·{" "}
              {file.status === "READY" ? (
                <Link
                  href={`/o/${org.slug}/orders/${orderId}/files/${file.id}`}
                >
                  Abrir arquivo
                </Link>
              ) : file.status === "PENDING" ? (
                <>
                  <span>Envio pendente</span>
                  <CommandForm
                    messages={textileErrors}
                    action={action.discardTextileReservationAction}
                  >
                    <Hidden
                      slug={org.slug}
                      orderId={orderId}
                      version={file.version}
                    />
                    <input type="hidden" name="objectId" value={file.id} />
                    <button>Descartar reserva pendente</button>
                  </CommandForm>
                </>
              ) : (
                <span>Reserva rejeitada</span>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="workspace-card">
        <h2 id="quantity-history-title">Histórico de quantidades</h2>
        {!history.length ? (
          <p>Nenhum apontamento disponível neste recorte.</p>
        ) : null}
        <ol className="quote-items">
          {history.slice(0, 25).map((e) => (
            <li key={e.id}>
              {quantityKindLabel(e.kind)} · {q(e.quantity)} {e.unit}
              {e.kind !== "COMPENSATION"
                ? ` · efetivo ${q(e.effective_quantity)} ${e.unit}`
                : ""}
              <p>
                {items.find((i) => i.id === e.item_id)?.description} ·{" "}
                {e.occurred_at.toLocaleString("pt-BR", {
                  timeZone: org.timezone,
                })}
              </p>
              <p>Etapa: {e.operation_name}</p>
              {e.reason ? <p>{e.reason}</p> : null}
              <Link href={quantityEventHref(current, e.id)}>
                Abrir registro e correções
              </Link>
            </li>
          ))}
        </ol>
        {management && first ? (
          <TextileCorrections
            slug={org.slug}
            orderId={orderId}
            firstVersion={first.version}
            items={items.map((i) => ({ id: i.id, description: i.description }))}
            initialRows={correctionRows.map((e) => ({
              id: e.id,
              itemId: e.item_id,
              operationId: e.operation_id,
              version: e.operation_version,
              kind: e.kind,
              quantity: e.effective_quantity,
              unit: e.unit,
            }))}
            highlightedRow={
              correctionOrigin && correctionOrigin.kind !== "COMPENSATION"
                ? {
                    id: correctionOrigin.id,
                    itemId: correctionOrigin.item_id,
                    operationId: correctionOrigin.operation_id,
                    version: correctionOrigin.operation_version,
                    kind: correctionOrigin.kind,
                    quantity: correctionOrigin.effective_quantity,
                    unit: correctionOrigin.unit,
                  }
                : undefined
            }
            initialOffset={0}
          />
        ) : null}
        <nav aria-label="Paginação do histórico">
          {historyOffset > 0 ? (
            <Link
              href={pageHref(
                { historyOffset: String(Math.max(0, historyOffset - 25)) },
                "quantity-history-title",
              )}
            >
              Histórico anterior
            </Link>
          ) : null}
          {history.length > 25 ? (
            <Link
              href={pageHref(
                { historyOffset: String(historyOffset + 25) },
                "quantity-history-title",
              )}
            >
              Mais histórico
            </Link>
          ) : null}
        </nav>
      </section>
      {management && open ? (
        <section className="workspace-card">
          <details>
            <summary>Cancelar ordem</summary>
            <p>O cancelamento preserva produção, entregas e histórico.</p>
            <CommandForm
              messages={textileErrors}
              action={action.cancelProductionOrderAction}
              className="stack-form"
            >
              <Hidden
                slug={org.slug}
                orderId={orderId}
                version={order.version}
              />
              <label htmlFor="cancel-reason">Motivo do cancelamento</label>
              <input
                id="cancel-reason"
                name="reason"
                maxLength={1000}
                required
              />
              <button>Cancelar ordem</button>
            </CommandForm>
          </details>
        </section>
      ) : null}
    </main>
  );
}
