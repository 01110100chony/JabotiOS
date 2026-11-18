import Link from "next/link";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  financeQuery,
  type FinanceQuery,
} from "@/server/finance/receivable-queries";
import {
  effectiveReversals,
  restorations,
  reversalAllocationEffects,
} from "@/server/finance/payment-effect-queries";
import { allocationOrigins } from "@/server/finance/corrections";
import { formatMoneyMinor } from "@/server/finance/money";
import {
  PaymentReversalForm,
  PaymentRestorationForm,
} from "./payment-effect-forms";
const kinds: Record<string, string> = {
  REFUND: "Devolução",
  CHARGEBACK: "Chargeback",
  PRINCIPAL_REVERSAL: "Reversão de principal",
};
export async function PaymentEffectsPanel({
  pool,
  q,
  slug,
  paymentId,
  base,
  offset,
  restorationOffset,
  invalidated,
  effectsReversalId,
  effectsOffset,
}: {
  pool: Pool;
  q: FinanceQuery;
  slug: string;
  paymentId: string;
  base: string;
  offset: number;
  restorationOffset: number;
  invalidated: boolean;
  effectsReversalId?: string;
  effectsOffset: number;
}) {
  const [reversals, restored, origins] = await Promise.all([
    effectiveReversals(pool, { ...q, paymentId, offset }),
    restorations(pool, { ...q, paymentId, offset: restorationOffset }),
    financeQuery(pool, q, "AllocationRemainingAmount", (c) =>
      allocationOrigins(c, paymentId),
    ),
  ]);
  const selected =
    reversals.find((r) => r.id === effectsReversalId)?.id ?? reversals[0]?.id;
  const effects = selected
    ? await reversalAllocationEffects(pool, {
        ...q,
        reversalId: selected,
        offset: effectsOffset,
      })
    : [];
  return (
    <section className="workspace-card payment-effects">
      <h2>Reversões e restaurações</h2>
      <p className="supporting-copy">
        Registre efeitos já efetivados. Este registro não solicita devolução ao
        provedor. A restauração recompõe o saldo livre; alocar novamente é uma
        ação separada.
      </p>
      {!invalidated ? (
        <details>
          <summary>Registrar efeito já confirmado</summary>
          <PaymentReversalForm
            slug={slug}
            paymentId={paymentId}
            operationId={randomUUID()}
            allocations={origins
              .filter((a) => BigInt(a.remaining_minor) > 0n)
              .map((a) => ({
                id: a.id,
                label: `${a.public_number} · ${a.description} · R$ ${formatMoneyMinor(a.remaining_minor)}`,
              }))}
          />
        </details>
      ) : null}
      <h3>Reversões efetivas</h3>
      {!reversals.length ? (
        <p className="history-empty">Nenhuma reversão neste recorte.</p>
      ) : null}
      <ol>
        {reversals.map((r) => (
          <li key={r.id}>
            {kinds[r.kind]} · R$ {formatMoneyMinor(r.amount_minor)} ·{" "}
            {r.effective_at}
            <p>
              Restaurável: R$ {formatMoneyMinor(r.restorable_minor)} ·{" "}
              {r.evidence_reference}
            </p>
            <Link
              href={`${base}?reversalOffset=${offset}&effectsReversalId=${r.id}`}
            >
              Ver alocações retiradas
            </Link>
          </li>
        ))}
      </ol>
      {selected ? (
        <details>
          <summary>Alocações retiradas da reversão selecionada</summary>
          <ol>
            {effects.map((e) => (
              <li key={e.id}>
                <Link href={`/o/${slug}/receivables/${e.receivable_id}`}>
                  {origins.find((a) => a.id === e.allocation_id)?.description ??
                    "Obrigação"}
                </Link>{" "}
                · R$ {formatMoneyMinor(e.amount_minor)}
              </li>
            ))}
          </ol>
          {effectsOffset > 0 ? (
            <Link
              href={`${base}?reversalOffset=${offset}&effectsReversalId=${selected}&effectsOffset=${Math.max(0, effectsOffset - 50)}`}
            >
              Retiradas anteriores
            </Link>
          ) : null}
          {effects.length === 50 ? (
            <Link
              href={`${base}?reversalOffset=${offset}&effectsReversalId=${selected}&effectsOffset=${effectsOffset + 50}`}
            >
              Mais retiradas
            </Link>
          ) : null}
        </details>
      ) : null}
      {offset > 0 ? (
        <Link href={`${base}?reversalOffset=${Math.max(0, offset - 50)}`}>
          Reversões anteriores
        </Link>
      ) : null}
      {reversals.length === 50 ? (
        <Link href={`${base}?reversalOffset=${offset + 50}`}>
          Mais reversões
        </Link>
      ) : null}
      {!invalidated &&
      reversals.some((r) => BigInt(r.restorable_minor) > 0n) ? (
        <details>
          <summary>Registrar principal restaurado</summary>
          <PaymentRestorationForm
            slug={slug}
            paymentId={paymentId}
            operationId={randomUUID()}
            reversals={reversals
              .filter((r) => BigInt(r.restorable_minor) > 0n)
              .map((r) => ({
                id: r.id,
                label: `${kinds[r.kind]} · R$ ${formatMoneyMinor(r.restorable_minor)} · ${r.effective_at}`,
              }))}
          />
        </details>
      ) : null}
      <h3>Restaurações</h3>
      {!restored.length ? (
        <p className="history-empty">Nenhuma restauração neste recorte.</p>
      ) : null}
      <ol>
        {restored.map((r) => (
          <li key={r.id}>
            R$ {formatMoneyMinor(r.amount_minor)} · {r.effective_at} ·{" "}
            {r.evidence_reference}
            <p>
              Origem: {kinds[r.reversal_kind]} de {r.reversal_effective_at}
            </p>
          </li>
        ))}
      </ol>
      {restorationOffset > 0 ? (
        <Link
          href={`${base}?restorationOffset=${Math.max(0, restorationOffset - 50)}`}
        >
          Restaurações anteriores
        </Link>
      ) : null}
      {restored.length === 50 ? (
        <Link href={`${base}?restorationOffset=${restorationOffset + 50}`}>
          Mais restaurações
        </Link>
      ) : null}
    </section>
  );
}
