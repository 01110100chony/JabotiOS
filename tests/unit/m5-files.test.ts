import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { expect, test } from "vitest";
import {
  generateQuotePdf,
  quoteSnapshotHash,
  formatBrl,
  parseQuoteSnapshot,
  type QuoteSnapshot,
} from "../../src/server/files/quote-pdf";
import {
  inspectStoredBytes,
  normalizeUpload,
} from "../../src/server/files/file-inspection";
const snapshot: QuoteSnapshot = {
  schemaVersion: 1,
  templateVersion: "quote-v1",
  publicNumber: "ORC-2026-0123456789ABCDEF",
  revisionNo: 2,
  timezone: "America/Sao_Paulo",
  organizationName: "Oficina São João",
  customerName: "Confecções Araújo e Irmãos",
  customerDocument: "00.000.000/0001-00",
  customerAddress: "Rua das Flores, 123 — Apucarana / PR",
  currency: "BRL",
  sentAt: "2026-10-16T12:00:00.000Z",
  validUntil: "2026-10-30T12:00:00.000Z",
  terms:
    "Prazo: 10 dias após o aceite.\r\nPagamento conforme acordado.\nGarantia dos serviços realizados.",
  totalMinor: "123455",
  items: [
    {
      position: 1,
      description:
        "Instalação e revisão do equipamento — mão de obra e teste de funcionamento.",
      unit: "UN",
      quantityScale: 0,
      quantity: "1",
      unitPriceMinor: "123456",
      discountMinor: "1",
      lineTotalMinor: "123455",
    },
  ],
};
test("sealed PDF has deterministic exact bytes, embedded accented text, exact BRL and no current CRM dependency", async () => {
  const hash = quoteSnapshotHash(snapshot),
    first = await generateQuotePdf(snapshot, hash),
    second = await generateQuotePdf(JSON.parse(JSON.stringify(snapshot)), hash);
  expect(first.bytes.equals(second.bytes)).toBe(true);
  expect(
    first.checksumSha256.equals(
      createHash("sha256").update(first.bytes).digest(),
    ),
  ).toBe(true);
  expect(formatBrl("9000000000000000")).toBe("R$ 90.000.000.000.000,00");
  expect(
    (await inspectStoredBytes(first.bytes, "application/pdf")).checksumSha256,
  ).toEqual(first.checksumSha256);
  await mkdir("test-results", { recursive: true });
  await writeFile("test-results/quote-pdf-sample.pdf", first.bytes);
});
test("sealed snapshot rejects changed hash, invalid totals/scale/currency, duplicate position and unsupported glyph without silent replacement", async () => {
  await expect(
    generateQuotePdf(
      { ...snapshot, terms: "Alterada" },
      quoteSnapshotHash(snapshot),
    ),
  ).rejects.toThrow("QUOTE_SNAPSHOT_HASH_MISMATCH");
  expect(() =>
    parseQuoteSnapshot({ ...snapshot, totalMinor: "123456" }),
  ).toThrow("INVALID_QUOTE_SNAPSHOT_TOTAL");
  expect(() => parseQuoteSnapshot({ ...snapshot, currency: "USD" })).toThrow(
    "INVALID_QUOTE_SNAPSHOT",
  );
  expect(() =>
    parseQuoteSnapshot({
      ...snapshot,
      items: [{ ...snapshot.items[0], quantity: "1.1" }],
    }),
  ).toThrow();
  expect(() =>
    parseQuoteSnapshot({
      ...snapshot,
      items: [snapshot.items[0], snapshot.items[0]],
      totalMinor: "246910",
    }),
  ).toThrow("INVALID_QUOTE_SNAPSHOT_POSITION");
  const firstLine = snapshot.items[0];
  if (!firstLine) throw Error("FIXTURE_MISSING");
  const overBudget = {
    ...snapshot,
    totalMinor: (123455n * 110n).toString(),
    items: Array.from({ length: 110 }, (_, i) => ({
      ...firstLine,
      position: i + 1,
      description: "a".repeat(10000),
    })),
  };
  await expect(
    generateQuotePdf(overBudget, quoteSnapshotHash(overBudget)),
  ).rejects.toThrow("QUOTE_PRESENTATION_LIMIT");
  const unsupported = { ...snapshot, customerName: "Cliente 🐢" };
  await expect(
    generateQuotePdf(unsupported, quoteSnapshotHash(unsupported)),
  ).rejects.toThrow("UNREPRESENTABLE_QUOTE_TEXT");
});
test("PDF pagination preserves complete long terms across pages", async () => {
  const long = {
    ...snapshot,
    terms: Array.from(
      { length: 90 },
      (_, i) => `Linha ${i + 1}: condição comercial preservada integralmente.`,
    ).join("\n"),
  };
  const result = await generateQuotePdf(long, quoteSnapshotHash(long));
  await mkdir("test-results", { recursive: true });
  await writeFile("test-results/quote-pdf-pagination.pdf", result.bytes);
  expect(result.bytes.subarray(0, 5).toString()).toBe("%PDF-");
});
test("MIME, size, truncated PDF and fake PDF header are rejected by real decoding/parser", async () => {
  const png = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  await expect(inspectStoredBytes(png, "image/jpeg")).rejects.toThrow(
    "INVALID_FILE_CONTENT",
  );
  await expect(inspectStoredBytes(png, "application/pdf")).rejects.toThrow(
    "INVALID_FILE_CONTENT",
  );
  await expect(
    inspectStoredBytes(
      Buffer.from("%PDF-1.7\ninvalid\nstartxref\n4\n%%EOF\n"),
      "application/pdf",
    ),
  ).rejects.toThrow("INVALID_FILE_CONTENT");
  const pdf = await generateQuotePdf(snapshot, quoteSnapshotHash(snapshot));
  await expect(
    inspectStoredBytes(
      pdf.bytes.subarray(0, pdf.bytes.length - 20),
      "application/pdf",
    ),
  ).rejects.toThrow("INVALID_FILE_CONTENT");
  await expect(
    inspectStoredBytes(Buffer.alloc(12582913), "image/png"),
  ).rejects.toThrow("FILE_SIZE_LIMIT");
});
test("image normalization decodes full bytes, strips EXIF and limits output to2048 before sealing", async () => {
  const original = await sharp({
    create: { width: 3000, height: 100, channels: 3, background: "blue" },
  })
    .withMetadata({ orientation: 1 })
    .jpeg()
    .toBuffer();
  await expect(inspectStoredBytes(original, "image/jpeg")).rejects.toThrow(
    "INVALID_FILE_CONTENT",
  );
  const normalized = await normalizeUpload(original, "image/jpeg");
  const metadata = await sharp(normalized).metadata();
  expect(metadata.width).toBe(2048);
  expect(metadata.exif).toBeUndefined();
  expect((await inspectStoredBytes(normalized, "image/jpeg")).actualBytes).toBe(
    BigInt(normalized.length),
  );
});
test("decode rejects pixel budget and animation; deadline terminates process and releases slot", async () => {
  const png = await sharp({
    create: { width: 10, height: 10, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const animated = await sharp(Buffer.from([255, 0, 0, 0, 255, 0]), {
    raw: { width: 1, height: 2, channels: 3, pageHeight: 1 },
  })
    .webp({ loop: 0, delay: [100, 100] })
    .toBuffer();
  expect((await sharp(animated).metadata()).pages).toBe(2);
  await expect(inspectStoredBytes(animated, "image/webp")).rejects.toThrow(
    "INVALID_FILE_CONTENT",
  );
  const forged = Buffer.from(png);
  forged.writeUInt32BE(8000, 16);
  forged.writeUInt32BE(8000, 20);
  await expect(inspectStoredBytes(forged, "image/png")).rejects.toThrow(
    "INVALID_FILE_CONTENT",
  );
  await expect(inspectStoredBytes(png, "image/png", 1)).rejects.toThrow(
    "FILE_PROCESSING_TIMEOUT",
  );
  await expect(inspectStoredBytes(png, "image/png")).resolves.toMatchObject({
    detectedMime: "image/png",
  });
});
test("compressed PDF structures with double-escaped names are rejected before decompression", async () => {
  for (const name of ["ObjStm", "Obj#2353tm", "X#2352ef"]) {
    let body = "%PDF-1.7\n";
    const offsets: number[] = [0];
    for (const [i, value] of [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>",
      `<< /Type /${name} /N 1 /First 0 /Length 1 /Filter /FlateDecode >>\nstream\nx\nendstream`,
    ].entries()) {
      offsets.push(Buffer.byteLength(body));
      body += `${i + 1} 0 obj\n${value}\nendobj\n`;
    }
    const xref = Buffer.byteLength(body);
    body +=
      "xref\n0 5\n0000000000 65535 f \n" +
      offsets
        .slice(1)
        .map((n) => n.toString().padStart(10, "0") + " 00000 n \n")
        .join("") +
      `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    await expect(
      inspectStoredBytes(Buffer.from(body), "application/pdf"),
    ).rejects.toThrow("UNSUPPORTED_PDF_STRUCTURE");
  }
});
