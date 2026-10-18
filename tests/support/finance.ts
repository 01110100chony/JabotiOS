import { randomUUID } from "node:crypto";
import { textileIdentity } from "./textile";
import type { IssueReceivableInput } from "../../src/server/finance/receivables";
export {
  textileFixture as financeFixture,
  textileMember as financeMember,
  textileIdentity as financeIdentity,
} from "./textile";
export function manualObligation(f: {
  organizationId: string;
  userId: string;
  customerId: string;
}): IssueReceivableInput {
  return {
    ...textileIdentity(f),
    customerId: f.customerId,
    source: { kind: "MANUAL", key: randomUUID() },
    principalMinor: "10000",
    currency: "BRL",
    dueDate: "2026-09-01",
    description: "Serviço contratado",
    installmentNo: 1,
  };
}
