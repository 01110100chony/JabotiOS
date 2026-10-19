"use client";

import { CommandForm } from "./command-form";
import { OperationKey } from "./operation-key";
import { SubmitButton } from "./create-panel";
import {
  rejectInvalidEvidenceAction,
  replayInboxAction,
} from "@/app/actions/reconciliation";

const messages: Record<string, string> = {
  INVALID_FORM_PAYLOAD: "Os dados enviados não correspondem a esta ação.",
  INVALID_VERSION: "A versão do registro é inválida. Atualize a página.",
  STALE_VERSION:
    "O registro mudou. Confira o histórico e atualize a página antes de continuar.",
  RECONCILIATION_ALREADY_RESOLVED:
    "Esta pendência já foi resolvida. Confira o histórico.",
  FINANCIAL_TARGET_NOT_FOUND:
    "O registro não está disponível para esta operação.",
  FINANCIAL_LOCK_DENIED: "O registro não está disponível para esta operação.",
  INVALID_FIELD_TEXT:
    "Informe a referência da evidência e um motivo para esta ação.",
  IDEMPOTENCY_CONFLICT:
    "Esta operação já foi enviada com outros dados. Confira o histórico antes de tentar novamente.",
  FORBIDDEN: "Seu acesso não permite esta ação.",
};

type FormIdentity = {
  slug: string;
  expectedVersion: string;
  initialOperationId: string;
};

export function RejectEvidenceForm({
  slug,
  caseId,
  expectedVersion,
  initialOperationId,
}: FormIdentity & { caseId: string }) {
  return (
    <details>
      <summary>Rejeitar evidência</summary>
      <p>
        Registre por que a evidência não comprova o recebimento. Os valores
        recebidos são preservados.
      </p>
      <CommandForm
        action={rejectInvalidEvidenceAction}
        messages={messages}
        className="stack-form"
        aria-label="Rejeitar evidência"
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="caseId" value={caseId} />
        <input type="hidden" name="expectedVersion" value={expectedVersion} />
        <OperationKey initialValue={initialOperationId} />
        <div>
          <label htmlFor={`evidence-${caseId}`}>Referência da evidência</label>
          <input
            id={`evidence-${caseId}`}
            name="evidenceReference"
            required
            maxLength={512}
          />
        </div>
        <div>
          <label htmlFor={`resolution-${caseId}`}>Motivo da rejeição</label>
          <textarea
            id={`resolution-${caseId}`}
            name="resolutionNote"
            required
            maxLength={10000}
          />
        </div>
        <SubmitButton>Confirmar rejeição</SubmitButton>
      </CommandForm>
    </details>
  );
}

export function ReplayInboxForm({
  slug,
  inboxId,
  expectedVersion,
  initialOperationId,
}: FormIdentity & { inboxId: string }) {
  return (
    <details>
      <summary>Reprocessar evento</summary>
      <p>Solicite uma nova tentativa depois de revisar o motivo da falha.</p>
      <CommandForm
        action={replayInboxAction}
        messages={messages}
        className="stack-form"
        aria-label="Reprocessar evento"
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="inboxId" value={inboxId} />
        <input type="hidden" name="expectedVersion" value={expectedVersion} />
        <OperationKey initialValue={initialOperationId} />
        <div>
          <label htmlFor={`replay-${inboxId}`}>Motivo do reprocessamento</label>
          <textarea
            id={`replay-${inboxId}`}
            name="reason"
            required
            maxLength={10000}
          />
        </div>
        <SubmitButton>Solicitar reprocessamento</SubmitButton>
      </CommandForm>
    </details>
  );
}
