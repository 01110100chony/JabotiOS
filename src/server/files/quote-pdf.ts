import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { PDFDocument, rgb, type PDFPage } from "@cantoo/pdf-lib";
import fontkit from "@cantoo/fontkit";
import { hashCommandRequest } from "../access/request-hash";
import {
  parseMoneyMinor,
  validateQuantity,
  calculateLineSubtotal,
  calculateLineNet,
} from "../finance/money";
export type QuoteSnapshot = Readonly<{
  schemaVersion: 1;
  templateVersion: "quote-v1";
  publicNumber: string;
  revisionNo: number;
  timezone: string;
  organizationName: string;
  customerName: string;
  customerDocument: string | null;
  customerAddress: string | null;
  currency: "BRL";
  sentAt: string;
  validUntil: string;
  terms: string;
  totalMinor: string;
  items: readonly Readonly<{
    position: number;
    description: string;
    unit: string;
    quantityScale: number;
    quantity: string;
    unitPriceMinor: string;
    discountMinor: string;
    lineTotalMinor: string;
  }>[];
}>;
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown, max: number, empty = false): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!empty && !value.trim()) ||
    /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
  )
    throw Error("INVALID_QUOTE_SNAPSHOT");
  return value;
}
function integer(value: unknown, min: number, max: number): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    throw Error("INVALID_QUOTE_SNAPSHOT");
  return value;
}
function nullable(value: unknown, max: number): string | null {
  return value === null ? null : text(value, max, true);
}
function date(value: unknown): string {
  const s = text(value, 40);
  if (!Number.isFinite(Date.parse(s)) || new Date(s).toISOString() !== s)
    throw Error("INVALID_QUOTE_SNAPSHOT_DATE");
  return s;
}
export function parseQuoteSnapshot(value: unknown): QuoteSnapshot {
  if (
    !record(value) ||
    value.schemaVersion !== 1 ||
    value.templateVersion !== "quote-v1" ||
    value.currency !== "BRL" ||
    !Array.isArray(value.items) ||
    !value.items.length
  )
    throw Error("INVALID_QUOTE_SNAPSHOT");
  const items = value.items
    .map((v: unknown) => {
      if (!record(v)) throw Error("INVALID_QUOTE_SNAPSHOT");
      const unit = text(v.unit, 200),
        quantityScale = integer(v.quantityScale, 0, 6),
        quantity = text(v.quantity, 25);
      const q = validateQuantity(quantity, unit, quantityScale);
      if (q.raw <= 0n) throw Error("INVALID_QUOTE_SNAPSHOT");
      const unitPriceMinor = text(v.unitPriceMinor, 16),
        discountMinor = text(v.discountMinor, 16),
        lineTotalMinor = text(v.lineTotalMinor, 16);
      if (
        calculateLineNet({
          subtotalMinor: calculateLineSubtotal({
            quantity,
            unit,
            configuredScale: quantityScale,
            unitPriceMinor: parseMoneyMinor(unitPriceMinor),
          }),
          discountMinor: parseMoneyMinor(discountMinor),
        }) !== parseMoneyMinor(lineTotalMinor)
      )
        throw Error("INVALID_QUOTE_SNAPSHOT_TOTAL");
      return {
        position: integer(v.position, 1, 2147483647),
        description: text(v.description, 10000),
        unit,
        quantityScale,
        quantity,
        unitPriceMinor,
        discountMinor,
        lineTotalMinor,
      };
    })
    .sort((a, b) => a.position - b.position);
  if (new Set(items.map((i) => i.position)).size !== items.length)
    throw Error("INVALID_QUOTE_SNAPSHOT_POSITION");
  const totalMinor = text(value.totalMinor, 16);
  if (
    items.reduce((sum, i) => sum + BigInt(i.lineTotalMinor), 0n) !==
    parseMoneyMinor(totalMinor)
  )
    throw Error("INVALID_QUOTE_SNAPSHOT_TOTAL");
  const timezone = text(value.timezone, 200);
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: timezone }).format(0);
  } catch {
    throw Error("INVALID_QUOTE_SNAPSHOT_TIMEZONE");
  }
  const sentAt = date(value.sentAt),
    validUntil = date(value.validUntil);
  if (validUntil <= sentAt) throw Error("INVALID_QUOTE_SNAPSHOT_DATE");
  return {
    schemaVersion: 1,
    templateVersion: "quote-v1",
    currency: "BRL",
    publicNumber: text(value.publicNumber, 512),
    revisionNo: integer(value.revisionNo, 1, 2147483647),
    timezone,
    organizationName: text(value.organizationName, 200),
    customerName: text(value.customerName, 200),
    customerDocument: nullable(value.customerDocument, 512),
    customerAddress: nullable(value.customerAddress, 10000),
    sentAt,
    validUntil,
    terms: text(value.terms, 10000, true),
    totalMinor,
    items,
  };
}
export function quoteSnapshotHash(snapshot: QuoteSnapshot): Buffer {
  parseQuoteSnapshot(snapshot);
  return hashCommandRequest(snapshot);
}
export function formatBrl(minor: string): string {
  const amount = parseMoneyMinor(minor);
  const whole = (amount / 100n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/gu, ".");
  return `R$ ${whole},${(amount % 100n).toString().padStart(2, "0")}`;
}
export async function generateQuotePdf(
  sealedSnapshot: unknown,
  expectedSnapshotHash: Buffer,
): Promise<{ bytes: Buffer; checksumSha256: Buffer }> {
  const started = performance.now();
  const budget = () => {
    if (performance.now() - started > 10000)
      throw Error("QUOTE_PDF_PROCESSING_TIMEOUT");
  };
  if (Buffer.byteLength(JSON.stringify(sealedSnapshot), "utf8") > 1048576)
    throw Error("QUOTE_PRESENTATION_LIMIT");
  const snapshot = parseQuoteSnapshot(sealedSnapshot);
  if (!hashCommandRequest(sealedSnapshot).equals(expectedSnapshotHash))
    throw Error("QUOTE_SNAPSHOT_HASH_MISMATCH");
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.registerFontkit(fontkit);
  const fontBytes = await readFile(
    join(process.cwd(), "src/server/files/fonts/NotoSans-Regular.ttf"),
  );
  if (
    createHash("sha256").update(fontBytes).digest("hex") !==
    "478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823"
  )
    throw Error("QUOTE_FONT_INTEGRITY");
  const font = await pdf.embedFont(fontBytes, { subset: false });
  const charset = new Set(font.getCharacterSet());
  const allText = [
    snapshot.publicNumber,
    snapshot.organizationName,
    snapshot.customerName,
    snapshot.customerDocument ?? "",
    snapshot.customerAddress ?? "",
    snapshot.terms,
    ...snapshot.items.flatMap((i) => [i.description, i.unit]),
  ];
  for (const t of allText)
    for (const char of t)
      if (
        char !== "\n" &&
        char !== "\r" &&
        !charset.has(char.codePointAt(0) ?? 0)
      )
        throw Error("UNREPRESENTABLE_QUOTE_TEXT");
  pdf.setTitle(
    `Orçamento ${snapshot.publicNumber} - revisão ${snapshot.revisionNo}`,
  );
  pdf.setAuthor(snapshot.organizationName);
  pdf.setCreator("jabotiOS quote-v1");
  pdf.setProducer("jabotiOS quote-v1 / cantoo-pdf-lib2.11.1 / NotoSans2.015");
  pdf.setCreationDate(new Date(snapshot.sentAt));
  pdf.setModificationDate(new Date(snapshot.sentAt));
  const width = 595.28,
    height = 841.89,
    margin = 48,
    textWidth = width - margin * 2;
  let page: PDFPage,
    y = 0;
  function newPage() {
    page = pdf.addPage([width, height]);
    y = height - 56;
    page.drawText("jabotiOS  /  ORÇAMENTO", {
      x: margin,
      y,
      font,
      size: 10,
      color: rgb(0.08, 0.3, 0.28),
    });
    page.drawLine({
      start: { x: margin, y: y - 14 },
      end: { x: width - margin, y: y - 14 },
      thickness: 1,
      color: rgb(0.72, 0.81, 0.78),
    });
    y -= 42;
  }
  function room(h: number) {
    if (y - h < 58) newPage();
  }
  function line(t: string, size = 10) {
    room(size + 6);
    page.drawText(t, {
      x: margin,
      y,
      font,
      size,
      color: rgb(0.12, 0.16, 0.17),
    });
    y -= size + 6;
  }
  function paragraph(t: string, size = 10) {
    budget();
    for (const raw of t.replace(/\r\n?/gu, "\n").split("\n")) {
      let current = "",
        used = 0;
      for (const char of raw) {
        const w = font.widthOfTextAtSize(char, size);
        if (used + w > textWidth && current) {
          line(current, size);
          current = "";
          used = 0;
        }
        current += char;
        used += w;
      }
      line(current, size);
    }
  }
  newPage();
  paragraph(snapshot.organizationName, 16);
  paragraph(`${snapshot.publicNumber}  ·  Revisão ${snapshot.revisionNo}`, 12);
  y -= 8;
  paragraph(`Cliente: ${snapshot.customerName}`);
  if (snapshot.customerDocument)
    paragraph(`Documento: ${snapshot.customerDocument}`);
  if (snapshot.customerAddress) paragraph(snapshot.customerAddress);
  const dateFormat = new Intl.DateTimeFormat("pt-BR", {
    timeZone: snapshot.timezone,
    dateStyle: "short",
    timeStyle: "short",
  });
  paragraph(
    `Emitido: ${dateFormat.format(new Date(snapshot.sentAt))}  |  Validade: ${dateFormat.format(new Date(snapshot.validUntil))}`,
    9,
  );
  y -= 12;
  for (const item of snapshot.items) {
    room(65);
    paragraph(`${item.position}. ${item.description}`, 11);
    paragraph(
      `${item.quantity.replace(".", ",")} ${item.unit}  ×  ${formatBrl(item.unitPriceMinor)}  |  Desconto: ${formatBrl(item.discountMinor)}`,
      9,
    );
    paragraph(`Subtotal: ${formatBrl(item.lineTotalMinor)}`, 10);
    y -= 10;
  }
  room(60);
  paragraph(`Total: ${formatBrl(snapshot.totalMinor)}`, 16);
  y -= 12;
  if (snapshot.terms) {
    paragraph("Condições", 12);
    paragraph(snapshot.terms);
  }
  const pages = pdf.getPages();
  for (const [i, p] of pages.entries()) {
    p.drawText(`Revisão ${snapshot.revisionNo}  ·  ${i + 1}/${pages.length}`, {
      x: margin,
      y: 30,
      font,
      size: 8,
      color: rgb(0.35, 0.4, 0.4),
    });
  }
  const bytes = Buffer.from(
    await pdf.save({
      useObjectStreams: false,
      addDefaultPage: false,
      updateFieldAppearances: false,
    }),
  );
  budget();
  if (bytes.length > 15728640) throw Error("FILE_SIZE_LIMIT");
  return { bytes, checksumSha256: createHash("sha256").update(bytes).digest() };
}
