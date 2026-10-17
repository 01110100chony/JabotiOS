import { expect, test } from "vitest";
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
  expect(parseJobPdfSnapshot(large).lines).toHaveLength(3);
  const result = await generateJobPdf(large, hashCommandRequest(large));
  expect(result.bytes.length).toBeLessThan(15728640);
  expect(() =>
    parseJobPdfSnapshot({
      ...snapshot,
      lines: Array.from({ length: 2001 }, () => "x"),
    }),
  ).toThrow("INVALID_JOB_PDF_SNAPSHOT");
});
