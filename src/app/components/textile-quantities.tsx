import Link from "next/link";
import type {
  ItemBalance,
  OperationBalance,
} from "@/server/execution/textile-balances";
import {
  quantityText,
  quantityUnits,
} from "@/server/execution/textile-balances";
import type { ItemRow } from "@/server/execution/textile-commands";
import type {
  TextileReadiness,
  TextileOperationPrerequisite,
  TextileQuantityComposition,
  TextileQuantityEvent,
  TextileQuantityFact,
  TextileFactFilter,
} from "@/server/execution/textile-readiness";
import {
  displayQuantity as q,
  quantityKindLabel,
  textileStatus,
} from "./textile-controls";
const quantityKeys = [
  "quantityItem",
  "quantityOperation",
  "quantityFilter",
  "quantityCursor",
  "quantityEvent",
  "eventCursor",
];
function orderUrl(current: string) {
  return new URL(current, "http://navigation.invalid");
}
function relative(url: URL) {
  return url.pathname + url.search + url.hash;
}
export function quantityCompositionHref(
  current: string,
  itemId: string,
  operationId?: string,
  filter: TextileFactFilter = "all",
) {
  const url = orderUrl(current);
  for (const key of quantityKeys) url.searchParams.delete(key);
  url.searchParams.set("quantityItem", itemId);
  if (operationId) url.searchParams.set("quantityOperation", operationId);
  url.searchParams.set("quantityFilter", filter);
  url.hash = "quantity-composition";
  return relative(url);
}
export function quantityEventHref(current: string, eventId: string) {
  const url = orderUrl(current);
  url.searchParams.delete("quantityCursor");
  url.searchParams.delete("eventCursor");
  url.searchParams.set("quantityEvent", eventId);
  url.hash = "quantity-composition";
  return relative(url);
}
export function textileOperationHref(current: string, operationId: string) {
  const url = orderUrl(current);
  for (const key of quantityKeys) url.searchParams.delete(key);
  url.searchParams.set("focusOperation", operationId);
  url.hash = `operation-${operationId}`;
  return relative(url);
}
function amount(value: string, unit: string) {
  return `${q(value)} ${unit}`;
}
function owed(b: ItemBalance) {
  return quantityText(
    quantityUnits(b.agreed_quantity) - quantityUnits(b.delivered_quantity),
  );
}
export function deliveryLimit(b: ItemBalance) {
  const ready = quantityUnits(b.ready_quantity),
    remaining = quantityUnits(owed(b));
  return quantityText(ready < remaining ? ready : remaining);
}
function QuantityLink({
  current,
  itemId,
  operationId,
  filter,
  label,
  value,
  unit,
}: {
  current: string;
  itemId: string;
  operationId?: string;
  filter: TextileFactFilter;
  label: string;
  value: string;
  unit: string;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <Link
          href={quantityCompositionHref(current, itemId, operationId, filter)}
          aria-label={`Ver composição: ${label} · ${amount(value, unit)}`}
        >
          {amount(value, unit)}
        </Link>
      </dd>
    </div>
  );
}
export function TextileItemQuantities({
  item,
  balance: b,
  current,
  active,
}: {
  item: Pick<ItemRow, "id" | "description">;
  balance: ItemBalance;
  current: string;
  active: boolean;
}) {
  return (
    <div className="textile-quantity-summary">
      <p>
        Unidade combinada: <strong>{b.unit}</strong>. Plano original:{" "}
        <strong>{amount(b.planned_quantity, b.unit)}</strong>.
      </p>
      <dl className="quantity-grid">
        <QuantityLink
          current={current}
          itemId={item.id}
          filter="scope"
          label="Combinado atual"
          value={b.agreed_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          filter="final"
          label="Produção final boa"
          value={b.final_good_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          filter="delivery"
          label="Já entregue"
          value={b.delivered_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          filter="commitment"
          label="Ainda a entregar do combinado"
          value={owed(b)}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          filter="final"
          label={
            active
              ? "Disponível para entregar"
              : "Produção boa ainda não entregue"
          }
          value={b.ready_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          filter="processing"
          label="Perdas durante as etapas"
          value={b.processing_loss_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          filter="final"
          label="Perdas após a produção"
          value={b.final_loss_quantity}
          unit={b.unit}
        />
      </dl>
      <p className="supporting-copy">
        A produção final boa inclui as entregas já registradas. A entrega pode
        usar até o menor valor entre o disponível e o restante do combinado.
      </p>
    </div>
  );
}
export function TextileOperationQuantities({
  item,
  operationId,
  balance: b,
  current,
}: {
  item: Pick<ItemRow, "id" | "description">;
  operationId: string;
  balance: OperationBalance;
  current: string;
}) {
  const unclassified = quantityText(
    quantityUnits(b.input_quantity) -
      quantityUnits(b.good_quantity) -
      quantityUnits(b.loss_quantity) -
      quantityUnits(b.pending_quantity),
  );
  return (
    <div
      className="operation-quantities"
      role="group"
      aria-label={`Quantidades de ${item.description}`}
    >
      <h4>
        {item.description} · {b.unit}
      </h4>
      <dl className="quantity-grid">
        <QuantityLink
          current={current}
          itemId={item.id}
          operationId={operationId}
          filter="all"
          label="Entrada calculada da etapa"
          value={b.input_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          operationId={operationId}
          filter="good"
          label="Boa nesta etapa"
          value={b.good_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          operationId={operationId}
          filter="processing"
          label="Perda nesta etapa"
          value={b.loss_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          operationId={operationId}
          filter="rework"
          label="Retrabalho pendente"
          value={b.pending_quantity}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          operationId={operationId}
          filter="all"
          label="Ainda sem classificação"
          value={unclassified}
          unit={b.unit}
        />
        <QuantityLink
          current={current}
          itemId={item.id}
          operationId={operationId}
          filter="rework"
          label="Passagens de retrabalho acumuladas"
          value={b.rework_pass_quantity}
          unit={b.unit}
        />
      </dl>
      {!b.previous_closed ? (
        <p>
          A entrada será conferida quando as etapas anteriores forem encerradas.
          O início aguarda esse encerramento.
        </p>
      ) : null}
      <p className="supporting-copy">
        Passagens medem o esforço registrado nesta etapa desde o início. A
        resolução do retrabalho passa a compor a saída boa.
      </p>
    </div>
  );
}
export function TextileOperationRequirements({
  operation: op,
  orderStatus,
  current,
}: {
  operation: TextileOperationPrerequisite;
  orderStatus: string;
  current: string;
}) {
  const reasons: string[] = [];
  if (op.status === "PENDING") {
    if (orderStatus !== "IN_PROGRESS")
      reasons.push("A gestão precisa iniciar ou retomar a produção.");
    if (!op.responsible_active)
      reasons.push("Falta definir um responsável interno ativo.");
    if (op.balances.some((b) => !b.previous_closed))
      reasons.push("As etapas anteriores precisam estar encerradas.");
  }
  if (op.status === "IN_PROGRESS")
    for (const b of op.balances) {
      if (quantityUnits(b.pending_quantity) > 0n)
        reasons.push(
          `${b.description}: há ${amount(b.pending_quantity, b.unit)} de retrabalho para resolver.`,
        );
      if (quantityUnits(b.unclassified_quantity) > 0n)
        reasons.push(
          `${b.description}: falta classificar ${amount(b.unclassified_quantity, b.unit)} entre saída boa, perda ou retrabalho.`,
        );
    }
  return (
    <div className="textile-requirements">
      {op.status === "SKIPPED" ? (
        <p>
          Etapa dispensada:{" "}
          {op.skip_reason ?? "Motivo registrado na autorização"}. O desvio
          preserva a disponibilidade anterior e não registra saída boa.
        </p>
      ) : null}
      {reasons.length ? (
        <>
          <p>
            <strong>
              {op.status === "PENDING"
                ? "Para iniciar esta etapa"
                : "Para concluir esta etapa"}
            </strong>
          </p>
          <ul>
            {reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          {op.blocked_by_operation ? (
            <Link href={textileOperationHref(current, op.blocked_by_operation)}>
              Abrir etapa anterior pendente
            </Link>
          ) : null}
        </>
      ) : op.status === "IN_PROGRESS" ? (
        <p role="status">
          Quantidades classificadas e retrabalho resolvido. Confira e conclua a
          etapa.
        </p>
      ) : null}
    </div>
  );
}
export function TextileCompletionPanel({
  readiness: r,
  current,
  timezone,
}: {
  readiness: TextileReadiness;
  current: string;
  timezone: string;
}) {
  const remaining = r.items.filter((b) => quantityUnits(owed(b)) > 0n),
    closed = r.open_operations === "0";
  let title = "Conduzir as etapas",
    copy = "Confira o andamento e registre o resultado em cada etapa.",
    href = r.first_open_operation
      ? textileOperationHref(current, r.first_open_operation)
      : "#order-controls",
    action = "Abrir próxima etapa";
  if (r.status === "DRAFT") {
    title = "Preparar a ordem";
    copy =
      "Confira o combinado, as unidades, a sequência e os responsáveis. A liberação preserva esses dados.";
    href = "#order-controls";
    action = "Conferir e liberar ordem";
  } else if (r.status === "READY") {
    title = "Iniciar a produção";
    copy = "A ordem foi liberada. Inicie a produção para conduzir as etapas.";
    href = "#order-controls";
    action = "Abrir controle da ordem";
  } else if (r.status === "ON_HOLD") {
    title = "Retomar a produção";
    copy =
      "A produção está pausada. Confira a situação e retome quando a equipe puder continuar.";
    href = "#order-controls";
    action = "Abrir controle da ordem";
  } else if (r.status === "READY_FOR_DELIVERY") {
    title = r.readyToCloseDelivery
      ? "Encerrar a entrega"
      : "Registrar o restante da entrega";
    copy = r.readyToCloseDelivery
      ? "Todos os itens combinados foram entregues. Confirme o encerramento da ordem."
      : "A produção foi conferida. Registre as entregas dos itens que ainda faltam.";
    href = r.readyToCloseDelivery ? "#order-controls" : "#balances-title";
    action = r.readyToCloseDelivery
      ? "Conferir encerramento"
      : "Abrir entregas por item";
  } else if (r.status === "DELIVERED") {
    title = "Entrega encerrada";
    copy = r.delivered_at
      ? `Encerramento registrado em ${new Date(r.delivered_at).toLocaleString("pt-BR", { timeZone: timezone })}. Consulte as entregas e suas origens.`
      : "Consulte as entregas e suas origens.";
    href = "#quantity-history-title";
    action = "Consultar registros da entrega";
  } else if (r.status === "CANCELLED") {
    title = "Consultar o histórico da ordem";
    copy =
      "O cancelamento preserva as etapas, quantidades e entregas registradas.";
    href = "#quantity-history-title";
    action = "Abrir histórico";
  } else if (closed) {
    title = r.readyToPrepareDelivery
      ? "Conferir entrega"
      : "Conferir disponibilidade por item";
    copy = r.readyToPrepareDelivery
      ? "As etapas estão encerradas e há quantidade boa suficiente para o restante do combinado. Confira e marque a ordem pronta para entrega."
      : "As etapas estão encerradas. Confira as quantidades que ainda faltam e os acordos registrados para cada item.";
    href = r.readyToPrepareDelivery ? "#order-controls" : "#balances-title";
    action = r.readyToPrepareDelivery
      ? "Conferir e marcar pronta"
      : "Abrir quantidades por item";
  }
  return (
    <section
      className="workspace-card textile-next"
      aria-labelledby="textile-next-title"
    >
      <p className="eyebrow">Próximo passo</p>
      <h2 id="textile-next-title">{title}</h2>
      <p>{copy}</p>
      <Link className="button button-outline" href={href}>
        {action}
      </Link>
      {r.status === "IN_PROGRESS" || r.status === "READY_FOR_DELIVERY" ? (
        <div className="textile-closure-check">
          <h3>Conferência do fechamento</h3>
          <p>
            {closed
              ? "Todas as etapas estão concluídas ou dispensadas com autorização."
              : `${r.open_operations} etapa(s) ainda aguardam encerramento.`}
          </p>
          <ul>
            {r.items.map((b) => (
              <li key={b.item_id}>
                <strong>{b.description}</strong>
                {" · "}
                {amount(b.delivered_quantity, b.unit)} entregues de{" "}
                {amount(b.agreed_quantity, b.unit)} combinados.{" "}
                {quantityUnits(owed(b)) > 0n
                  ? `Faltam ${amount(owed(b), b.unit)}; disponíveis ${amount(b.ready_quantity, b.unit)}.`
                  : "O combinado deste item foi entregue."}{" "}
                <Link href={`#balance-${b.item_id}`}>
                  Abrir item {b.position}
                </Link>
              </li>
            ))}
          </ul>
          <p>
            {remaining.length
              ? "A entrega parcial mantém a ordem aberta."
              : "Confira o estado da ordem e confirme seu encerramento quando permitido."}
          </p>
        </div>
      ) : null}
    </section>
  );
}
const filterLabels: Record<TextileFactFilter, string> = {
  all: "Todos os apontamentos",
  final: "Última etapa e entrega",
  scope: "Reduções do combinado",
  delivery: "Entregas realizadas",
  processing: "Perdas de processo",
  rework: "Retrabalho",
  good: "Saída boa e resoluções",
  commitment: "Combinado e entregas",
};
function FactList({
  facts,
  current,
  timezone,
}: {
  facts: TextileQuantityFact[];
  current: string;
  timezone: string;
}) {
  return (
    <ol className="quantity-facts">
      {facts.map((e) => (
        <li key={e.id}>
          <strong>
            {quantityKindLabel(e.kind)} · {amount(e.quantity, e.unit)}
          </strong>
          <p>
            {e.operation_name} ·{" "}
            {new Date(e.occurred_at).toLocaleString("pt-BR", {
              timeZone: timezone,
            })}
          </p>
          {e.kind !== "COMPENSATION" ? (
            <p>
              Compensado: {amount(e.compensated_quantity, e.unit)} · Efetivo:{" "}
              {amount(e.effective_quantity, e.unit)}
            </p>
          ) : null}
          {e.reason ? <p className="preserve-lines">{e.reason}</p> : null}
          <Link href={quantityEventHref(current, e.id)}>
            Abrir registro e correções
          </Link>
          <Link href={textileOperationHref(current, e.operation_id)}>
            Abrir etapa de origem
          </Link>
        </li>
      ))}
    </ol>
  );
}
export function TextileCompositionPanel({
  composition: c,
  event,
  current,
  timezone,
}: {
  composition: TextileQuantityComposition | null;
  event: TextileQuantityEvent | null;
  current: string;
  timezone: string;
}) {
  const withoutEvent = orderUrl(current);
  withoutEvent.searchParams.delete("quantityEvent");
  withoutEvent.searchParams.delete("eventCursor");
  withoutEvent.hash = "quantity-history-title";
  const total = (kind: string) =>
    c?.totals.find((t) => t.kind === kind)?.quantity ?? "0";
  const eventCursor = event?.nextCursor;
  let pageHref: string | null = null;
  if (c?.nextCursor) {
    const url = orderUrl(
      quantityCompositionHref(current, c.item.id, c.operation?.id, c.filter),
    );
    url.searchParams.set("quantityCursor", c.nextCursor);
    pageHref = relative(url);
  }
  return (
    <section
      className="workspace-card textile-composition"
      id="quantity-composition"
      aria-labelledby="quantity-composition-title"
      tabIndex={-1}
    >
      <h2 id="quantity-composition-title">Composição das quantidades</h2>
      {event ? (
        <div className="quantity-origin">
          <h3>Registro selecionado</h3>
          <FactList
            facts={[event.selected]}
            current={current}
            timezone={timezone}
          />
          {event.original ? (
            <>
              <h3>Registro original</h3>
              <FactList
                facts={[event.original]}
                current={current}
                timezone={timezone}
              />
            </>
          ) : null}
          <h3>Compensações registradas</h3>
          {event.compensations.length ? (
            <FactList
              facts={event.compensations}
              current={current}
              timezone={timezone}
            />
          ) : (
            <p>Nenhuma compensação deste registro nesta página.</p>
          )}
          {eventCursor ? (
            <Link
              href={(() => {
                const url = orderUrl(
                  quantityEventHref(current, event.selected.id),
                );
                url.searchParams.set("eventCursor", eventCursor);
                return relative(url);
              })()}
            >
              Próximas compensações
            </Link>
          ) : null}
          <p>
            Compensar uma entrega corrige um erro de registro. O movimento
            físico de devolução não é registrado por esta correção.
          </p>
          {c?.management &&
          quantityUnits((event.original ?? event.selected).effective_quantity) >
            0n ? (
            <Link href="#quantity-corrections">
              Revisar correção deste registro
            </Link>
          ) : null}
          <Link href={relative(withoutEvent)}>
            Voltar ao histórico de quantidades
          </Link>
        </div>
      ) : null}
      {c ? (
        <>
          <h3>
            {c.item.description} · {c.item.unit}
          </h3>
          {c.operation ? (
            <p>
              Etapa {c.operation.sequence_no}: {c.operation.name} ·{" "}
              {textileStatus(c.operation.status)}
            </p>
          ) : (
            <p>
              Última operação aplicável:{" "}
              {c.finalOperation
                ? `${c.finalOperation.sequence_no}. ${c.finalOperation.name}`
                : "nenhuma etapa produtiva aplicável"}
              .
            </p>
          )}
          {c.operationBalance ? (
            <div className="quantity-equations">
              <p>
                Boa nesta etapa: {amount(total("GOOD"), c.item.unit)} de saída
                boa + {amount(total("REWORK_RESOLVE"), c.item.unit)} de
                retrabalho resolvido ={" "}
                <strong>
                  {amount(c.operationBalance.good_quantity, c.item.unit)}
                </strong>
                .
              </p>
              <p>
                Retrabalho pendente: {amount(total("REWORK_OPEN"), c.item.unit)}{" "}
                abertos − {amount(total("REWORK_RESOLVE"), c.item.unit)}{" "}
                resolvidos ={" "}
                <strong>
                  {amount(c.operationBalance.pending_quantity, c.item.unit)}
                </strong>
                .
              </p>
              <p>
                Ainda sem classificação: entrada{" "}
                {amount(c.operationBalance.input_quantity, c.item.unit)} − boa{" "}
                {amount(c.operationBalance.good_quantity, c.item.unit)} − perda{" "}
                {amount(c.operationBalance.loss_quantity, c.item.unit)} −
                retrabalho pendente{" "}
                {amount(c.operationBalance.pending_quantity, c.item.unit)} ={" "}
                <strong>
                  {amount(
                    quantityText(
                      quantityUnits(c.operationBalance.input_quantity) -
                        quantityUnits(c.operationBalance.good_quantity) -
                        quantityUnits(c.operationBalance.loss_quantity) -
                        quantityUnits(c.operationBalance.pending_quantity),
                    ),
                    c.item.unit,
                  )}
                </strong>
                .
              </p>
              <p>
                Passagens acumuladas nesta etapa:{" "}
                {amount(c.operationBalance.rework_pass_quantity, c.item.unit)}.
                Medem esforço desde o início da etapa.
              </p>
              {c.inputBasis ? (
                c.inputBasis.previous_operation_id ? (
                  <p>
                    A entrada vem da saída boa da última etapa anterior
                    aplicável:{" "}
                    <Link
                      href={quantityCompositionHref(
                        current,
                        c.item.id,
                        c.inputBasis.previous_operation_id,
                        "good",
                      )}
                    >
                      {c.inputBasis.previous_operation_name}
                    </Link>
                    . O início exige o encerramento das etapas anteriores.
                  </p>
                ) : (
                  <p>
                    Entrada histórica: plano{" "}
                    {amount(c.item.planned_quantity, c.item.unit)} − redução
                    aplicável{" "}
                    {amount(
                      c.inputBasis.scope_reduction_before_start,
                      c.item.unit,
                    )}{" "}
                    = {amount(c.operationBalance.input_quantity, c.item.unit)}.{" "}
                    {c.inputBasis.started_at
                      ? "Considera as reduções e correções registradas antes do início da produção; acordos posteriores preservam essa entrada."
                      : "A base será preservada ao iniciar a produção."}
                  </p>
                )
              ) : (
                <p>
                  A entrada está autorizada para esta etapa. A gestão pode
                  consultar o detalhamento das etapas anteriores.
                </p>
              )}
            </div>
          ) : c.itemBalance ? (
            <div className="quantity-equations">
              <p>
                Combinado atual: plano{" "}
                {amount(c.item.planned_quantity, c.item.unit)} − reduções
                líquidas {amount(total("SCOPE_REDUCTION"), c.item.unit)} ={" "}
                <strong>
                  {amount(c.itemBalance.agreed_quantity, c.item.unit)}
                </strong>
                .
              </p>
              <p>
                Produção final boa: boa da última etapa{" "}
                {amount(c.itemBalance.operation_good_quantity, c.item.unit)} −
                perdas finais{" "}
                {amount(c.itemBalance.final_loss_quantity, c.item.unit)} ={" "}
                <strong>
                  {amount(c.itemBalance.final_good_quantity, c.item.unit)}
                </strong>
                .
              </p>
              <p>
                {c.item.order_status === "DELIVERED" ||
                c.item.order_status === "CANCELLED"
                  ? "Produção boa ainda não entregue no histórico"
                  : "Disponível para entregar"}
                : produção final boa{" "}
                {amount(c.itemBalance.final_good_quantity, c.item.unit)} −
                entregue {amount(c.itemBalance.delivered_quantity, c.item.unit)}{" "}
                ={" "}
                <strong>
                  {amount(c.itemBalance.ready_quantity, c.item.unit)}
                </strong>
                .
              </p>
              <p>
                Ainda a entregar do combinado:{" "}
                {amount(c.itemBalance.agreed_quantity, c.item.unit)} −{" "}
                {amount(c.itemBalance.delivered_quantity, c.item.unit)} ={" "}
                <strong>{amount(owed(c.itemBalance), c.item.unit)}</strong>.
              </p>
              <p>
                Perdas durante as etapas:{" "}
                {amount(c.itemBalance.processing_loss_quantity, c.item.unit)}. O
                total final inclui o que já foi entregue.
              </p>
            </div>
          ) : null}
          <nav
            className="quantity-filter"
            aria-label="Filtrar fatos da composição"
          >
            {(
              (c.operation
                ? ["all", "good", "processing", "rework"]
                : [
                    "all",
                    "final",
                    "scope",
                    "delivery",
                    "processing",
                    "commitment",
                  ]) satisfies TextileFactFilter[]
            ).map((filter) => (
              <Link
                key={filter}
                aria-current={c.filter === filter ? "page" : undefined}
                href={quantityCompositionHref(
                  current,
                  c.item.id,
                  c.operation?.id,
                  filter,
                )}
              >
                {filterLabels[filter]}
              </Link>
            ))}
          </nav>
          <p>
            Até 25 registros por página, dos mais recentes para os mais antigos.
            Os cálculos acima consideram todos os fatos pertinentes e suas
            compensações.
          </p>
          {c.facts.length ? (
            <FactList facts={c.facts} current={current} timezone={timezone} />
          ) : (
            <p>Nenhum apontamento atende a este filtro.</p>
          )}
          {pageHref ? (
            <Link href={pageHref}>Próximos registros da composição</Link>
          ) : null}
        </>
      ) : event ? null : (
        <p>Esta composição não está disponível no seu acesso.</p>
      )}
    </section>
  );
}
