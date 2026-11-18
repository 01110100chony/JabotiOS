import "server-only";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@cantoo/fontkit";
import { PDFDocument, rgb, type PDFPage } from "@cantoo/pdf-lib";
import { hashCommandRequest } from "../access/request-hash";

export const jobPdfSections = [
  "scope",
  "execution",
  "checklist",
  "materials",
  "evidence",
  "delivery",
] as const;
type SectionKind = (typeof jobPdfSections)[number];
export type JobPdfV2Entry = {
  sourceId: string | null;
  title: string;
  details: string[];
};
export type JobPdfV2Snapshot = {
  templateVersion: "job-v2";
  jobId: string;
  jobVersion: string;
  sourceRevision: string;
  issuedAt: string;
  organizationName: string;
  customerName: string;
  publicNumber: string;
  timezone: string;
  jobTitle: string;
  statusLabel: string;
  sections: { kind: SectionKind; entries: JobPdfV2Entry[] }[];
};
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown, max: number) {
  if (typeof value !== "string" || value.length > max)
    throw Error("INVALID_JOB_PDF_SNAPSHOT");
  return value;
}
function uuid(value: unknown) {
  const v = text(value, 36);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(v))
    throw Error("INVALID_JOB_PDF_SNAPSHOT");
  return v;
}
export function parseJobPdfV2(value: unknown): JobPdfV2Snapshot {
  if (
    !object(value) ||
    value.templateVersion !== "job-v2" ||
    Buffer.byteLength(JSON.stringify(value)) > 1048576
  )
    throw Error("INVALID_JOB_PDF_SNAPSHOT");
  const issuedAt = text(value.issuedAt, 64),
    sourceRevision = text(value.sourceRevision, 64),
    jobVersion = text(value.jobVersion, 20),
    timezone = text(value.timezone, 128);
  if (
    !Number.isFinite(Date.parse(issuedAt)) ||
    !/^[0-9a-f]{64}$/u.test(sourceRevision) ||
    !/^[1-9][0-9]*$/u.test(jobVersion)
  )
    throw Error("INVALID_JOB_PDF_SNAPSHOT");
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: timezone }).format(
      new Date(issuedAt),
    );
  } catch {
    throw Error("INVALID_JOB_PDF_SNAPSHOT");
  }
  if (
    !Array.isArray(value.sections) ||
    value.sections.length !== jobPdfSections.length
  )
    throw Error("INVALID_JOB_PDF_SNAPSHOT");
  const sections: JobPdfV2Snapshot["sections"] = [],
    seen = new Set<SectionKind>();
  let entries = 0;
  for (const section of value.sections) {
    if (!object(section) || !Array.isArray(section.entries))
      throw Error("INVALID_JOB_PDF_SNAPSHOT");
    const kind = jobPdfSections.find((k) => k === section.kind);
    if (!kind || seen.has(kind)) throw Error("INVALID_JOB_PDF_SNAPSHOT");
    seen.add(kind);
    const parsed: JobPdfV2Entry[] = [];
    for (const entry of section.entries) {
      if (
        !object(entry) ||
        !Array.isArray(entry.details) ||
        entry.details.length > 12
      )
        throw Error("INVALID_JOB_PDF_SNAPSHOT");
      entries++;
      if (entries > 2000) throw Error("JOB_PDF_CONTENT_LIMIT");
      parsed.push({
        sourceId: entry.sourceId === null ? null : uuid(entry.sourceId),
        title: text(entry.title, 20000),
        details: entry.details.map((line) => text(line, 20000)),
      });
    }
    sections.push({ kind, entries: parsed });
  }
  return {
    templateVersion: "job-v2",
    jobId: uuid(value.jobId),
    jobVersion,
    sourceRevision,
    issuedAt,
    organizationName: text(value.organizationName, 512),
    customerName: text(value.customerName, 200),
    publicNumber: text(value.publicNumber, 512),
    timezone,
    jobTitle: text(value.jobTitle, 256),
    statusLabel: text(value.statusLabel, 128),
    sections,
  };
}
const titles: Record<SectionKind, string> = {
  scope: "Escopo operacional registrado",
  execution: "Execução e visitas",
  checklist: "Checklist aplicável",
  materials: "Materiais registrados",
  evidence: "Evidências prontas",
  delivery: "Registro de entrega",
};
export async function generateJobPdfV2(value: unknown, hash: Buffer) {
  const snapshot = parseJobPdfV2(value);
  if (!hashCommandRequest(value).equals(hash))
    throw Error("JOB_SNAPSHOT_HASH_MISMATCH");
  const started = performance.now(),
    budget = () => {
      if (performance.now() - started > 10000)
        throw Error("JOB_PDF_PROCESSING_TIMEOUT");
    };
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.registerFontkit(fontkit);
  const bytesFont = await readFile(
    join(process.cwd(), "src/server/files/fonts/NotoSans-Regular.ttf"),
  );
  if (
    createHash("sha256").update(bytesFont).digest("hex") !==
    "478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823"
  )
    throw Error("JOB_FONT_INTEGRITY");
  const font = await pdf.embedFont(bytesFont, { subset: false }),
    charset = new Set(font.getCharacterSet()),
    forest = rgb(23 / 255, 60 / 255, 49 / 255),
    ink = rgb(0.145, 0.23, 0.2),
    muted = rgb(0.35, 0.41, 0.37),
    border = rgb(0.83, 0.86, 0.82),
    width = 507.28;
  pdf.setTitle(`Ordem de serviço ${snapshot.publicNumber}`);
  pdf.setAuthor(snapshot.organizationName);
  pdf.setCreator("jabotiOS job-v2");
  pdf.setProducer("jabotiOS job-v2 / cantoo-pdf-lib2.11.1 / NotoSans2.015");
  pdf.setCreationDate(new Date(snapshot.issuedAt));
  pdf.setModificationDate(new Date(snapshot.issuedAt));
  const glyphWidths = new Map<string, number>();
  function glyphWidth(char: string, size: number) {
    const key = size + ":" + char;
    const cached = glyphWidths.get(key);
    if (cached !== undefined) return cached;
    const measured = font.widthOfTextAtSize(char, size);
    glyphWidths.set(key, measured);
    return measured;
  }
  function wrap(value: string, size: number, maxWidth = width) {
    const lines: string[] = [];
    for (const raw of value
      .replace(/\r\n?/gu, "\n")
      .replace(/\t/gu, "    ")
      .split("\n")) {
      let current = "",
        currentWidth = 0;
      for (const word of raw.split(/(\s+)/u)) {
        for (const char of word)
          if (!charset.has(char.codePointAt(0) ?? 0))
            throw Error("UNREPRESENTABLE_JOB_TEXT");
        const wordWidth = font.widthOfTextAtSize(word, size);
        if (currentWidth + wordWidth <= maxWidth) {
          current += word;
          currentWidth += wordWidth;
          continue;
        }
        if (current.trim()) lines.push(current.trimEnd());
        current = "";
        currentWidth = 0;
        const token = word.trimStart(),
          tokenWidth =
            token === word ? wordWidth : font.widthOfTextAtSize(token, size);
        if (tokenWidth <= maxWidth) {
          current = token;
          currentWidth = tokenWidth;
          continue;
        }
        for (const char of token) {
          const charWidth = glyphWidth(char, size);
          if (currentWidth + charWidth > maxWidth && current) {
            lines.push(current);
            current = "";
            currentWidth = 0;
          }
          current += char;
          currentWidth += charWidth;
        }
      }
      lines.push(current.trimEnd());
    }
    return lines;
  }
  let page: PDFPage,
    y = 0,
    activeSection: string | null = null;
  function newPage() {
    budget();
    if (pdf.getPageCount() >= 200) throw Error("JOB_PDF_PAGE_LIMIT");
    page = pdf.addPage([595.28, 841.89]);
    page.drawText("jabotiOS", { x: 44, y: 799, size: 16, font, color: forest });
    page.drawText("ORDEM DE SERVIÇO", {
      x: 352,
      y: 802,
      size: 10,
      font,
      color: forest,
    });
    y = 775;
    for (const line of wrap(snapshot.publicNumber, 9.5)) {
      page.drawText(line, { x: 44, y, size: 9.5, font, color: muted });
      y -= 13;
    }
    page.drawLine({
      start: { x: 44, y: y - 2 },
      end: { x: 551.28, y: y - 2 },
      thickness: 1,
      color: border,
    });
    y -= 25;
    if (activeSection) {
      page.drawText(`${activeSection} (continuação)`, {
        x: 44,
        y,
        size: 12,
        font,
        color: forest,
      });
      y -= 24;
    }
  }
  function ensure(height: number) {
    if (y - height < 64) newPage();
  }
  function paragraph(value: string, size = 10.5, color = ink) {
    budget();
    const lines = wrap(value, size);
    for (const line of lines) {
      ensure(size * 1.5);
      page.drawText(line, { x: 44, y, font, size, color });
      y -= size * 1.5;
    }
    y -= 5;
  }
  function section(title: string) {
    activeSection = null;
    ensure(72);
    y -= 9;
    paragraph(title, 14, forest);
    activeSection = title;
    y -= 3;
  }
  newPage();
  paragraph(snapshot.organizationName, 14, forest);
  paragraph(snapshot.jobTitle, 17, forest);
  paragraph(`Cliente: ${snapshot.customerName}`);
  paragraph(`Situação do serviço: ${snapshot.statusLabel}`);
  paragraph(
    `Emissão: ${new Date(snapshot.issuedAt).toLocaleString("pt-BR", { timeZone: snapshot.timezone })} (${snapshot.timezone})`,
    9.5,
    muted,
  );
  for (const kind of jobPdfSections) {
    const data = snapshot.sections.find((s) => s.kind === kind);
    if (!data) throw Error("INVALID_JOB_PDF_SNAPSHOT");
    section(titles[kind]);
    if (!data.entries.length) {
      paragraph("Nenhum registro nesta seção.");
      continue;
    }
    for (const entry of data.entries) {
      ensure(48);
      if (entry.title) paragraph(entry.title, 11.5, forest);
      for (const detail of entry.details) paragraph(detail);
      y -= 5;
    }
  }
  activeSection = null;
  ensure(46);
  paragraph(
    "Documento operacional. Consulte o orçamento emitido para as condições comerciais, quando houver vínculo.",
    9,
    muted,
  );
  const pages = pdf.getPages();
  for (const [index, p] of pages.entries()) {
    p.drawLine({
      start: { x: 44, y: 46 },
      end: { x: 551.28, y: 46 },
      thickness: 0.5,
      color: border,
    });
    p.drawText("jabotiOS  |  Modelo OS 2  |  Documento operacional", {
      x: 44,
      y: 30,
      size: 8,
      font,
      color: muted,
    });
    const counter = `Página ${index + 1} de ${pages.length}`;
    p.drawText(counter, {
      x: 551.28 - font.widthOfTextAtSize(counter, 8),
      y: 30,
      size: 8,
      font,
      color: muted,
    });
  }
  budget();
  const bytes = Buffer.from(
    await pdf.save({ useObjectStreams: false, addDefaultPage: false }),
  );
  budget();
  if (bytes.length > 15728640) throw Error("FILE_SIZE_LIMIT");
  return { bytes, checksumSha256: createHash("sha256").update(bytes).digest() };
}
