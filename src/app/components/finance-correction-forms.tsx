"use client";
import { useRecoverableActionState } from "./use-recoverable-action";
import { useEffect, useState } from "react";
import {
  adjustReceivableAction,
  correctPaymentAction,
  type CorrectionFormState,
} from "@/app/actions/finance-corrections";
const messages: Record<string, string> = {
  UNCERTAIN_RESULT:
    "Não foi possível confirmar o resultado. Confira o histórico e repita esta mesma operação para confirmar, sem duplicar o registro.",
  EXCEEDS_OUTSTANDING: "O valor supera o saldo exigível.",
  CANCEL_REQUIRES_FULL_OUTSTANDING: "Cancele o saldo exigível completo.",
  ALLOCATION_ORIGIN_LIMIT: "A alocação não possui esse saldo disponível.",
  CORRECTION_CONSERVATION:
    "A realocação exige o mesmo valor na origem e no destino.",
  INVALID_DUPLICATE_CORRECTION:
    "A duplicata exige o valor bruto integral e nenhuma reversão efetiva.",
  INVALID_CANONICAL_PAYMENT: "Escolha um recebimento canônico válido.",
  PAYMENT_ALREADY_INVALIDATED: "Este registro já foi invalidado.",
  ADJUSTMENT_ORIGIN_LIMIT: "A reversão supera o saldo do ajuste original.",
  THIRD_PARTY_EVIDENCE_REQUIRED:
    "Informe motivo e evidência para o pagamento por terceiro.",
  INSUFFICIENT_UNALLOCATED: "O recebimento não possui saldo livre suficiente.",
  IDEMPOTENCY_CONFLICT:
    "Esta operação já foi enviada com outros dados. Confira o histórico antes de enviar novamente.",
};
function Result({ state }: { state: CorrectionFormState }) {
  return (
    <>
      {state.error ? (
        <p role="alert">
          {messages[state.error] ??
            "Não foi possível concluir. Confira os dados e tente novamente."}
        </p>
      ) : null}
      {state.ok ? <p role="status">Operação registrada.</p> : null}
    </>
  );
}
function Proof() {
  return (
    <>
      <label>
        Valor em centavos
        <input
          name="amountMinor"
          inputMode="numeric"
          pattern="[0-9]+"
          required
        />
      </label>
      <label>
        Motivo
        <textarea name="reason" required maxLength={10000} />
      </label>
      <label>
        Referência da evidência
        <input name="evidenceReference" required maxLength={512} />
      </label>
    </>
  );
}
export function AdjustmentForm({
  slug,
  receivableId,
  operationId,
  originals,
  releases,
}: {
  slug: string;
  receivableId: string;
  operationId: string;
  originals: { id: string; label: string }[];
  releases: { id: string; label: string }[];
}) {
  const [state, action, pending] = useRecoverableActionState(
      adjustReceivableAction,
      {
        error: "",
      },
    ),
    [kind, setKind] = useState("CREDIT"),
    [currentOperation, setOperation] = useState(operationId);
  useEffect(() => {
    if (state.ok && state.nextOperationId) {
      setOperation(state.nextOperationId);
      setKind("CREDIT");
    }
  }, [state]);
  return (
    <form
      key={currentOperation}
      action={action}
      onReset={(event) => event.preventDefault()}
      className="stack-form"
    >
      <fieldset
        className="command-fields"
        disabled={pending || state.error === "UNCERTAIN_RESULT"}
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="receivableId" value={receivableId} />
        <input
          type="hidden"
          name="clientOperationId"
          value={currentOperation}
        />
        <Result state={state} />
        <label>
          Tipo de ajuste
          <select
            name="kind"
            aria-label="Tipo de ajuste"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="CREDIT">Crédito comercial</option>
            <option value="DEBIT">Nova obrigação autorizada</option>
            <option value="CANCEL">Cancelar saldo exigível</option>
            <option value="WRITE_OFF">Baixa por perda</option>
            <option value="ADJUSTMENT_REVERSAL">
              Reverter ajuste anterior
            </option>
          </select>
        </label>
        {kind === "ADJUSTMENT_REVERSAL" ? (
          <label>
            Ajuste original
            <select
              name="originalAdjustmentId"
              aria-label="Ajuste original"
              required
            >
              <option value="">Selecione</option>
              {originals.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Proof />
        {releases.length ? (
          <>
            <label>
              Liberação junto ao ajuste (opcional)
              <select
                name="releaseOrigin"
                aria-label="Liberação junto ao ajuste (opcional)"
              >
                <option value="">Sem liberação</option>
                {releases.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Valor a liberar em centavos
              <input
                name="releaseAmountMinor"
                inputMode="numeric"
                pattern="[0-9]+"
              />
            </label>
            <p>
              A liberação e o ajuste serão registrados juntos. O dinheiro
              permanece sem alocar.
            </p>
          </>
        ) : null}
        <button disabled={pending}>
          {pending ? "Registrando…" : "Registrar ajuste"}
        </button>
      </fieldset>
      {state.error === "UNCERTAIN_RESULT" ? (
        <button type="submit" disabled={pending}>
          Repetir mesma operação
        </button>
      ) : null}
    </form>
  );
}
export function PaymentCorrectionForm({
  slug,
  paymentId,
  operationId,
  allocations,
  debts,
  canonical,
}: {
  slug: string;
  paymentId: string;
  operationId: string;
  allocations: { id: string; label: string }[];
  debts: { id: string; label: string }[];
  canonical: { id: string; label: string }[];
}) {
  const [state, action, pending] = useRecoverableActionState(
      correctPaymentAction,
      {
        error: "",
      },
    ),
    [kind, setKind] = useState("RELEASE_ALLOCATION"),
    [currentOperation, setOperation] = useState(operationId);
  useEffect(() => {
    if (state.ok && state.nextOperationId) {
      setOperation(state.nextOperationId);
      setKind("RELEASE_ALLOCATION");
    }
  }, [state]);
  return (
    <form
      key={currentOperation}
      action={action}
      onReset={(event) => event.preventDefault()}
      className="stack-form"
    >
      <fieldset
        className="command-fields"
        disabled={pending || state.error === "UNCERTAIN_RESULT"}
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="paymentId" value={paymentId} />
        <input
          type="hidden"
          name="clientOperationId"
          value={currentOperation}
        />
        <Result state={state} />
        <label>
          Correção
          <select
            name="kind"
            aria-label="Correção"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="RELEASE_ALLOCATION">Liberar alocação</option>
            <option value="REALLOCATE">Realocar para outra obrigação</option>
            <option value="VOID_DUPLICATE">Invalidar registro duplicado</option>
          </select>
        </label>
        <p>
          O dinheiro confirmado permanece preservado. A duplicata exige prova e
          seu valor bruto integral.
        </p>
        {kind !== "VOID_DUPLICATE" ? (
          <label>
            Alocação de origem
            <select
              name="allocationId"
              aria-label="Alocação de origem"
              required
            >
              <option value="">Selecione</option>
              {allocations.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            Recebimento canônico
            <select
              name="canonicalPaymentId"
              aria-label="Recebimento canônico"
              required
            >
              <option value="">Selecione</option>
              {canonical.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind !== "RELEASE_ALLOCATION" ? (
          <>
            <label>
              Obrigação de destino
              {kind === "VOID_DUPLICATE" ? " (opcional)" : ""}
              <select
                name="destinationReceivableId"
                aria-label={
                  kind === "VOID_DUPLICATE"
                    ? "Obrigação de destino (opcional)"
                    : "Obrigação de destino"
                }
                required={kind === "REALLOCATE"}
              >
                <option value="">Selecione</option>
                {debts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Motivo para terceiro (se aplicável)
              <input name="thirdPartyReason" />
            </label>
            <label>
              Evidência para terceiro (se aplicável)
              <input name="thirdPartyEvidence" />
            </label>
          </>
        ) : null}
        <Proof />
        {kind === "VOID_DUPLICATE" ? (
          <label>
            Valor a reaplicar em centavos (se escolher destino)
            <input
              name="allocationAmountMinor"
              inputMode="numeric"
              pattern="[0-9]+"
            />
          </label>
        ) : null}
        <button disabled={pending}>
          {pending ? "Registrando…" : "Registrar correção"}
        </button>
      </fieldset>
      {state.error === "UNCERTAIN_RESULT" ? (
        <button type="submit" disabled={pending}>
          Repetir mesma operação
        </button>
      ) : null}
    </form>
  );
}
