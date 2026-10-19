"use client";
import { useRecoverableActionState } from "./use-recoverable-action";
import { useEffect, useState } from "react";
import {
  recordEffectiveReversalAction,
  restorePaymentAction,
} from "@/app/actions/payment-effects";
import type { CorrectionFormState } from "@/app/actions/finance-corrections";
const messages: Record<string, string> = {
  UNCERTAIN_RESULT:
    "Não foi possível confirmar o resultado. Confira o histórico e repita esta mesma operação para confirmar, sem duplicar o registro.",
  AMOUNT_EXCEEDS_REVERSIBLE:
    "O valor supera o principal ainda disponível para reversão.",
  ATOMIC_DEALLOCATION_REQUIRED:
    "Selecione as alocações e os valores que precisam ser retirados junto com a reversão.",
  REVERSAL_DEALLOCATION_LIMIT:
    "A retirada não pode superar a reversão nem o total alocado.",
  ALLOCATION_ORIGIN_LIMIT: "A retirada supera o saldo da alocação escolhida.",
  ORIGIN_RESTORABLE_LIMIT: "O valor supera o saldo restaurável desta reversão.",
  INVALID_FINANCIAL_CHRONOLOGY:
    "A data deve ser posterior à origem e anterior ao momento atual.",
  IDEMPOTENCY_CONFLICT:
    "Esta operação já foi enviada com outros dados. Confira o histórico.",
  INVALID_AMOUNT: "Informe um valor positivo em centavos.",
};
function Proof() {
  return (
    <>
      <label>
        Valor do efeito em centavos
        <input
          name="amountMinor"
          required
          pattern="[0-9]+"
          inputMode="numeric"
        />
      </label>
      <label>
        Motivo do efeito
        <input name="reason" required maxLength={10000} />
      </label>
      <label>
        Evidência do efeito
        <input name="evidenceReference" required maxLength={512} />
      </label>
      <label>
        Data efetiva (UTC; opcional)
        <input type="datetime-local" name="effectiveAt" />
      </label>
    </>
  );
}
function Result({ state }: { state: CorrectionFormState }) {
  return (
    <>
      {state.error ? (
        <p role="alert">
          {messages[state.error] ??
            "Não foi possível registrar. Confira os dados e tente novamente."}
        </p>
      ) : null}
      {state.ok ? <p role="status">Efeito registrado.</p> : null}
    </>
  );
}
export function PaymentReversalForm({
  slug,
  paymentId,
  operationId,
  allocations,
}: {
  slug: string;
  paymentId: string;
  operationId: string;
  allocations: { id: string; label: string }[];
}) {
  const [state, action, pending] = useRecoverableActionState(
      recordEffectiveReversalAction,
      { error: "" },
    ),
    [op, setOp] = useState(operationId);
  useEffect(() => {
    if (state.ok && state.nextOperationId) setOp(state.nextOperationId);
  }, [state]);
  return (
    <form
      key={op}
      action={action}
      onReset={(e) => e.preventDefault()}
      className="stack-form"
    >
      <fieldset
        className="command-fields"
        disabled={pending || state.error === "UNCERTAIN_RESULT"}
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="paymentId" value={paymentId} />
        <input type="hidden" name="clientOperationId" value={op} />
        <Result state={state} />
        <label>
          Tipo de reversão
          <select name="kind" aria-label="Tipo de reversão">
            <option value="REFUND">Devolução efetivada</option>
            <option value="CHARGEBACK">Chargeback efetivo</option>
            <option value="PRINCIPAL_REVERSAL">Reversão de principal</option>
          </select>
        </label>
        <Proof />
        <fieldset>
          <legend>Retiradas explícitas das alocações</legend>
          <p>
            Deixe sem seleção para usar apenas o saldo livre. A operação confere
            o saldo necessário.
          </p>
          {allocations.map((a) => (
            <div key={a.id}>
              <label>
                <input type="checkbox" name="withdrawalId" value={a.id} />
                {a.label}
              </label>
              <label>
                Valor a retirar desta alocação
                <input
                  name={`withdrawalAmount:${a.id}`}
                  inputMode="numeric"
                  pattern="[0-9]+"
                />
              </label>
            </div>
          ))}
        </fieldset>
        <button disabled={pending}>
          {pending ? "Registrando…" : "Registrar reversão efetiva"}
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
export function PaymentRestorationForm({
  slug,
  paymentId,
  operationId,
  reversals,
}: {
  slug: string;
  paymentId: string;
  operationId: string;
  reversals: { id: string; label: string }[];
}) {
  const [state, action, pending] = useRecoverableActionState(
      restorePaymentAction,
      {
        error: "",
      },
    ),
    [op, setOp] = useState(operationId);
  useEffect(() => {
    if (state.ok && state.nextOperationId) setOp(state.nextOperationId);
  }, [state]);
  return (
    <form
      key={op}
      action={action}
      onReset={(e) => e.preventDefault()}
      className="stack-form"
    >
      <fieldset
        className="command-fields"
        disabled={pending || state.error === "UNCERTAIN_RESULT"}
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="paymentId" value={paymentId} />
        <input type="hidden" name="clientOperationId" value={op} />
        <Result state={state} />
        <label>
          Reversão de origem
          <select name="reversalId" aria-label="Reversão de origem" required>
            <option value="">Selecione</option>
            {reversals.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <Proof />
        <p>
          O principal restaurado fica sem alocar. Uma nova alocação exige outra
          ação explícita.
        </p>
        <button disabled={pending}>
          {pending ? "Registrando…" : "Registrar restauração"}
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
