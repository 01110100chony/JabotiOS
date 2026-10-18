"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  reservePaymentUploadAction,
  finalizePaymentUploadAction,
  rejectPaymentUploadAction,
} from "@/app/actions/payments";
import { PaymentError } from "./payment-forms";
type Reservation = Extract<
  Awaited<ReturnType<typeof reservePaymentUploadAction>>,
  { ok: true }
>;
async function normalizedReceipt(file: File): Promise<Blob> {
  if (
    !file.size ||
    !["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(
      file.type,
    ) ||
    file.size > (file.type === "application/pdf" ? 15728640 : 12582912)
  )
    throw Error("FILE_SIZE_LIMIT");
  if (file.type === "application/pdf") return file;
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    if (bitmap.width * bitmap.height > 40000000)
      throw Error("IMAGE_PIXEL_LIMIT");
    const factor = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height)),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * factor));
    canvas.height = Math.max(1, Math.round(bitmap.height * factor));
    const context = canvas.getContext("2d");
    if (!context) throw Error("IMAGE_PROCESSOR_UNAVAILABLE");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob && blob.size <= 12582912
            ? resolve(blob)
            : reject(
                Error(blob ? "FILE_SIZE_LIMIT" : "IMAGE_PROCESSOR_UNAVAILABLE"),
              ),
        "image/png",
      ),
    );
  } finally {
    bitmap.close();
  }
}
export function PaymentUpload({
  slug,
  paymentId,
  initialOperations,
  replacementOfId,
}: {
  slug: string;
  paymentId: string;
  initialOperations: { reserve: string; finalize: string; reject: string };
  replacementOfId?: string;
}) {
  const [operations, setOperations] = useState(initialOperations),
    [reservation, setReservation] = useState<Reservation | null>(null),
    [file, setFile] = useState<File | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false),
    input = useRef<HTMLInputElement>(null),
    normalized = useRef<Blob | null>(null),
    router = useRouter();
  function data(operation: string) {
    const f = new FormData();
    f.set("slug", slug);
    f.set("paymentId", paymentId);
    f.set("clientOperationId", operation);
    return f;
  }
  async function upload() {
    if (!file || pending) return;
    setPending(true);
    setError("");
    setDone(false);
    try {
      const bytes = normalized.current ?? (await normalizedReceipt(file));
      normalized.current = bytes;
      let current = reservation;
      if (!current) {
        const f = data(operations.reserve);
        f.set("mime", bytes.type);
        f.set("bytes", String(bytes.size));
        if (replacementOfId) f.set("replacementOfId", replacementOfId);
        const r = await reservePaymentUploadAction(f);
        if (!r.ok) {
          setError(r.error);
          return;
        }
        current = r;
        setReservation(r);
      }
      const response = await fetch(current.url, {
        method: "POST",
        headers: {
          apikey: current.key,
          Authorization: `Bearer ${current.accessToken}`,
          "Content-Type": bytes.type,
          "x-upsert": "false",
        },
        body: bytes,
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok && response.status !== 409 && response.status !== 400)
        throw Error("STORAGE_UPLOAD_FAILED");
      const f = data(operations.finalize);
      f.set("objectId", current.objectId);
      f.set("expectedVersion", current.version);
      const r = await finalizePaymentUploadAction(f);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setDone(true);
      setReservation(null);
      setFile(null);
      normalized.current = null;
      if (input.current) input.current.value = "";
      setOperations({
        reserve: crypto.randomUUID(),
        finalize: crypto.randomUUID(),
        reject: crypto.randomUUID(),
      });
      router.refresh();
    } catch (e) {
      setError(
        e instanceof Error &&
          [
            "FILE_SIZE_LIMIT",
            "IMAGE_PIXEL_LIMIT",
            "IMAGE_PROCESSOR_UNAVAILABLE",
          ].includes(e.message)
          ? e.message
          : "STORAGE_UPLOAD_FAILED",
      );
    } finally {
      setPending(false);
    }
  }
  async function cancel() {
    if (!reservation || pending) return;
    setPending(true);
    try {
      const f = data(operations.reject);
      f.set("objectId", reservation.objectId);
      f.set("expectedVersion", reservation.version);
      const r = await rejectPaymentUploadAction(f);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setReservation(null);
      setFile(null);
      normalized.current = null;
      if (input.current) input.current.value = "";
      setOperations({
        reserve: crypto.randomUUID(),
        finalize: crypto.randomUUID(),
        reject: crypto.randomUUID(),
      });
      setError("");
      router.refresh();
    } catch {
      setError("COMMAND_FAILED");
    } finally {
      setPending(false);
    }
  }
  return (
    <div>
      <PaymentError code={error} />
      {done ? <p role="status">Comprovante disponível.</p> : null}
      <label>
        Comprovante privado
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          disabled={pending || reservation !== null}
          onChange={(e) => {
            normalized.current = null;
            setFile(e.target.files?.[0] ?? null);
          }}
        />
      </label>
      <p>
        Somente proprietários e gestores podem acessar. Imagens até 12 MiB; PDF
        até 15 MiB.
      </p>
      <button type="button" onClick={upload} disabled={!file || pending}>
        {pending
          ? "Enviando…"
          : reservation
            ? "Retomar envio do comprovante"
            : "Enviar comprovante"}
      </button>
      {reservation ? (
        <button type="button" onClick={cancel} disabled={pending}>
          Descartar reserva
        </button>
      ) : null}
    </div>
  );
}
export function PendingPaymentReceipt({
  slug,
  paymentId,
  objectId,
  version,
  initialOperations,
}: {
  slug: string;
  paymentId: string;
  objectId: string;
  version: string;
  initialOperations: { finalize: string; reject: string };
}) {
  const [operations] = useState(initialOperations),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    router = useRouter();
  async function run(kind: "finalize" | "reject") {
    if (busy) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.set("slug", slug);
    form.set("paymentId", paymentId);
    form.set("objectId", objectId);
    form.set("expectedVersion", version);
    form.set("clientOperationId", operations[kind]);
    try {
      const result = await (kind === "finalize"
        ? finalizePaymentUploadAction(form)
        : rejectPaymentUploadAction(form));
      if (!result.ok) setError(result.error);
      router.refresh();
    } catch {
      setError("COMMAND_FAILED");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <p>Envio pendente</p>
      <PaymentError code={error} />
      <button type="button" disabled={busy} onClick={() => run("finalize")}>
        Verificar arquivo enviado
      </button>
      <button type="button" disabled={busy} onClick={() => run("reject")}>
        Descartar reserva pendente
      </button>
    </div>
  );
}
