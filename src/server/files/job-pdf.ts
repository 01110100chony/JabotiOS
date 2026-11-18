import "server-only";
import {
  generateJobPdfV2,
  parseJobPdfV2,
  type JobPdfV2Snapshot,
} from "./job-pdf-v2";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@cantoo/fontkit";
import { PDFDocument, type PDFPage } from "@cantoo/pdf-lib";
import { hashCommandRequest } from "../access/request-hash";
export type JobPdfV1Snapshot = {
  templateVersion: "job-v1";
  jobId: string;
  jobVersion: string;
  sourceRevision: string;
  issuedAt: string;
  organizationName: string;
  publicNumber: string;
  lines: string[];
};
export type JobPdfSnapshot = JobPdfV1Snapshot | JobPdfV2Snapshot;
export function parseJobPdfSnapshot(value: unknown): JobPdfSnapshot {
  if (
    value &&
    typeof value === "object" &&
    "templateVersion" in value &&
    value.templateVersion === "job-v2"
  )
    return parseJobPdfV2(value);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("INVALID_JOB_PDF_SNAPSHOT");
  const v = value as Record<string, unknown>;
  if (
    v.templateVersion !== "job-v1" ||
    typeof v.jobId !== "string" ||
    typeof v.jobVersion !== "string" ||
    typeof v.sourceRevision !== "string" ||
    !/^[0-9a-f]{64}$/u.test(v.sourceRevision) ||
    typeof v.issuedAt !== "string" ||
    !Number.isFinite(Date.parse(v.issuedAt)) ||
    typeof v.organizationName !== "string" ||
    typeof v.publicNumber !== "string" ||
    !Array.isArray(v.lines) ||
    v.lines.length > 2000 ||
    !v.lines.every(
      (s): s is string => typeof s === "string" && s.length <= 20000,
    ) ||
    Buffer.byteLength(JSON.stringify(v)) > 1048576
  )
    throw Error("INVALID_JOB_PDF_SNAPSHOT");
  return {
    templateVersion: "job-v1",
    jobId: v.jobId,
    jobVersion: v.jobVersion,
    sourceRevision: v.sourceRevision,
    issuedAt: v.issuedAt,
    organizationName: v.organizationName,
    publicNumber: v.publicNumber,
    lines: v.lines,
  };
}
export async function generateJobPdf(
  value: unknown,
  hash: Buffer,
): Promise<{ bytes: Buffer; checksumSha256: Buffer }> {
  const snapshot = parseJobPdfSnapshot(value);
  if (snapshot.templateVersion === "job-v2")
    return generateJobPdfV2(value, hash);
  if (!hashCommandRequest(value).equals(hash))
    throw Error("JOB_SNAPSHOT_HASH_MISMATCH");
  const start = performance.now(),
    budget = () => {
      if (performance.now() - start > 10000)
        throw Error("JOB_PDF_PROCESSING_TIMEOUT");
    };
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.registerFontkit(fontkit);
  const fontBytes = await readFile(
    join(process.cwd(), "src/server/files/fonts/NotoSans-Regular.ttf"),
  );
  if (
    createHash("sha256").update(fontBytes).digest("hex") !==
    "478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823"
  )
    throw Error("JOB_FONT_INTEGRITY");
  const font = await pdf.embedFont(fontBytes, { subset: false }),
    charset = new Set(font.getCharacterSet());
  pdf.setTitle(`Ordem de serviço ${snapshot.publicNumber}`);
  pdf.setAuthor(snapshot.organizationName);
  pdf.setCreator("jabotiOS job-v1");
  pdf.setProducer("jabotiOS job-v1 / cantoo-pdf-lib2.11.1 / NotoSans2.015");
  pdf.setCreationDate(new Date(snapshot.issuedAt));
  pdf.setModificationDate(new Date(snapshot.issuedAt));
  let page: PDFPage,
    y = 0;
  const newPage = () => {
    budget();
    if (pdf.getPageCount() >= 200) throw Error("JOB_PDF_PAGE_LIMIT");
    page = pdf.addPage([595.28, 841.89]);
    y = 790;
    page.drawText("jabotiOS / ORDEM DE SERVIÇO", { x: 48, y, font, size: 10 });
    y -= 32;
  };
  const line = (text: string) => {
    if (y < 58) newPage();
    page.drawText(text, { x: 48, y, font, size: 10 });
    y -= 16;
  };
  newPage();
  for (const text of [
    snapshot.organizationName,
    snapshot.publicNumber,
    ...snapshot.lines,
  ]) {
    budget();
    for (const raw of text.replace(/\r\n?/gu, "\n").split("\n")) {
      let current = "",
        width = 0;
      for (const char of raw) {
        if (!charset.has(char.codePointAt(0) ?? 0))
          throw Error("UNREPRESENTABLE_JOB_TEXT");
        const size = font.widthOfTextAtSize(char, 10);
        if (width + size > 499 && current) {
          line(current);
          current = "";
          width = 0;
        }
        current += char;
        width += size;
      }
      line(current);
    }
    y -= 6;
  }
  const bytes = Buffer.from(
    await pdf.save({ useObjectStreams: false, addDefaultPage: false }),
  );
  budget();
  if (bytes.length > 15728640) throw Error("FILE_SIZE_LIMIT");
  return { bytes, checksumSha256: createHash("sha256").update(bytes).digest() };
}
