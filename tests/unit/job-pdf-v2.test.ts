import { expect, test } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { PDFDocument } from "@cantoo/pdf-lib";
import { hashCommandRequest } from "../../src/server/access/request-hash";
import {
  generateJobPdf,
  parseJobPdfSnapshot,
} from "../../src/server/files/job-pdf";
import type { JobPdfV2Snapshot } from "../../src/server/files/job-pdf-v2";
const id = "8f420fca-8010-49db-b67a-c456202e9183";
const snapshot: JobPdfV2Snapshot = {
  templateVersion: "job-v2",
  jobId: id,
  jobVersion: "8",
  sourceRevision: "b".repeat(64),
  issuedAt: "2026-10-26T15:30:00.000Z",
  organizationName: "Oficina Apucarana Serviços",
  customerName: "Confecções Estrela",
  publicNumber: "OS-2026-0042",
  timezone: "America/Sao_Paulo",
  jobTitle: "Revisão e teste do equipamento de costura",
  statusLabel: "Concluído",
  sections: [
    {
      kind: "scope",
      entries: [
        {
          sourceId: id,
          title: "Revisão combinada",
          details: [
            "Inspecionar os pontos acordados, ajustar o equipamento e testar seu funcionamento.",
            "Endereço registrado: Rua das Oficinas, 42 - Apucarana/PR.",
          ],
        },
        {
          sourceId: id,
          title: "Origem: orçamento ORC-2026-0018, revisão 2",
          details: [
            "Aceite registrado em 24/10/2026, 10:30. Condições comerciais preservadas no orçamento emitido.",
          ],
        },
      ],
    },
    {
      kind: "execution",
      entries: [
        {
          sourceId: id,
          title: "Visita 1 - Primeira visita - Concluída",
          details: [
            "Agendamento: 26/10/2026, 09:00 até 26/10/2026, 11:00.",
            "Início registrado: 26/10/2026, 09:10.",
            "Conclusão registrada: 26/10/2026, 10:50.",
            "Resultado: Equipamento ajustado e testado com o cliente.",
          ],
        },
      ],
    },
    {
      kind: "checklist",
      entries: [
        {
          sourceId: id,
          title: "Concluído (obrigatório): Testar funcionamento",
          details: [
            "Escopo: Visita 1.",
            "Nota: Teste realizado com amostra de tecido.",
          ],
        },
      ],
    },
    {
      kind: "materials",
      entries: [
        {
          sourceId: id,
          title: "Uso registrado: Linha para teste",
          details: ["Quantidade: 2,5 M. Escopo: Visita 1."],
        },
      ],
    },
    {
      kind: "evidence",
      entries: [
        {
          sourceId: id,
          title: "1 evidência pronta nesta emissão",
          details: [
            "Os arquivos permanecem privados na aplicação; esta seção referencia os registros existentes.",
          ],
        },
        {
          sourceId: id,
          title: "Evidência 1 - Visita 1 - Imagem JPEG",
          details: [
            "Preparada em 26/10/2026, 11:00.",
            "Arquivo privado disponível neste serviço, na seção Evidências e documentos.",
          ],
        },
      ],
    },
    {
      kind: "delivery",
      entries: [
        {
          sourceId: id,
          title: "Entrega operacional reconhecida",
          details: [
            "Conclusão do serviço: 26/10/2026, 11:10.",
            "Registro de entrega: Funcionamento conferido e entrega reconhecida pelo cliente.",
          ],
        },
      ],
    },
  ],
};
function evidence(name: string, value: JobPdfV2Snapshot, bytes: Buffer) {
  if (process.env.JABOTIOS_PDF_EVIDENCE !== "1") return;
  const dir = "docs/implementation/evidence/EXP/pdfs";
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${name}.pdf`, bytes);
  writeFileSync(`${dir}/${name}.json`, JSON.stringify(value, null, 2) + "\n");
}
test("JOB_PDF V2 dispatch preserves deterministic bytes, six concrete sections and immutable snapshot hash", async () => {
  const hash = hashCommandRequest(snapshot),
    first = await generateJobPdf(snapshot, hash),
    retry = await generateJobPdf(snapshot, hash);
  expect(first.bytes.equals(retry.bytes)).toBe(true);
  expect(first.checksumSha256.equals(retry.checksumSha256)).toBe(true);
  expect(parseJobPdfSnapshot(snapshot)).toEqual(snapshot);
  await expect(
    generateJobPdf({ ...snapshot, customerName: "Alterado" }, hash),
  ).rejects.toThrow("JOB_SNAPSHOT_HASH_MISMATCH");
  const pdf = await PDFDocument.load(first.bytes);
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
  expect(pdf.getPageCount()).toBeLessThanOrEqual(4);
  evidence("job-v2-short", snapshot, first.bytes);
});
test("JOB_PDF V2 preserves two independent maximum notes, long scope, checklist and evidence across complete pages", async () => {
  const long: JobPdfV2Snapshot = {
    ...snapshot,
    jobTitle:
      "Revisão técnica com conferência detalhada dos pontos acordados para o atendimento do equipamento",
    sections: snapshot.sections.map((section) => {
      if (section.kind === "scope")
        return {
          ...section,
          entries: [
            {
              sourceId: id,
              title: "Escopo operacional extenso",
              details: [
                "Verificar os ajustes acordados e registrar os testes. ".repeat(
                  170,
                ),
              ],
            },
          ],
        };
      if (section.kind === "execution")
        return {
          ...section,
          entries: [
            {
              sourceId: id,
              title: "Visita 1 - Concluída",
              details: [
                "Resultado: " + "a".repeat(10000),
                "Nota operacional: " +
                  "Conferência detalhada. ".repeat(500).slice(0, 10000),
              ],
            },
          ],
        };
      if (section.kind === "checklist")
        return {
          ...section,
          entries: Array.from({ length: 20 }, (_, i) => ({
            sourceId: id,
            title: `Concluído (obrigatório): Conferência ${i + 1}`,
            details: [
              "Escopo: Visita 1.",
              "Critério verificado com o cliente e registrado na origem.",
            ],
          })),
        };
      return section;
    }),
  };
  const result = await generateJobPdf(long, hashCommandRequest(long)),
    pdf = await PDFDocument.load(result.bytes);
  expect(pdf.getPageCount()).toBeGreaterThan(4);
  expect(pdf.getPageCount()).toBeLessThan(40);
  expect(result.bytes.length).toBeLessThan(15728640);
  evidence("job-v2-long", long, result.bytes);
}, 15000);
test("JOB_PDF V2 rejects unknown/duplicate sections, invalid metadata and excessive content without partial success", () => {
  expect(() =>
    parseJobPdfSnapshot({ ...snapshot, templateVersion: "job-v3" }),
  ).toThrow("INVALID_JOB_PDF_SNAPSHOT");
  expect(() =>
    parseJobPdfSnapshot({
      ...snapshot,
      sections: [...snapshot.sections.slice(1), snapshot.sections[1]],
    }),
  ).toThrow("INVALID_JOB_PDF_SNAPSHOT");
  expect(() =>
    parseJobPdfSnapshot({ ...snapshot, timezone: "Inventado/UTC" }),
  ).toThrow("INVALID_JOB_PDF_SNAPSHOT");
  expect(() =>
    parseJobPdfSnapshot({
      ...snapshot,
      sections: snapshot.sections.map((section) =>
        section.kind === "scope"
          ? {
              ...section,
              entries: Array.from({ length: 100 }, () => ({
                sourceId: id,
                title: "Extenso",
                details: ["a".repeat(20000)],
              })),
            }
          : section,
      ),
    }),
  ).toThrow("INVALID_JOB_PDF_SNAPSHOT");
});
test("JOB_PDF V2 refuses unrepresentable characters and never substitutes a misleading glyph", async () => {
  const unsupported = { ...snapshot, jobTitle: "Equipamento 😀" };
  await expect(
    generateJobPdf(unsupported, hashCommandRequest(unsupported)),
  ).rejects.toThrow("UNREPRESENTABLE_JOB_TEXT");
});
