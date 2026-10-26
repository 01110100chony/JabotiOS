import type { ItemRow } from "@/server/execution/textile-commands";
import { OperationKey } from "./operation-key";
export function TextileHidden({
  slug,
  orderId,
  version,
  operationId,
  itemId,
}: {
  slug: string;
  orderId?: string;
  version?: string;
  operationId?: string;
  itemId?: string;
}) {
  return (
    <>
      <input type="hidden" name="slug" value={slug} />
      <OperationKey initialValue={crypto.randomUUID()} />
      {orderId ? <input type="hidden" name="orderId" value={orderId} /> : null}
      {version ? (
        <input type="hidden" name="expectedVersion" value={version} />
      ) : null}
      {operationId ? (
        <input type="hidden" name="operationId" value={operationId} />
      ) : null}
      {itemId ? <input type="hidden" name="itemId" value={itemId} /> : null}
    </>
  );
}
export function formatQuantity(value: string) {
  const [whole, fraction] = value.split(".");
  return fraction
    ? `${whole}${fraction.replace(/0+$/u, "") ? "." + fraction.replace(/0+$/u, "") : ""}`
    : value;
}
export function displayQuantity(value: string) {
  return formatQuantity(value).replace(".", ",");
}
export function textileStatus(value: string) {
  const labels: Record<string, string> = {
    DRAFT: "Em preparação",
    READY: "Liberada",
    IN_PROGRESS: "Em produção",
    ON_HOLD: "Pausada",
    READY_FOR_DELIVERY: "Pronta para entrega",
    DELIVERED: "Entregue",
    CANCELLED: "Cancelada",
    PENDING: "Aguardando",
    COMPLETED: "Concluída",
    SKIPPED: "Pulada com autorização",
  };
  return labels[value] ?? value;
}
export function quantityKindLabel(value: string) {
  const labels: Record<string, string> = {
    GOOD: "Saída boa",
    LOSS: "Perda no processo",
    REWORK_OPEN: "Retrabalho aberto",
    REWORK_PASS: "Passagem de retrabalho",
    REWORK_RESOLVE: "Retrabalho resolvido",
    FINAL_LOSS: "Perda final",
    DELIVERY: "Entrega",
    SCOPE_REDUCTION: "Redução de escopo",
    COMPENSATION: "Correção compensatória",
  };
  return labels[value] ?? value;
}
export function TextileItemFields({
  prefix,
  item,
  position = 1,
}: {
  prefix: string;
  item?: ItemRow;
  position?: number;
}) {
  return (
    <>
      <label htmlFor={`${prefix}-description`}>Descrição do item</label>
      <textarea
        id={`${prefix}-description`}
        name="description"
        required
        maxLength={10000}
        defaultValue={item?.description}
      />
      <input type="hidden" name="position" value={item?.position ?? position} />
      <label htmlFor={`${prefix}-unit`}>Unidade</label>
      <input
        id={`${prefix}-unit`}
        name="unit"
        required
        maxLength={200}
        defaultValue={item?.unit ?? "UN"}
      />
      <label htmlFor={`${prefix}-scale`}>Casas decimais da quantidade</label>
      <input
        id={`${prefix}-scale`}
        name="quantityScale"
        type="number"
        min="0"
        max="6"
        step="1"
        defaultValue={item?.quantity_scale ?? 0}
        required
      />
      <p className="supporting-copy">
        Padrões: UN 0; M e KG 3; H 2. Use a precisão acordada para outras
        unidades.
      </p>
      <label htmlFor={`${prefix}-quantity`}>Quantidade planejada</label>
      <input
        id={`${prefix}-quantity`}
        name="quantity"
        inputMode="decimal"
        required
        defaultValue={item ? formatQuantity(item.planned_quantity) : ""}
      />
    </>
  );
}
export function TextileRouteFields({
  prefix,
  members,
}: {
  prefix: string;
  members?: ReadonlyArray<{ id: string; display_name: string }>;
}) {
  return (
    <>
      <label htmlFor={`${prefix}-operations`}>
        Etapas em sequência, uma por linha
      </label>
      <textarea
        id={`${prefix}-operations`}
        name="operations"
        defaultValue={"Corte\nCostura\nAcabamento"}
        required
      />
      <p className="supporting-copy">
        Todos os itens percorrem esta sequência. Ao liberar a ordem, o roteiro e
        o prazo ficam preservados.
      </p>
      {members ? (
        <>
          <label htmlFor={`${prefix}-responsible`}>Responsável inicial</label>
          <select id={`${prefix}-responsible`} name="membershipId">
            <option value="">Atribuir depois</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </select>
        </>
      ) : null}
    </>
  );
}
export const textileErrors: Record<string, string> = {
  STALE_VERSION:
    "A ordem mudou. Confira os dados atualizados antes de tentar novamente.",
  FORBIDDEN: "Seu acesso não permite esta ação.",
  TEXTILE_DISABLED:
    "Habilite a operação têxtil nas configurações da organização.",
  TEXTILE_CONSERVATION:
    "A quantidade excede o saldo ou invalida produção e entregas já registradas.",
  OPERATION_NOT_BALANCED:
    "Classifique a entrada de todos os itens e resolva o retrabalho pendente antes de concluir.",
  PREVIOUS_OPERATION_OPEN:
    "Conclua a etapa anterior antes de iniciar esta operação.",
  ORDER_NOT_READY_FOR_DELIVERY:
    "Encerre as etapas e confira se há quantidade suficiente para o escopo acordado.",
  AGREED_QUANTITY_NOT_DELIVERED:
    "Registre a entrega de toda a quantidade acordada antes de encerrar.",
  EXPECTED_VERSION_REQUIRED: "Atualize a página antes de aplicar a correção.",
  DELIVERY_RECORD_ERROR_EVIDENCE_REQUIRED:
    "Informe a evidência do erro de registro da entrega.",
  COMPENSATION_EXCEEDS_BALANCE:
    "A correção excede o saldo corrigível do apontamento.",
  RESPONSIBLE_NOT_ACTIVE: "Atribua um responsável ativo antes de iniciar.",
};
export function TextileError({ code }: { code?: string | undefined }) {
  if (!code) return null;

  return (
    <p role="alert" className="error-message">
      {textileErrors[code] ??
        "A ação não foi concluída. Confira o estado, a quantidade e a precisão informados."}
    </p>
  );
}
