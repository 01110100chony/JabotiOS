import { runtimePool } from "./outbox";
import { financeFixture, financeIdentity, manualObligation } from "./finance";
import { issueReceivable } from "../../src/server/finance/receivables";
import {
  recordManualPayment,
  type AllocationRequest,
} from "../../src/server/finance/payments";
import { paymentBalance } from "../../src/server/finance/payment-queries";
import { receivableBalance } from "../../src/server/finance/receivable-queries";
export const correctionPool = () => runtimePool("user", 8);
export type FinanceFixture = Awaited<ReturnType<typeof financeFixture>>;
export { financeFixture, financeIdentity };
export const obligation = async (
  p: ReturnType<typeof correctionPool>,
  f: FinanceFixture,
  amount = "10000",
) =>
  (await issueReceivable(p, { ...manualObligation(f), principalMinor: amount }))
    .entityId;
export const pay = async (
  p: ReturnType<typeof correctionPool>,
  f: FinanceFixture,
  amount = "10000",
  allocations: AllocationRequest[] = [],
) =>
  recordManualPayment(p, {
    ...financeIdentity(f),
    customerId: f.customerId,
    currency: "BRL",
    grossMinor: amount,
    confirmedAt: new Date().toISOString(),
    method: "CASH",
    payerName: "Cliente",
    allocations,
  });
export const tuple = async (
  p: ReturnType<typeof correctionPool>,
  f: FinanceFixture,
  paymentId: string,
) => {
  const b = await paymentBalance(p, { ...financeIdentity(f), paymentId });
  return [
    b.gross_minor,
    b.reversed_minor,
    b.allocated_minor,
    b.unallocated_minor,
  ];
};
export const debt = async (
  p: ReturnType<typeof correctionPool>,
  f: FinanceFixture,
  receivableId: string,
) => receivableBalance(p, { ...financeIdentity(f), receivableId });
export const proof = {
  currency: "BRL",
  reason: "Correção autorizada pelo responsável",
  evidenceReference: "documento-verificado-001",
};
