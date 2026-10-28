import "server-only";
import type { JobPdfV2Snapshot, JobPdfV2Entry } from "../files/job-pdf-v2";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";
import { enqueueEffect } from "../platform/outbox";
import { generateJobPdf, type JobPdfSnapshot } from "../files/job-pdf";
import { reserveFieldObject } from "./field-files";
import {
  fieldCommand,
  lockJob,
  checkVersion,
  fieldRole,
  fieldId,
  type FieldResult,
  type FieldIdentity,
  type JobRow,
} from "./field-commands";
async function snapshotV1(
  c: PoolClient,
  job: JobRow,
  issuedAt: string,
): Promise<JobPdfSnapshot> {
  if (!["OWNER", "MANAGER"].includes(await fieldRole(c)))
    throw new DomainCommandError("FORBIDDEN");
  const head = await c.query<{
    organization_name: string;
    customer_name: string;
    completed_at: Date | null;
    delivery_note: string | null;
    timezone: string;
  }>(
    "SELECT g.name AS organization_name,c.display_name AS customer_name,j.completed_at,j.delivery_note,g.timezone FROM app.jobs j JOIN app.organizations g ON g.id=j.organization_id JOIN app.customers c ON c.organization_id=j.organization_id AND c.id=j.customer_id WHERE j.id=$1",
    [job.id],
  );
  const h = head.rows[0];
  if (!h) throw new DomainCommandError("JOB_NOT_FOUND");
  const visits = await c.query<{
    kind: string;
    status: string;
    scheduled_start: Date;
    scheduled_end: Date;
    outcome_note: string | null;
    operational_note: string | null;
  }>(
    "SELECT id,version,kind,status,scheduled_start,scheduled_end,outcome_note,operational_note FROM app.visits WHERE job_id=$1 ORDER BY scheduled_start,id LIMIT 1001",
    [job.id],
  );
  const items = await c.query<{
    label: string;
    required: boolean;
    done: boolean;
    note: string | null;
  }>(
    "SELECT id,version,label,required,done,note FROM app.checklist_items WHERE job_id=$1 ORDER BY position,id LIMIT 1001",
    [job.id],
  );
  const materials = await c.query<{
    description: string;
    quantity: string;
    unit: string;
    voided_at: Date | null;
  }>(
    "SELECT id,version,description,quantity::text,unit,voided_at FROM app.material_usages WHERE job_id=$1 ORDER BY used_at,id LIMIT 1001",
    [job.id],
  );
  if (
    [visits, items, materials].some((r) => r.rows.length > 1000) ||
    visits.rows.length * 3 + items.rows.length + materials.rows.length + 9 >
      2000
  )
    throw new DomainCommandError("JOB_PDF_CONTENT_LIMIT");
  const attachments = await c.query<{ id: string; status: string }>(
    "SELECT o.id,o.version,o.status FROM app.stored_objects o JOIN (SELECT organization_id,stored_object_id,job_id FROM app.job_attachments UNION ALL SELECT a.organization_id,a.stored_object_id,v.job_id FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.job_id=$1 ORDER BY o.id",
    [job.id],
  );
  const date = (d: Date) => d.toLocaleString("pt-BR", { timeZone: h.timezone });
  return {
    templateVersion: "job-v1",
    jobId: job.id,
    jobVersion: job.version,
    sourceRevision: hashCommandRequest(
      JSON.stringify([
        head.rows,
        visits.rows,
        items.rows,
        materials.rows,
        attachments.rows,
      ]),
    ).toString("hex"),
    issuedAt,
    organizationName: h.organization_name,
    publicNumber: job.public_number,
    lines: [
      job.title,
      `Cliente: ${h.customer_name}`,
      `Situação: ${job.status}`,
      `Emitido: ${date(new Date(issuedAt))} (${h.timezone})`,
      job.address_snapshot ?? "",
      job.description,
      ...(h.completed_at
        ? [
            `Concluído: ${date(h.completed_at)}`,
            `Entrega: ${h.delivery_note ?? ""}`,
          ]
        : []),
      ...visits.rows.flatMap((v, i) => [
        `Visita ${i + 1} (${v.kind}): ${v.status} / ${date(v.scheduled_start)} — ${date(v.scheduled_end)}`,
        v.outcome_note ?? "",
        v.operational_note ?? "",
      ]),
      ...items.rows.map(
        (i) =>
          `${i.done ? "Feito" : "Pendente"}${i.required ? " (obrigatório)" : ""}: ${i.label}\n${i.note ?? ""}`,
      ),
      ...materials.rows.map(
        (m) =>
          `Material${m.voided_at ? " (anulado)" : ""}: ${m.quantity} ${m.unit} — ${m.description}`,
      ),
      "Documento operacional. Valores comerciais e custos não integram esta ordem de serviço.",
    ],
  };
}
async function snapshotV2(
  c: PoolClient,
  job: JobRow,
  issuedAt: string,
): Promise<JobPdfV2Snapshot> {
  await c.query("SET LOCAL statement_timeout='8s'");
  if (!["OWNER", "MANAGER"].includes(await fieldRole(c)))
    throw new DomainCommandError("FORBIDDEN");
  const head = (
    await c.query<{
      organization_name: string;
      customer_name: string;
      timezone: string;
      completed_at: Date | null;
      delivery_acknowledged_at: Date | null;
      delivery_note: string | null;
      previous_job_id: string | null;
      previous_number: string | null;
      return_reason: string | null;
    }>(
      "SELECT g.name organization_name,c.display_name customer_name,g.timezone,j.completed_at,j.delivery_acknowledged_at,j.delivery_note,j.previous_job_id,p.public_number previous_number,j.return_reason FROM app.jobs j JOIN app.organizations g ON g.id=j.organization_id JOIN app.customers c ON c.organization_id=j.organization_id AND c.id=j.customer_id LEFT JOIN app.jobs p ON p.organization_id=j.organization_id AND p.id=j.previous_job_id WHERE j.id=$1",
      [job.id],
    )
  ).rows[0];
  if (!head) throw new DomainCommandError("JOB_NOT_FOUND");
  const visits = (
    await c.query<{
      id: string;
      version: string;
      kind: string;
      status: string;
      scheduled_start: Date;
      scheduled_end: Date;
      started_at: Date | null;
      completed_at: Date | null;
      closed_at: Date | null;
      address_snapshot: string | null;
      outcome_note: string | null;
      operational_note: string | null;
    }>(
      "SELECT id,version::text,kind,status,scheduled_start,scheduled_end,started_at,completed_at,closed_at,address_snapshot,outcome_note,operational_note FROM app.visits WHERE job_id=$1 ORDER BY scheduled_start,id LIMIT 1001",
      [job.id],
    )
  ).rows;
  const checklist = (
    await c.query<{
      id: string;
      version: string;
      visit_id: string | null;
      label: string;
      required: boolean;
      done: boolean;
      done_at: Date | null;
      note: string | null;
    }>(
      "SELECT id,version::text,visit_id,label,required,done,done_at,note FROM app.checklist_items WHERE job_id=$1 ORDER BY position,id LIMIT 1001",
      [job.id],
    )
  ).rows;
  const materials = (
    await c.query<{
      id: string;
      version: string;
      visit_id: string | null;
      description: string;
      quantity: string;
      unit: string;
      used_at: Date;
      voided_at: Date | null;
      void_reason: string | null;
    }>(
      "SELECT id,version::text,visit_id,description,quantity::text,unit,used_at,voided_at,void_reason FROM app.material_usages WHERE job_id=$1 ORDER BY used_at,id LIMIT 1001",
      [job.id],
    )
  ).rows;
  const attachments = (
    await c.query<{
      id: string;
      version: string;
      visit_id: string | null;
      purpose: string;
      presentation_index: number;
      status: string;
      intended_use: string;
      visibility: string;
      detected_mime: string | null;
      ready_at: Date | null;
      checksum: string | null;
    }>(
      "SELECT o.id,o.version::text,a.visit_id,a.purpose,row_number() OVER(ORDER BY a.attached_at,a.id)::int presentation_index,o.status,o.intended_use,o.visibility,o.detected_mime,o.ready_at,encode(o.checksum_sha256,'hex') checksum FROM app.stored_objects o JOIN (SELECT id,organization_id,stored_object_id,job_id,NULL::uuid visit_id,purpose,attached_at FROM app.job_attachments UNION ALL SELECT a.id,a.organization_id,a.stored_object_id,v.job_id,v.id,a.purpose,a.attached_at FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.job_id=$1 ORDER BY a.attached_at,a.id LIMIT 1001",
      [job.id],
    )
  ).rows;
  const quote = (
    await c.query<{
      id: string;
      public_number: string;
      revision_no: number;
      accepted_at: Date;
      snapshot_sha256: string;
    }>(
      "SELECT q.id,s.public_number,q.revision_no,a.accepted_at,encode(a.snapshot_sha256,'hex') snapshot_sha256 FROM app.quote_acceptances a JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id JOIN app.quote_series s ON s.organization_id=q.organization_id AND s.id=q.series_id WHERE a.converted_job_id=$1",
      [job.id],
    )
  ).rows[0];
  if (
    [visits, checklist, materials, attachments].some(
      (rows) => rows.length > 1000,
    ) ||
    visits.length +
      checklist.length +
      materials.length +
      attachments.length +
      8 >
      2000
  )
    throw new DomainCommandError("JOB_PDF_CONTENT_LIMIT");
  const date = (d: Date) =>
    d.toLocaleString("pt-BR", { timeZone: head.timezone });
  const visitName = (id: string | null) => {
    if (!id) return "Serviço inteiro";
    const position = visits.findIndex((v) => v.id === id);
    if (position < 0) throw new DomainCommandError("JOB_DOCUMENT_CHANGED");
    return `Visita ${position + 1}`;
  };
  const jobLabels: Record<string, string> = {
    DRAFT: "Em preparação",
    READY: "Pronto para iniciar",
    IN_PROGRESS: "Em andamento",
    ON_HOLD: "Pausado",
    COMPLETED: "Concluído",
    CANCELLED: "Cancelado",
  };
  const visitLabels: Record<string, string> = {
    SCHEDULED: "Agendada",
    IN_PROGRESS: "Em andamento",
    COMPLETED: "Concluída",
    NO_SHOW: "Não realizada por ausência - sem serviço realizado",
    CANCELLED: "Cancelada",
  };
  const mimeLabels: Record<string, string> = {
    "image/jpeg": "Imagem JPEG",
    "image/png": "Imagem PNG",
    "image/webp": "Imagem WebP",
    "application/pdf": "Arquivo PDF",
  };
  const evidence = attachments.filter(
    (a) =>
      a.purpose === "EVIDENCE" &&
      a.intended_use === "OPERATIONAL_EVIDENCE" &&
      a.visibility === "ASSIGNED_OPERATIONAL",
  );
  const ready = evidence.filter((a) => a.status === "READY");
  const scope: JobPdfV2Entry[] = [
    {
      sourceId: job.id,
      title: "",
      details: [
        job.description || "Sem descrição operacional adicional.",
        ...(job.address_snapshot
          ? [`Endereço registrado: ${job.address_snapshot}`]
          : []),
        ...(job.no_visit_exception_reason
          ? [
              `Atendimento sem visita autorizado: ${job.no_visit_exception_reason}`,
            ]
          : []),
      ],
    },
  ];
  if (quote)
    scope.push({
      sourceId: quote.id,
      title: `Origem: orçamento ${quote.public_number}, revisão ${quote.revision_no}`,
      details: [
        `Aceite registrado em ${date(quote.accepted_at)}.`,
        `As condições comerciais permanecem no orçamento emitido. O escopo acima descreve o registro operacional deste serviço.`,
      ],
    });
  if (head.previous_job_id)
    scope.push({
      sourceId: head.previous_job_id,
      title: `Retorno técnico de ${head.previous_number ?? "serviço anterior"}`,
      details: [head.return_reason ?? "Retorno técnico registrado."],
    });
  const result: JobPdfV2Snapshot = {
    templateVersion: "job-v2",
    jobId: job.id,
    jobVersion: job.version,
    sourceRevision: hashCommandRequest(
      JSON.stringify([
        head,
        visits,
        checklist,
        materials,
        evidence,
        quote ?? null,
      ]),
    ).toString("hex"),
    issuedAt,
    organizationName: head.organization_name,
    customerName: head.customer_name,
    publicNumber: job.public_number,
    timezone: head.timezone,
    jobTitle: job.title,
    statusLabel: jobLabels[job.status] ?? "Situação registrada",
    sections: [
      { kind: "scope", entries: scope },
      {
        kind: "execution",
        entries: visits.length
          ? visits.map((v, i) => ({
              sourceId: v.id,
              title: `Visita ${i + 1} - ${v.kind === "RETURN" ? "Visita de retorno" : "Primeira visita"} - ${visitLabels[v.status] ?? "Situação registrada"}`,
              details: [
                `Agendamento: ${date(v.scheduled_start)} até ${date(v.scheduled_end)}.`,
                ...(v.address_snapshot
                  ? [`Endereço apresentado: ${v.address_snapshot}`]
                  : []),
                ...(v.started_at
                  ? [`Início registrado: ${date(v.started_at)}.`]
                  : []),
                ...(v.completed_at
                  ? [`Conclusão registrada: ${date(v.completed_at)}.`]
                  : []),
                ...(v.closed_at && !v.completed_at
                  ? [`Encerramento registrado: ${date(v.closed_at)}.`]
                  : []),
                ...(v.outcome_note ? [`Resultado: ${v.outcome_note}`] : []),
                ...(v.operational_note
                  ? [`Nota operacional: ${v.operational_note}`]
                  : []),
              ],
            }))
          : [
              {
                sourceId: job.id,
                title: "Sem visitas registradas",
                details: [
                  job.no_visit_exception_reason
                    ? "Consulte a justificativa de atendimento sem visita no escopo."
                    : "Nenhuma visita foi registrada até esta emissão.",
                ],
              },
            ],
      },
      {
        kind: "checklist",
        entries: checklist.length
          ? checklist.map((i) => ({
              sourceId: i.id,
              title: `${i.done ? "Concluído" : "Pendente"}${i.required ? " (obrigatório)" : " (opcional)"}: ${i.label}`,
              details: [
                `Escopo: ${visitName(i.visit_id)}.`,
                ...(i.done_at
                  ? [`Conclusão do item: ${date(i.done_at)}.`]
                  : []),
                ...(i.note ? [`Nota: ${i.note}`] : []),
              ],
            }))
          : [],
      },
      {
        kind: "materials",
        entries: materials.map((m) => ({
          sourceId: m.id,
          title: `${m.voided_at ? "Registro anulado" : "Uso registrado"}: ${m.description}`,
          details: [
            `Quantidade: ${m.quantity.replace(/(\.\d*?[1-9])0+$|\.0+$/u, "$1").replace(".", ",")} ${m.unit}. Escopo: ${visitName(m.visit_id)}.`,
            `Uso registrado em ${date(m.used_at)}.`,
            ...(m.voided_at
              ? [
                  `Anulação em ${date(m.voided_at)}. Motivo: ${m.void_reason ?? "Registrado na origem"}.`,
                ]
              : []),
          ],
        })),
      },
      {
        kind: "evidence",
        entries: [
          {
            sourceId: job.id,
            title: `${ready.length} evidência(s) pronta(s) nesta emissão`,
            details: [
              `Requisito do serviço: ${job.evidence_required_count} evidência(s) pronta(s) para concluir. Os arquivos permanecem privados na aplicação; esta seção referencia os registros existentes.`,
            ],
          },
          ...ready.map((a) => {
            if (!a.ready_at || !a.checksum || !a.detected_mime)
              throw new DomainCommandError("JOB_DOCUMENT_CHANGED");
            return {
              sourceId: a.id,
              title: `Evidência ${a.presentation_index} - ${visitName(a.visit_id)} - ${mimeLabels[a.detected_mime] ?? "Arquivo preparado"}`,
              details: [
                `Preparada em ${date(a.ready_at)}.`,
                "Arquivo privado disponível neste serviço, na seção Evidências e documentos.",
              ],
            };
          }),
        ],
      },
      {
        kind: "delivery",
        entries: [
          {
            sourceId: job.id,
            title:
              job.status === "COMPLETED"
                ? "Entrega operacional reconhecida"
                : "Entrega operacional ainda não concluída neste serviço",
            details: [
              ...(head.completed_at
                ? [`Conclusão do serviço: ${date(head.completed_at)}.`]
                : []),
              ...(head.delivery_acknowledged_at
                ? [
                    `Reconhecimento da entrega registrado em ${date(head.delivery_acknowledged_at)}.`,
                  ]
                : []),
              ...(head.delivery_note
                ? [`Registro de entrega: ${head.delivery_note}`]
                : []),
              ...(job.status !== "COMPLETED"
                ? [
                    `Situação nesta emissão: ${jobLabels[job.status] ?? "Registrada"}. Visitas e checklist têm seus próprios registros; não representam conclusão automática do serviço.`,
                  ]
                : []),
            ],
          },
        ],
      },
    ],
  };
  if (Buffer.byteLength(JSON.stringify(result)) > 1048576)
    throw new DomainCommandError("JOB_PDF_CONTENT_LIMIT");
  return result;
}

async function captureSnapshot(
  c: PoolClient,
  job: JobRow,
  issuedAt: string,
  templateVersion: "job-v1" | "job-v2",
) {
  return templateVersion === "job-v2"
    ? snapshotV2(c, job, issuedAt)
    : snapshotV1(c, job, issuedAt);
}
export async function generateJobPdfRequest(
  pool: Pool,
  input: FieldIdentity & {
    jobId: string;
    expectedVersion: string;
    templateVersion?: "job-v2";
  },
): Promise<FieldResult> {
  fieldId(input.jobId);
  fieldId(input.clientOperationId);
  fieldId(input.correlationId);
  if (input.templateVersion !== undefined && input.templateVersion !== "job-v2")
    throw new DomainCommandError("INVALID_JOB_PDF_TEMPLATE");
  const templateVersion = input.templateVersion ?? "job-v1";
  const request = {
    jobId: input.jobId,
    expectedVersion: input.expectedVersion,
    ...(input.templateVersion
      ? { templateVersion: input.templateVersion }
      : {}),
  };
  const issuedAt = new Date().toISOString();
  const source = await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "GenerateJobPdf",
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      if (!["OWNER", "MANAGER"].includes(await fieldRole(c)))
        throw new DomainCommandError("FORBIDDEN");
      const receipt = await c.query<{
        request_hash: Buffer;
        result_ids: string[];
      }>(
        "SELECT request_hash,result_ids FROM app_private.lookup_command_result($1)",
        [input.clientOperationId],
      );
      const prior = receipt.rows[0];
      if (prior) {
        if (
          !prior.request_hash.equals(
            hashCommandRequest({
              command: "GenerateJobPdf",
              ...request,
            }),
          )
        )
          throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
        const [entityId, jobId] = prior.result_ids;
        if (!entityId || !jobId)
          throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
        return { result: { entityId, jobId, replayed: true } };
      }
      // No render/network while this short read transaction holds locks.
      const job = await lockJob(c, input.jobId);
      checkVersion(job.version, input.expectedVersion);
      return {
        snapshot: await captureSnapshot(c, job, issuedAt, templateVersion),
      };
    },
  );
  if ("result" in source && source.result) return source.result;
  if (!("snapshot" in source) || !source.snapshot)
    throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
  const captured = source.snapshot;
  const hash = hashCommandRequest(captured),
    generated = await generateJobPdf(captured, hash);
  return fieldCommand(pool, input, "GenerateJobPdf", request, async (c) => {
    const job = await lockJob(c, input.jobId);
    checkVersion(job.version, input.expectedVersion);
    if (
      !hashCommandRequest(
        await captureSnapshot(c, job, issuedAt, templateVersion),
      ).equals(hash)
    )
      throw new DomainCommandError("JOB_DOCUMENT_CHANGED");
    const objectId = await reserveFieldObject(c, input, {
      jobId: job.id,
      visitId: null,
      mime: "application/pdf",
      bytes: String(generated.bytes.length),
      purpose: "PDF",
      replacementOfId: null,
    });
    await enqueueEffect(c, {
      organizationId: input.organizationId,
      messageType: "JOB_PDF",
      payloadVersion: 1,
      payload: {
        jobId: job.id,
        objectId,
        snapshot: captured,
        snapshotSha256: hash.toString("hex"),
      },
      idempotencyKey: input.clientOperationId,
      correlationId: input.correlationId,
      clientOperationId: input.clientOperationId,
    });
    return {
      entityId: objectId,
      jobId: job.id,
      kind: "stored_object",
      after: {
        status: "PENDING",
        intendedUse: "JOB_PDF",
        snapshotSha256: hash.toString("hex"),
        templateVersion,
      },
    };
  });
}
