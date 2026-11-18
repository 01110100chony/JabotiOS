"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  correctionCandidatesAction,
  compensateQuantityAction,
  reviewTextileCorrectionAction,
} from "@/app/actions/textile";
import {
  quantityKindLabel,
  displayQuantity as formatQuantity,
  TextileError,
} from "./textile-controls";
type Candidate = {
  id: string;
  itemId: string;
  operationId: string;
  version: string;
  kind: string;
  quantity: string;
  unit: string;
};
export function TextileCorrections({
  slug,
  orderId,
  firstVersion,
  items,
  initialRows,
  initialOffset,
  highlightedRow,
}: {
  slug: string;
  orderId: string;
  firstVersion: string;
  items: { id: string; description: string }[];
  initialRows: Candidate[];
  initialOffset: number;
  highlightedRow?: Candidate | undefined;
}) {
  const router = useRouter(),
    [rows, setRows] = useState(initialRows),
    [offset, setOffset] = useState(initialOffset),
    [selected, setSelected] = useState<Candidate[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string>(),
    [operationId, setOperationId] = useState(""),
    [scopeVersion, setScopeVersion] = useState(firstVersion);
  const [refreshing, startRefresh] = useTransition();
  const [uncertain, setUncertain] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const errorFeedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error || uncertain) errorFeedback.current?.focus();
  }, [error, uncertain]);
  const pendingPayload = useRef<FormData | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewed, setReviewed] = useState<Candidate[] | null>(null);
  const [reviewedScope, setReviewedScope] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const correctionForm = useRef<HTMLFormElement>(null);
  const blocked = busy || refreshing || uncertain || reviewing;
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!selected.length) {
      setRows(initialRows);
      setOffset(initialOffset);
      setScopeVersion(firstVersion);
    }
  }, [initialRows, initialOffset, firstVersion, selected.length]);
  function identity(id: string) {
    const f = new FormData();
    f.set("slug", slug);
    f.set("orderId", orderId);
    f.set("clientOperationId", id);
    return f;
  }
  async function page(next: number) {
    setBusy(true);
    setError(undefined);
    try {
      const f = identity(crypto.randomUUID());
      f.set("offset", String(next));
      const r = await correctionCandidatesAction(f);
      if (r.ok) {
        setRows(r.rows);
        setOffset(next);
      } else setError(r.error);
    } catch {
      setError("COMMAND_FAILED");
    } finally {
      setBusy(false);
    }
  }
  function select(row: Candidate) {
    setConfirmed(false);
    setReviewed(null);
    setReviewConfirmed(false);
    if (selected.length >= 100) {
      setError("CORRECTION_BATCH_LIMIT");
      return;
    }
    if (
      selected.some(
        (e) => e.operationId === row.operationId && e.version !== row.version,
      )
    ) {
      setError("STALE_VERSION");
      return;
    }
    if (!selected.length) {
      setOperationId(crypto.randomUUID());
      setScopeVersion(firstVersion);
    }
    setSelected([...selected, row]);
  }
  async function reviewSelection() {
    if (blocked || !selected.length) return;
    setReviewing(true);
    setReviewError("");
    setReviewed(null);
    try {
      const form = identity(crypto.randomUUID());
      form.set(
        "selectedEventIds",
        JSON.stringify(selected.map((row) => row.id)),
      );
      const result = await reviewTextileCorrectionAction(form);
      if (!result.ok) {
        setReviewError(
          "Não foi possível consultar os registros atuais no seu acesso. Seu preenchimento foi preservado.",
        );
        return;
      }
      if (
        selected.some((old) => !result.rows.some((row) => row.id === old.id))
      ) {
        setReviewError(
          "Um registro selecionado não está disponível para revisão. Confira a origem e a sua autorização.",
        );
        return;
      }
      setReviewed(result.rows);
      setReviewedScope(result.firstVersion);
    } catch {
      setReviewError(
        "Não foi possível carregar os fatos atuais. Seu preenchimento foi preservado.",
      );
    } finally {
      setReviewing(false);
    }
  }
  function useReviewed() {
    if (!reviewed || blocked) return;
    const next: Candidate[] = [];
    for (const old of selected) {
      const current = reviewed.find((row) => row.id === old.id);
      if (!current || /^0(?:\.0+)?$/u.test(current.quantity)) {
        setReviewError(
          "Há um registro sem saldo corrigível. Confira-o e remova-o da seleção antes de continuar.",
        );
        return;
      }
      next.push(current);
    }
    // A confirmed conflict wrote no receipt. Explicit review starts a new request;
    // uncertain results keep the original frozen payload and cannot use this path.
    pendingPayload.current = null;
    setSelected(next);
    setScopeVersion(reviewedScope);
    setOperationId(crypto.randomUUID());
    setReviewed(null);
    setReviewError("");
    setError(undefined);
    setReviewConfirmed(true);
  }

  async function submit(form: FormData) {
    if (busy || refreshing) return;
    setConfirmed(false);
    setBusy(true);
    setError(undefined);
    try {
      const payload = pendingPayload.current ?? form;
      pendingPayload.current = payload;
      const r = await compensateQuantityAction(payload);
      pendingPayload.current = null;
      setUncertain(false);
      if (r.ok) {
        setConfirmed(true);
        correctionForm.current?.reset();
        setReviewed(null);
        setReviewConfirmed(false);
        setSelected([]);
        setOperationId("");
        if (disclosure.current) disclosure.current.open = false;
        startRefresh(() => router.refresh());
      } else setError(r.error);
    } catch {
      setUncertain(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {confirmed ? (
        <p role="status" className="success-message">
          Correção registrada. Os originais foram preservados.
        </p>
      ) : null}
      <details ref={disclosure} id="quantity-corrections">
        <summary>Corrigir erros de registro</summary>
        <p>
          Selecione os fatos e as dependências na mesma correção. A seleção
          permanece ao mudar a página abaixo. Os originais ficam preservados.
          Correção de entrega exige evidência do erro de registro e não registra
          devolução física.
        </p>
        <div ref={errorFeedback} tabIndex={-1}>
          <TextileError code={error} />
          {uncertain ? (
            <p role="alert">
              Não foi possível confirmar o resultado. Confira o histórico e
              repita esta mesma operação.
            </p>
          ) : null}
        </div>
        {refreshing ? <p role="status">Atualizando fatos da ordem…</p> : null}
        <ol className="quote-items">
          {(highlightedRow
            ? [
                highlightedRow,
                ...rows.filter((row) => row.id !== highlightedRow.id),
              ]
            : rows
          )
            .filter(
              (e) =>
                e.kind !== "COMPENSATION" && !/^0(?:\.0+)?$/u.test(e.quantity),
            )
            .map((e) => (
              <li key={e.id}>
                {quantityKindLabel(e.kind)} · {formatQuantity(e.quantity)}{" "}
                {e.unit} · {items.find((i) => i.id === e.itemId)?.description}
                <button
                  type="button"
                  disabled={blocked || selected.some((s) => s.id === e.id)}
                  onClick={() => select(e)}
                >
                  Adicionar à correção
                </button>
              </li>
            ))}
        </ol>
        <nav aria-label="Páginas de fatos para correção">
          <button type="button" disabled={blocked} onClick={() => page(offset)}>
            Atualizar lista de fatos
          </button>
          <button
            type="button"
            disabled={blocked || offset === 0}
            onClick={() => page(Math.max(0, offset - 100))}
          >
            Fatos anteriores
          </button>
          <button
            type="button"
            disabled={blocked || rows.length < 100}
            onClick={() => page(offset + 100)}
          >
            Mais fatos
          </button>
        </nav>
        {error === "STALE_VERSION" && !uncertain ? (
          <div className="correction-review">
            <p>
              Confira os saldos atuais antes de preparar uma nova tentativa. Os
              campos preenchidos permanecem disponíveis.
            </p>
            <button
              type="button"
              disabled={blocked || !selected.length}
              onClick={() => void reviewSelection()}
            >
              Revisar fatos atualizados
            </button>
            {reviewing ? (
              <p role="status">Consultando os registros atuais…</p>
            ) : null}
            {reviewError ? <p role="alert">{reviewError}</p> : null}
            {reviewed ? (
              <>
                <ul>
                  {reviewed.map((row) => (
                    <li key={row.id}>
                      {quantityKindLabel(row.kind)} · saldo corrigível atual:{" "}
                      {formatQuantity(row.quantity)} {row.unit}
                    </li>
                  ))}
                </ul>
                <button type="button" disabled={blocked} onClick={useReviewed}>
                  Usar dados revisados nesta correção
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        {reviewConfirmed ? (
          <p role="status">
            Dados revisados. Confira os campos e envie a nova operação quando
            estiver pronto.
          </p>
        ) : null}
        <form
          ref={correctionForm}
          hidden={!selected.length}
          aria-label="Correção dos registros"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
          className="stack-form"
        >
          <fieldset
            className="command-fields"
            disabled={blocked || !selected.length}
          >
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="orderId" value={orderId} />
            <input type="hidden" name="clientOperationId" value={operationId} />
            <input type="hidden" name="scopeVersion" value={scopeVersion} />
            {[
              ...new Map(
                selected.map((e) => [e.operationId, e.version]),
              ).entries(),
            ].map(([id, v]) => (
              <input key={id} type="hidden" name={`version-${id}`} value={v} />
            ))}
            {selected.map((e) => (
              <fieldset key={e.id}>
                <legend>
                  {quantityKindLabel(e.kind)} ·{" "}
                  {items.find((i) => i.id === e.itemId)?.description} · saldo{" "}
                  {formatQuantity(e.quantity)} {e.unit}
                </legend>
                <label htmlFor={`correction-${e.id}`}>
                  Quantidade a compensar
                </label>
                <input
                  id={`correction-${e.id}`}
                  name={`correction-${e.id}`}
                  required
                  inputMode="decimal"
                />
                <label htmlFor={`replacement-${e.id}`}>
                  Classificação correta, quando necessária
                </label>
                <select id={`replacement-${e.id}`} name={`replacement-${e.id}`}>
                  <option value="">Sem novo apontamento</option>
                  {[
                    "GOOD",
                    "LOSS",
                    "REWORK_OPEN",
                    "REWORK_PASS",
                    "REWORK_RESOLVE",
                    "FINAL_LOSS",
                    ...(e.kind === "DELIVERY" ? ["DELIVERY"] : []),
                    ...(e.kind === "SCOPE_REDUCTION"
                      ? ["SCOPE_REDUCTION"]
                      : []),
                  ].map((k) => (
                    <option key={k} value={k}>
                      {quantityKindLabel(k)}
                    </option>
                  ))}
                </select>
                <label htmlFor={`replacementQuantity-${e.id}`}>
                  Quantidade da classificação correta
                </label>
                <input
                  id={`replacementQuantity-${e.id}`}
                  name={`replacementQuantity-${e.id}`}
                  inputMode="decimal"
                />
                <label htmlFor={`scope-${e.id}`}>
                  Redução de escopo explicitamente acordada nesta correção, se
                  houver
                </label>
                <input
                  id={`scope-${e.id}`}
                  name={`scope-${e.id}`}
                  inputMode="decimal"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setSelected(selected.filter((s) => s.id !== e.id))
                  }
                >
                  Remover da correção
                </button>
              </fieldset>
            ))}
            <label htmlFor="correction-reason">Motivo da correção</label>
            <textarea
              id="correction-reason"
              name="reason"
              required
              maxLength={400}
            />
            <label htmlFor="delivery-correction-evidence">
              Evidência do erro de registro de entrega, se aplicável
            </label>
            <textarea
              id="delivery-correction-evidence"
              name="deliveryCorrectionEvidence"
              required={selected.some((e) => e.kind === "DELIVERY")}
              maxLength={400}
            />
            <button disabled={blocked}>Aplicar correções selecionadas</button>
          </fieldset>
          {uncertain ? (
            <button disabled={busy || refreshing}>
              Repetir mesma operação
            </button>
          ) : null}
        </form>
        {!selected.length ? <p>Nenhum fato selecionado.</p> : null}
      </details>
    </>
  );
}
