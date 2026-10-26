import Link from "next/link";
import type { FieldReadiness } from "@/server/execution/field-readiness";

export function FieldReadinessPanel({
  readiness: r,
}: {
  readiness: FieldReadiness;
}) {
  const visitClosed = BigInt(r.open_visits) === 0n,
    performed =
      BigInt(r.completed_visits) > 0n || Boolean(r.no_visit_exception_reason),
    checklistDone = BigInt(r.pending_checklist) === 0n,
    evidenceReady =
      BigInt(r.ready_evidence) >= BigInt(r.evidence_required_count);
  const requirements = [
    {
      done: r.status === "IN_PROGRESS",
      text:
        r.status === "IN_PROGRESS"
          ? "Serviço em andamento."
          : "Inicie ou retome o serviço antes de concluir.",
      href: "#job-controls",
    },
    {
      done: visitClosed,
      text: visitClosed
        ? "Todas as visitas estão encerradas."
        : `Há ${r.open_visits} visita(s) ainda aberta(s). Registre o resultado ou trate o agendamento.`,
      href: "#visits-title",
    },
    {
      done: performed,
      text: performed
        ? "Atendimento realizado ou exceção sem visita registrada."
        : "Falta registrar uma visita realizada ou a exceção autorizada sem visita.",
      href: "#visits-title",
    },
    {
      done: checklistDone,
      text: checklistDone
        ? "Checklist obrigatório concluído."
        : `Falta concluir ${r.pending_checklist} item(ns) obrigatório(s) do checklist.`,
      href: "#checklist-title",
    },
    {
      done: evidenceReady,
      text: evidenceReady
        ? `Evidências prontas: ${r.ready_evidence} de ${r.evidence_required_count} exigida(s).`
        : `Evidências prontas: ${r.ready_evidence} de ${r.evidence_required_count} exigida(s).${BigInt(r.preparing_evidence) > 0n ? " Há arquivo ainda em preparação." : " Anexe e confirme as evidências que faltam."}`,
      href: "#files-title",
    },
  ];
  return (
    <section
      className="workspace-card"
      aria-labelledby="readiness-title"
      id="readiness"
    >
      <p className="eyebrow">Próximo passo</p>
      <h2 id="readiness-title">Conferir antes de concluir</h2>
      <p>
        A conclusão reconhece a entrega operacional. O recebimento é acompanhado
        separadamente.
      </p>
      <ul className="requirement-list">
        {requirements.map((item) => (
          <li key={item.href + item.text}>
            <span className={item.done ? "badge badge-open" : "badge"}>
              {item.done ? "Conferido" : "A tratar"}
            </span>
            <span>
              {item.text}
              {!item.done ? (
                <>
                  {" "}
                  <Link href={item.href}>Abrir para tratar</Link>
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {requirements.every((i) => i.done) ? (
        <p role="status">
          Pré-requisitos conferidos.{" "}
          <Link href="#completion-title">
            Registre a entrega e confirme a conclusão.
          </Link>
        </p>
      ) : (
        <p>
          Trate os itens acima e confira novamente. A situação será validada ao
          concluir.
        </p>
      )}
    </section>
  );
}
