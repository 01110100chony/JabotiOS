export function FieldHidden({
  slug,
  jobId,
  version,
  visitId,
}: {
  slug: string;
  jobId: string;
  version: string;
  visitId?: string;
}) {
  return (
    <>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="expectedVersion" value={version} />
      <input
        type="hidden"
        name="clientOperationId"
        value={crypto.randomUUID()}
      />
      {visitId ? <input type="hidden" name="visitId" value={visitId} /> : null}
    </>
  );
}
export function fieldStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    DRAFT: "Em preparação",
    READY: "Pronto para iniciar",
    IN_PROGRESS: "Em andamento",
    ON_HOLD: "Pausado",
    COMPLETED: "Concluído",
    CANCELLED: "Cancelado",
    SCHEDULED: "Agendada",
    NO_SHOW: "Cliente ausente",
  };
  return labels[status] ?? status;
}
export function fieldErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  const errors: Record<string, string> = {
    STALE_VERSION:
      "Os dados mudaram. Confira a versão atual e tente novamente.",
    JOB_MUST_BE_IN_PROGRESS:
      "Um responsável precisa iniciar o serviço antes da visita.",
    VISIT_OR_EXCEPTION_REQUIRED:
      "Agende uma visita ou registre a justificativa de atendimento sem visita.",
    FIRST_VISIT_REQUIRED:
      "Inicie a primeira visita agendada ou encerre seu agendamento antes de substituí-la.",
    DESTINATION_ALREADY_CONVERTED:
      "Esta origem já foi convertida. Consulte o destino existente.",
    FORBIDDEN: "Você não tem permissão para esta ação.",
    INVALID_VISIT_WINDOW: "Confira os horários de início e fim.",
    INVALID_LOCAL_TIME: "Esse horário não existe no fuso da organização.",
    AMBIGUOUS_LOCAL_TIME: "Esse horário é ambíguo no fuso da organização.",
    JOB_ATTACHMENT_LIMIT: "O serviço atingiu o limite de 50 arquivos.",
    OBJECT_QUOTA_EXCEEDED: "Não há espaço disponível para este arquivo.",
    DELIVERY_ACK_REQUIRED: "Registre o reconhecimento da entrega operacional.",
    OPEN_VISITS: "Encerre as visitas pendentes antes de concluir o serviço.",
    COMPLETED_VISIT_OR_EXCEPTION_REQUIRED:
      "Registre uma visita com serviço realizado ou a exceção autorizada de atendimento sem visita.",
    REQUIRED_CHECKLIST_PENDING:
      "Conclua todos os itens obrigatórios do checklist.",
    REQUIRED_EVIDENCE_PENDING:
      "Envie e confirme as evidências obrigatórias antes de concluir.",
    RUNNING_VISIT_REQUIRES_OUTCOME:
      "Registre o resultado da visita em andamento antes de cancelar o serviço.",
    JOB_DOCUMENT_CHANGED:
      "Os dados operacionais mudaram durante a geração. Confira e solicite o PDF novamente.",
  };
  return (
    errors[code] ??
    "Não foi possível concluir. Confira os dados e o estado atual do serviço."
  );
}
