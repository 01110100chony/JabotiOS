import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { AiError, object } from "./types";

export type CustomerValues = {
  displayName: string;
  kind: "PERSON" | "BUSINESS";
};
export type Proposal = {
  token: string;
  values: CustomerValues;
  expiresAt: string;
  duplicates: { name: string; href: string }[];
};
export function customerValues(input: unknown): CustomerValues {
  const value = object(input);
  if (
    Object.keys(value).sort().join(",") !== "display_name,kind" ||
    typeof value.display_name !== "string" ||
    !value.display_name.trim() ||
    value.display_name.trim().length > 120 ||
    (value.kind !== "PERSON" && value.kind !== "BUSINESS")
  )
    throw new AiError("AI_ARGUMENTS_INVALID");
  return { displayName: value.display_name.trim(), kind: value.kind };
}
function secret(key = process.env.JABOTIOS_AI_PROPOSAL_SECRET): string {
  if (!key || key.length < 43)
    throw new AiError("AI_PROPOSAL_CONFIGURATION_MISSING");
  return key;
}
export function signProposal(
  values: CustomerValues,
  scope: { organizationId: string; verifiedUserId: string },
  key?: string,
  now = Date.now(),
): { token: string; expiresAt: string } {
  const expires = now + 10 * 60_000;
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      command: "CreateCustomer",
      ...scope,
      operationId: randomUUID(),
      expires,
      values,
    }),
  ).toString("base64url");
  return {
    token: `${payload}.${createHmac("sha256", secret(key)).update(payload).digest("base64url")}`,
    expiresAt: new Date(expires).toISOString(),
  };
}
export function verifyProposal(
  token: unknown,
  scope: { organizationId: string; verifiedUserId: string },
  key?: string,
  now = Date.now(),
): CustomerValues & { operationId: string } {
  if (
    typeof token !== "string" ||
    token.length > 3000 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/u.test(token)
  )
    throw new AiError("AI_PROPOSAL_INVALID");
  const [payload, signature] = token.split(".");
  if (!payload || !signature) throw new AiError("AI_PROPOSAL_INVALID");
  const expected = createHmac("sha256", secret(key)).update(payload).digest();
  const provided = Buffer.from(signature, "base64url");
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  )
    throw new AiError("AI_PROPOSAL_INVALID");
  let value;
  try {
    value = object(
      JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
    );
  } catch {
    throw new AiError("AI_PROPOSAL_INVALID");
  }
  if (
    value.v !== 1 ||
    value.command !== "CreateCustomer" ||
    value.organizationId !== scope.organizationId ||
    value.verifiedUserId !== scope.verifiedUserId ||
    typeof value.expires !== "number" ||
    value.expires <= now ||
    value.expires > now + 10 * 60_000 ||
    typeof value.operationId !== "string" ||
    !/^[0-9a-f-]{36}$/u.test(value.operationId)
  )
    throw new AiError("AI_PROPOSAL_INVALID");
  const values = object(value.values);
  return {
    ...customerValues({ display_name: values.displayName, kind: values.kind }),
    operationId: value.operationId,
  };
}
