"use client";
import { useRecoverableActionState } from "./use-recoverable-action";
import { useEffect, useState } from "react";
import {
  recordManualPaymentAction,
  allocatePaymentAction,
} from "@/app/actions/payments";
const messages: Record<string, string> = {
  UNCERTAIN_RESULT:
    "Não foi possível confirmar o resultado. Confira o histórico e repita esta mesma operação para confirmar, sem duplicar o registro.",
  FILE_SIZE_LIMIT: "Confira o formato e o tamanho máximo do arquivo.",
  IMAGE_PIXEL_LIMIT: "A imagem excede o limite de 40 megapixels.",
  IMAGE_PROCESSOR_UNAVAILABLE:
    "Não foi possível preparar a imagem neste navegador.",
  STORAGE_UPLOAD_FAILED:
    "Envio não concluído. Retome o envio ou verifique a reserva.",
  INVALID_FILE_CONTENT:
    "Não foi possível validar o arquivo. Descarte a reserva e escolha outro comprovante.",
  OBJECT_QUOTA_EXCEEDED:
    "O armazenamento disponível da organização foi atingido.",
  INSUFFICIENT_UNALLOCATED: "O pagamento não tem esse saldo disponível.",
  EXCEEDS_OUTSTANDING: "O valor excede o saldo da obrigação.",
  THIRD_PARTY_EVIDENCE_REQUIRED:
    "Para outro devedor, informe motivo e referência da autorização.",
  IDEMPOTENCY_CONFLICT:
    "Esta operação já foi registrada com outros dados. Confira o histórico antes de lançar novamente.",
  INVALID_AMOUNT: "Informe um valor positivo.",
  INVALID_FINANCIAL_CHRONOLOGY:
    "A confirmação deve ser anterior à alocação e não pode estar no futuro.",
  FINANCIAL_TARGET_NOT_FOUND: "Pagamento ou obrigação indisponível.",
  CUSTOMER_NOT_FOUND: "Cliente indisponível.",
  INVALID_CONFIRMATION_DATE: "Confira a data e hora da confirmação.",
};
export function PaymentError({ code }: { code: string }) {
  return code ? (
    <p role="alert">
      {messages[code] ?? "Não foi possível registrar. Confira os dados."}
    </p>
  ) : null;
}
export function PaymentRegistrationForm({
  slug,
  customers,
  initialOperationId,
  initialConfirmedAt,
}: {
  slug: string;
  customers: readonly { id: string; display_name: string }[];
  initialOperationId: string;
  initialConfirmedAt: string;
}) {
  const [state, action, pending] = useRecoverableActionState(
      recordManualPaymentAction,
      {
        error: "",
      },
    ),
    [operationId] = useState(initialOperationId),
    [v, set] = useState({
      customerId: "",
      grossMinor: "",
      payerName: "",
      method: "CASH",
      confirmedAt: initialConfirmedAt,
      manualReference: "",
    });
  const change = (key: keyof typeof v, value: string) =>
    set((old) => ({ ...old, [key]: value }));
  return (
    <form action={action} onReset={(event) => event.preventDefault()}>
      <fieldset
        className="command-fields"
        disabled={pending || state.error === "UNCERTAIN_RESULT"}
      >
        <PaymentError code={state.error} />
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="clientOperationId" value={operationId} />
        <label htmlFor="pay-customer">Cliente pagador</label>
        <select
          id="pay-customer"
          name="customerId"
          value={v.customerId}
          onChange={(e) => change("customerId", e.target.value)}
          required
        >
          <option value="" disabled>
            Selecione
          </option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
            </option>
          ))}
        </select>
        <label htmlFor="payerName">Nome no recebimento</label>
        <input
          id="payerName"
          name="payerName"
          value={v.payerName}
          onChange={(e) => change("payerName", e.target.value)}
          required
          maxLength={200}
        />
        <label htmlFor="grossMinor">Valor recebido em centavos (BRL)</label>
        <input
          id="grossMinor"
          name="grossMinor"
          inputMode="numeric"
          pattern="[0-9]+"
          value={v.grossMinor}
          onChange={(e) => change("grossMinor", e.target.value)}
          required
        />
        <label htmlFor="confirmedAt">Confirmação (horário UTC)</label>
        <input
          id="confirmedAt"
          name="confirmedAt"
          type="datetime-local"
          value={v.confirmedAt}
          onChange={(e) => change("confirmedAt", e.target.value)}
          required
        />
        <label htmlFor="method">Forma de pagamento</label>
        <select
          id="method"
          name="method"
          value={v.method}
          onChange={(e) => change("method", e.target.value)}
        >
          <option value="CASH">Dinheiro</option>
          <option value="PIX">Pix registrado manualmente</option>
          <option value="TRANSFER">Transferência</option>
          <option value="BOLETO">Boleto</option>
          <option value="CARD">Cartão</option>
          <option value="OTHER">Outro</option>
        </select>
        <label htmlFor="manualReference">
          Referência do recebimento (opcional)
        </label>
        <input
          id="manualReference"
          name="manualReference"
          value={v.manualReference}
          onChange={(e) => change("manualReference", e.target.value)}
          maxLength={512}
        />
        <p>O valor fica sem alocação até você escolher uma obrigação.</p>
        <button disabled={pending}>
          {pending ? "Registrando…" : "Registrar recebimento"}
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
export function PaymentAllocationForm({
  slug,
  paymentId,
  debts,
  operationId: initialId,
}: {
  slug: string;
  paymentId: string;
  debts: {
    id: string;
    description: string;
    customer_name_snapshot: string;
    outstanding_minor: string;
  }[];
  operationId: string;
}) {
  const [state, action, pending] = useRecoverableActionState(
      allocatePaymentAction,
      {
        error: "",
      },
    ),
    [operationId, setOperationId] = useState(initialId),
    [v, set] = useState({
      receivableId: "",
      amountMinor: "",
      thirdPartyReason: "",
      thirdPartyEvidence: "",
    });
  useEffect(() => {
    if (state.nextOperationId) {
      setOperationId(state.nextOperationId);
      set({
        receivableId: "",
        amountMinor: "",
        thirdPartyReason: "",
        thirdPartyEvidence: "",
      });
    }
  }, [state.nextOperationId]);
  const change = (key: keyof typeof v, value: string) =>
    set((old) => ({ ...old, [key]: value }));
  return (
    <form action={action} onReset={(event) => event.preventDefault()}>
      <fieldset
        className="command-fields"
        disabled={pending || state.error === "UNCERTAIN_RESULT"}
      >
        <PaymentError code={state.error} />
        {state.ok ? <p role="status">Alocação registrada.</p> : null}
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="paymentId" value={paymentId} />
        <input type="hidden" name="clientOperationId" value={operationId} />
        <label htmlFor="receivableId">Obrigação a liquidar</label>
        <select
          id="receivableId"
          name="receivableId"
          value={v.receivableId}
          onChange={(e) => change("receivableId", e.target.value)}
          required
        >
          <option value="" disabled>
            Selecione
          </option>
          {debts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.customer_name_snapshot} · {d.description} ·{" "}
              {d.outstanding_minor} centavos
            </option>
          ))}
        </select>
        <label htmlFor="amountMinor">Valor a alocar em centavos</label>
        <input
          id="amountMinor"
          name="amountMinor"
          inputMode="numeric"
          pattern="[0-9]+"
          value={v.amountMinor}
          onChange={(e) => change("amountMinor", e.target.value)}
          required
        />
        <details>
          <summary>Pagamento para outro devedor</summary>
          <label htmlFor="thirdPartyReason">Motivo da autorização</label>
          <input
            id="thirdPartyReason"
            name="thirdPartyReason"
            value={v.thirdPartyReason}
            onChange={(e) => change("thirdPartyReason", e.target.value)}
            maxLength={10000}
          />
          <label htmlFor="thirdPartyEvidence">Referência da autorização</label>
          <input
            id="thirdPartyEvidence"
            name="thirdPartyEvidence"
            value={v.thirdPartyEvidence}
            onChange={(e) => change("thirdPartyEvidence", e.target.value)}
            maxLength={512}
          />
        </details>
        <button disabled={pending}>
          {pending ? "Alocando…" : "Alocar valor"}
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
