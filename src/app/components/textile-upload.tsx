"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  reserveTextileUploadAction,
  finalizeTextileUploadAction,
  rejectTextileUploadAction,
} from "@/app/actions/textile";
async function normalizedEvidence(file: File): Promise<Blob> {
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
          blob ? resolve(blob) : reject(Error("IMAGE_PROCESSOR_UNAVAILABLE")),
        file.type,
        0.9,
      ),
    );
  } finally {
    bitmap.close();
  }
}
export function TextileUpload({
  slug,
  orderId,
  version,
  operations,
  orderScope,
}: {
  slug: string;
  orderId: string;
  version: string;
  operations: { id: string; label: string }[];
  orderScope: boolean;
}) {
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [pending, setPending] = useState<{
      id: string;
      version: string;
      finalizeId: string;
      rejectId: string;
    } | null>(null);
  const base = (operationId: string) => {
    const f = new FormData();
    f.set("slug", slug);
    f.set("orderId", orderId);
    f.set("clientOperationId", operationId);
    return f;
  };
  async function finalize(p: NonNullable<typeof pending>) {
    const f = base(p.finalizeId);
    f.set("objectId", p.id);
    f.set("expectedVersion", p.version);
    const result = await finalizeTextileUploadAction(f);
    if (!result.ok) {
      setMessage(
        `Não foi possível confirmar o arquivo (${result.error}). Tente confirmar novamente ou descarte a reserva.`,
      );
      return;
    }
    setPending(null);
    setMessage("Evidência pronta.");
    router.refresh();
  }
  async function send(form: FormData) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const file = form.get("file");
      if (
        !(file instanceof File) ||
        !file.size ||
        !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(
          file.type,
        ) ||
        file.size > (file.type === "application/pdf" ? 15728640 : 12582912)
      ) {
        setMessage("Escolha JPEG, PNG ou WebP até12 MiB, ou PDF até15 MiB.");
        return;
      }
      const bytes = await normalizedEvidence(file);
      if (
        bytes.size > (bytes.type === "application/pdf" ? 15728640 : 12582912)
      ) {
        setMessage("O arquivo normalizado excede o limite de envio.");
        return;
      }
      const f = base(crypto.randomUUID());
      f.set("mime", bytes.type);
      f.set("bytes", String(bytes.size));
      f.set("expectedVersion", version);
      f.set("operationId", String(form.get("operationId") ?? ""));
      f.set("purpose", String(form.get("purpose") ?? "EVIDENCE"));
      const reserved = await reserveTextileUploadAction(f);
      if (!reserved.ok) {
        setMessage(`Reserva não criada (${reserved.error}).`);
        return;
      }
      const p = {
        id: reserved.objectId,
        version: reserved.version,
        finalizeId: crypto.randomUUID(),
        rejectId: crypto.randomUUID(),
      };
      setPending(p);
      // Only bytes use Storage directly, with this actual user's JWT. Domain data stays in BFF.
      try {
        await fetch(reserved.url, {
          method: "POST",
          headers: {
            apikey: reserved.key,
            Authorization: `Bearer ${reserved.accessToken}`,
            "Content-Type": bytes.type,
            "x-upsert": "false",
          },
          body: bytes,
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        /* Unknown byte result: inspect exact reservation through the BFF before any retry. */
      }
      await finalize(p);
    } catch {
      setMessage(
        "Não foi possível concluir o envio. Atualize a página e tente novamente.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <p>
        JPEG, PNG ou WebP até 12 MiB e 40 megapixels; PDF até 15 MiB. Fotos são
        reduzidas para até 2048 px e têm metadados removidos. O arquivo passa
        por validação antes de ficar disponível.
      </p>
      {pending ? (
        <div className="inline-form">
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await finalize(pending);
              } finally {
                setBusy(false);
              }
            }}
          >
            Confirmar envio novamente
          </button>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const f = base(pending.rejectId);
                f.set("objectId", pending.id);
                f.set("expectedVersion", pending.version);
                const r = await rejectTextileUploadAction(f);
                if (r.ok) {
                  setPending(null);
                  setMessage("Reserva descartada.");
                  router.refresh();
                } else setMessage(`Reserva não descartada (${r.error}).`);
              } finally {
                setBusy(false);
              }
            }}
          >
            Descartar reserva
          </button>
        </div>
      ) : (
        <form action={send} className="stack-form">
          <label htmlFor="evidence-scope">Vincular evidência</label>
          <select id="evidence-scope" name="operationId">
            {orderScope ? <option value="">Ordem inteira</option> : null}
            {operations.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
          <label htmlFor="textile-purpose">Finalidade</label>
          <select id="textile-purpose" name="purpose">
            <option value="EVIDENCE">Evidência</option>
            <option value="REFERENCE">Referência</option>
          </select>
          <label htmlFor="evidence-file">Arquivo</label>
          <input
            id="evidence-file"
            name="file"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            required
            disabled={busy}
          />
          <button disabled={busy}>Enviar evidência</button>
        </form>
      )}
      {message ? <p role="status">{message}</p> : null}
    </div>
  );
}
