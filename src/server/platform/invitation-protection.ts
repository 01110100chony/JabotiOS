import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
export class DeliveryError extends Error {
  constructor(
    readonly code: string,
    readonly permanent = false,
  ) {
    super(code);
    this.name = "DeliveryError";
  }
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function emailAddress(value: string): string {
  if (
    !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/u.test(
      value,
    ) ||
    value.length > 254
  )
    throw new DeliveryError("INVALID_EMAIL_ADDRESS", true);
  return value;
}
type Envelope = Readonly<{
  invitationId: string;
  organizationId: string;
  expiresAt: string;
  keyId: string;
  iv: string;
  ciphertext: string;
  tag: string;
}>;
function aad(
  e: Pick<Envelope, "organizationId" | "invitationId" | "expiresAt" | "keyId">,
): Buffer {
  return Buffer.from(
    JSON.stringify([e.organizationId, e.invitationId, e.expiresAt, e.keyId]),
  );
}
function deliveryKey(id: string, expiresAt: string): Buffer {
  try {
    const keys: unknown = JSON.parse(
      process.env.INVITATION_DELIVERY_KEYS ?? "",
    );
    if (!record(keys) || !record(keys[id])) throw new Error("key");
    const entry = keys[id];
    if (typeof entry.key !== "string" || typeof entry.decryptUntil !== "string")
      throw new Error("key");
    const key = Buffer.from(entry.key, "base64");
    const cutoff = Date.parse(entry.decryptUntil);
    if (
      key.length !== 32 ||
      key.toString("base64") !== entry.key ||
      !Number.isFinite(cutoff) ||
      cutoff <= Date.now() ||
      Date.parse(expiresAt) > cutoff
    )
      throw new Error("key");
    return key;
  } catch {
    throw new DeliveryError("INVITATION_KEY_UNAVAILABLE");
  }
}
export function protectInvitation(input: {
  organizationId: string;
  invitationId: string;
  recipientEmail: string;
  token: string;
  expiresAt: string;
}): Readonly<Record<string, unknown>> {
  const keyId = process.env.INVITATION_DELIVERY_KEY_ID;
  if (!keyId || !/^[A-Za-z0-9_-]{1,64}$/u.test(keyId))
    throw new DeliveryError("INVITATION_KEY_UNAVAILABLE");
  emailAddress(input.recipientEmail);
  const iv = randomBytes(12);
  const base = {
    organizationId: input.organizationId,
    invitationId: input.invitationId,
    expiresAt: input.expiresAt,
    keyId,
  };
  const cipher = createCipheriv(
    "aes-256-gcm",
    deliveryKey(keyId, input.expiresAt),
    iv,
  );
  cipher.setAAD(aad(base));
  const encrypted = Buffer.concat([
    cipher.update(
      JSON.stringify({
        recipientEmail: input.recipientEmail,
        token: input.token,
      }),
      "utf8",
    ),
    cipher.final(),
  ]);
  return {
    ...base,
    iv: iv.toString("base64"),
    ciphertext: encrypted.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}
export function openInvitation(
  payload: unknown,
  organizationId: string,
): {
  invitationId: string;
  recipientEmail: string;
  token: string;
  tokenHash: Buffer;
  expiresAt: string;
} | null {
  if (!record(payload))
    throw new DeliveryError("INVALID_INVITATION_PAYLOAD", true);
  const {
    invitationId,
    organizationId: tenant,
    expiresAt,
    keyId,
    iv,
    ciphertext,
    tag,
  } = payload;
  if (
    typeof invitationId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      invitationId,
    ) ||
    tenant !== organizationId ||
    typeof expiresAt !== "string" ||
    !Number.isFinite(Date.parse(expiresAt)) ||
    typeof keyId !== "string" ||
    typeof iv !== "string" ||
    typeof ciphertext !== "string" ||
    typeof tag !== "string" ||
    ciphertext.length > 4096
  )
    throw new DeliveryError("INVALID_INVITATION_PAYLOAD", true);
  if (Date.parse(expiresAt) <= Date.now()) return null;
  const key = deliveryKey(keyId, expiresAt);
  try {
    const nonce = Buffer.from(iv, "base64"),
      authTag = Buffer.from(tag, "base64");
    if (nonce.length !== 12 || authTag.length !== 16) throw new Error("shape");
    const cipher = createDecipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(aad({ organizationId, invitationId, expiresAt, keyId }));
    cipher.setAuthTag(authTag);
    const decoded: unknown = JSON.parse(
      Buffer.concat([
        cipher.update(Buffer.from(ciphertext, "base64")),
        cipher.final(),
      ]).toString("utf8"),
    );
    if (
      !record(decoded) ||
      typeof decoded.recipientEmail !== "string" ||
      typeof decoded.token !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/u.test(decoded.token)
    )
      throw new Error("shape");
    return {
      invitationId,
      recipientEmail: emailAddress(decoded.recipientEmail),
      token: decoded.token,
      tokenHash: createHash("sha256").update(decoded.token).digest(),
      expiresAt,
    };
  } catch {
    throw new DeliveryError("INVALID_INVITATION_PAYLOAD", true);
  }
}
