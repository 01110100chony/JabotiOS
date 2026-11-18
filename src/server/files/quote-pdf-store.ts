import "server-only";
import { createHash } from "node:crypto";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { StorageLocation } from "./storage-provider";
export type QuotePdfObject = StorageLocation & {
  id: string;
  organization_id: string;
  declared_mime: "application/pdf";
  intended_use: "QUOTE_PDF";
  visibility: "PRESENTED_QUOTE";
  status: "PENDING" | "READY";
  expires_at: Date;
  version: string;
  checksum_sha256: Buffer | null;
};
export interface QuotePdfStore {
  put(
    object: QuotePdfObject,
    bytes: Buffer,
    hash: Buffer,
    signal: AbortSignal,
  ): Promise<void>;
}
export type JobPdfObject = Omit<
  QuotePdfObject,
  "intended_use" | "visibility"
> & {
  intended_use: "JOB_PDF";
  visibility: "ASSIGNED_OPERATIONAL";
};
export interface JobPdfStore {
  put(
    object: JobPdfObject,
    bytes: Buffer,
    hash: Buffer,
    signal: AbortSignal,
  ): Promise<void>;
}
export function configuredJobPdfStore(): JobPdfStore {
  const url = process.env.SUPABASE_URL,
    key = process.env.STORAGE_ADMIN_KEY;
  if (!url || !key) throw Error("STORAGE_CONFIGURATION_MISSING");
  return createGeneratedPdfStore({ url, key }, "JOB_PDF");
}
export function configuredQuotePdfStore(): QuotePdfStore {
  const url = process.env.SUPABASE_URL,
    key = process.env.STORAGE_ADMIN_KEY;
  if (!url || !key) throw Error("STORAGE_CONFIGURATION_MISSING");
  return createQuotePdfStore({ url, key });
}
export function createQuotePdfStore(config: {
  url: string;
  key: string;
}): QuotePdfStore {
  return createGeneratedPdfStore(config, "QUOTE_PDF");
}
export function createJobPdfStore(config: {
  url: string;
  key: string;
}): JobPdfStore {
  return createGeneratedPdfStore(config, "JOB_PDF");
}
function createGeneratedPdfStore(
  config: { url: string; key: string },
  use: "QUOTE_PDF" | "JOB_PDF",
) {
  const base = new URL(config.url);
  if (
    base.protocol !== "https:" &&
    !(
      base.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(base.hostname)
    )
  )
    throw Error("STORAGE_CONFIGURATION_INVALID");
  // Bound each administrative byte operation and never forward credentials across redirects.
  async function request(
    path: string,
    method: "GET" | "POST",
    limit: number,
    signal: AbortSignal,
    body?: Buffer,
  ): Promise<{ status: number; bytes: Buffer }> {
    return new Promise((resolve, reject) => {
      const call = base.protocol === "https:" ? httpsRequest : httpRequest;
      const req = call(
        new URL(path, base),
        {
          method,
          agent: false,
          minVersion: "TLSv1.2",
          headers: {
            apikey: config.key,
            Authorization: `Bearer ${config.key}`,
            ...(body
              ? {
                  "Content-Type": "application/pdf",
                  "Content-Length": String(body.length),
                  "x-upsert": "false",
                }
              : {}),
          },
          signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        },
        (res) => {
          const chunks: Buffer[] = [];
          let length = 0;
          res.on("data", (chunk: Buffer) => {
            length += chunk.length;
            if (length > limit) {
              res.destroy();
              req.destroy();
              reject(Error("FILE_SIZE_LIMIT"));
            } else chunks.push(chunk);
          });
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              bytes: Buffer.concat(chunks),
            }),
          );
          res.on("error", () => reject(Error("PDF_STORAGE_READ_FAILED")));
        },
      );
      req.on("error", () =>
        reject(
          Error(
            method === "POST"
              ? "PDF_STORAGE_WRITE_FAILED"
              : "PDF_STORAGE_READ_FAILED",
          ),
        ),
      );
      req.end(body);
    });
  }
  return {
    async put(
      o: QuotePdfObject | JobPdfObject,
      bytes: Buffer,
      hash: Buffer,
      signal: AbortSignal,
    ) {
      if (
        o.provider_key !== "SUPABASE" ||
        o.bucket !== "jabotios-private" ||
        o.object_key !== `${o.organization_id}/${o.id}` ||
        o.declared_mime !== "application/pdf" ||
        o.intended_use !== use ||
        o.visibility !==
          (use === "QUOTE_PDF" ? "PRESENTED_QUOTE" : "ASSIGNED_OPERATIONAL") ||
        BigInt(o.reserved_bytes) < BigInt(bytes.length) ||
        !createHash("sha256").update(bytes).digest().equals(hash)
      )
        throw Error("INVALID_PDF_STORAGE_TARGET");
      const limit = Number(o.reserved_bytes);
      if (!Number.isSafeInteger(limit) || limit <= 0 || limit > 15728640)
        throw Error("INVALID_PDF_STORAGE_TARGET");
      async function existing() {
        const r = await request(
          `/storage/v1/object/authenticated/${o.bucket}/${o.object_key}`,
          "GET",
          limit,
          signal,
        );
        if (r.status === 400 || r.status === 404) return false;
        if (r.status !== 200) throw Error("STORAGE_INSPECTION_FAILED");
        if (
          r.bytes.length !== bytes.length ||
          !createHash("sha256").update(r.bytes).digest().equals(hash)
        )
          throw Error("PDF_STORAGE_HASH_MISMATCH");
        return true;
      }
      if (await existing()) return;
      if (o.status !== "PENDING" || o.expires_at.getTime() <= Date.now())
        throw Error("INVALID_OBJECT_RESERVATION");
      const r = await request(
        `/storage/v1/object/${o.bucket}/${o.object_key}`,
        "POST",
        16384,
        signal,
        bytes,
      );
      if (r.status < 200 || r.status >= 300) {
        if (await existing()) return;
        throw Error("STORAGE_UPLOAD_FAILED");
      }
      if (!(await existing())) throw Error("STORAGE_INSPECTION_FAILED");
    },
  };
}
