import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { FileMime } from "./file-inspection";
export type StorageLocation = Readonly<{
  provider_key: "SUPABASE";
  bucket: "jabotios-private";
  object_key: string;
  reserved_bytes: string;
}>;
export interface StorageProvider {
  upload(
    location: StorageLocation,
    bytes: Buffer,
    mime: FileMime,
    userAccessToken: string,
  ): Promise<void>;
  inspectBytes(location: StorageLocation): Promise<Buffer>;
  signDownload(location: StorageLocation): Promise<string>;
}
// Location is resolved under domain RLS before each call. This adapter is server-only;
// no HTTP route accepts bucket/key or an administrative operation from the caller.
export function supabaseStorageProvider(configuration: {
  url: string;
  publishableKey: string;
  inspectionKey: string;
}): StorageProvider {
  const url = new URL(configuration.url);
  if (
    url.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(url.hostname)
  )
    throw Error("STORAGE_CONFIGURATION_INVALID");
  const admin = createClient(url.origin, configuration.inspectionKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(10000) }),
    },
  });
  function check(l: StorageLocation) {
    if (
      l.provider_key !== "SUPABASE" ||
      l.bucket !== "jabotios-private" ||
      !/^[-0-9a-f]+\/[-0-9a-f]+$/u.test(l.object_key) ||
      BigInt(l.reserved_bytes) <= 0n ||
      BigInt(l.reserved_bytes) > 15728640n
    )
      throw Error("INVALID_STORAGE_LOCATION");
  }
  return {
    async upload(l, bytes, mime, userAccessToken) {
      check(l);
      if (BigInt(bytes.length) > BigInt(l.reserved_bytes))
        throw Error("FILE_SIZE_LIMIT");
      const user = createClient(url.origin, configuration.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          headers: { Authorization: `Bearer ${userAccessToken}` },
          fetch: (input, init) =>
            fetch(input, { ...init, signal: AbortSignal.timeout(10000) }),
        },
      });
      const r = await user.storage
        .from(l.bucket)
        .upload(l.object_key, bytes, { contentType: mime, upsert: false });
      if (r.error) throw Error("STORAGE_UPLOAD_FAILED");
    },
    async inspectBytes(l) {
      check(l);
      const endpoint = new URL(
        `/storage/v1/object/authenticated/${l.bucket}/${l.object_key}`,
        url.origin,
      );
      const response = await fetch(endpoint, {
        headers: {
          apikey: configuration.inspectionKey,
          Authorization: `Bearer ${configuration.inspectionKey}`,
        },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      });
      if (!response.ok || !response.body)
        throw Error("STORAGE_INSPECTION_FAILED");
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (BigInt(size) > BigInt(l.reserved_bytes)) {
            await reader.cancel();
            throw Error("FILE_SIZE_LIMIT");
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      return Buffer.concat(chunks);
    },
    async signDownload(l) {
      check(l);
      const r = await admin.storage
        .from(l.bucket)
        .createSignedUrl(l.object_key, 120, { download: true });
      if (r.error || !r.data) throw Error("STORAGE_SIGNING_FAILED");
      return r.data.signedUrl;
    },
  };
}
