import { expect, test } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  generateJobPdf,
  parseJobPdfSnapshot,
  type JobPdfSnapshot,
} from "../../src/server/files/job-pdf";
import { hashCommandRequest } from "../../src/server/access/request-hash";
const snapshot: JobPdfSnapshot = {
  templateVersion: "job-v1",
  jobId: "8f420fca-8010-49db-b67a-c456202e9183",
  jobVersion: "4",
  sourceRevision: "a".repeat(64),
  issuedAt: "2026-10-17T12:00:00Z",
  organizationName: "Serviços Apucarana",
  publicNumber: "OS-2026-TEST",
  lines: ["Instalação e revisão", "Entrega reconhecida."],
};
test("JOB_PDF retries preserve exact deterministic bytes and reject snapshot hash drift", async () => {
  const hash = hashCommandRequest(snapshot),
    first = await generateJobPdf(snapshot, hash),
    retry = await generateJobPdf(snapshot, hash);
  if (process.env.JABOTIOS_PDF_EVIDENCE === "1") {
    const dir = "docs/implementation/evidence/EXP/pdfs";
    mkdirSync(dir, { recursive: true });
    writeFileSync(dir + "/job-v1-baseline.pdf", first.bytes);
    writeFileSync(
      dir + "/job-v1-baseline.json",
      JSON.stringify(
        { snapshot, checksumSha256: first.checksumSha256.toString("hex") },
        null,
        2,
      ) + "\n",
    );
  }
  expect(first.checksumSha256.toString("hex")).toBe(
    "895093c214d70713bbdedc8685595779c07e43f9ec08e5f17d62a50487314312",
  );
  expect(first.bytes.equals(retry.bytes)).toBe(true);
  expect(first.checksumSha256.equals(retry.checksumSha256)).toBe(true);
  expect(first.bytes.subarray(0, 5).toString()).toBe("%PDF-");
  await expect(
    generateJobPdf({ ...snapshot, lines: ["Changed"] }, hash),
  ).rejects.toThrow("JOB_SNAPSHOT_HASH_MISMATCH");
});
test("two independent maximum-length visit notes remain representable within bounded snapshot", async () => {
  const large = {
    ...snapshot,
    lines: ["Resultado da visita", "a".repeat(10000), "b".repeat(10000)],
  };
  const parsed = parseJobPdfSnapshot(large);
  if (parsed.templateVersion !== "job-v1") throw Error("LEGACY_FIXTURE");
  expect(parsed.lines).toHaveLength(3);
  const result = await generateJobPdf(large, hashCommandRequest(large));
  expect(result.bytes.length).toBeLessThan(15728640);
  expect(() =>
    parseJobPdfSnapshot({
      ...snapshot,
      lines: Array.from({ length: 2001 }, () => "x"),
    }),
  ).toThrow("INVALID_JOB_PDF_SNAPSHOT");
});
