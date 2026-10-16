import { randomUUID } from "node:crypto";
import { connect, createServer } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import {
  protectInvitation,
  openInvitation,
  DeliveryError,
} from "../../src/server/platform/invitation-protection";
import { createSmtpSender } from "../../src/server/platform/smtp";
import { GET } from "../../src/app/api/internal/outbox/route";
afterEach(() => vi.unstubAllEnvs());
const token = "a".repeat(43);
function input() {
  return {
    organizationId: randomUUID(),
    invitationId: randomUUID(),
    recipientEmail: "recipient@example.test",
    token,
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
  };
}
test("encrypted payload authenticates tenant/invitation/expiry and hides all plaintext", () => {
  const i = input(),
    p = protectInvitation(i);
  expect(JSON.stringify(p)).not.toContain(token);
  expect(JSON.stringify(p)).not.toContain(i.recipientEmail);
  expect(openInvitation(p, i.organizationId)).toMatchObject({
    token,
    recipientEmail: i.recipientEmail,
  });
  expect(() => openInvitation(p, randomUUID())).toThrow(
    "INVALID_INVITATION_PAYLOAD",
  );
  expect(() =>
    openInvitation({ ...p, invitationId: randomUUID() }, i.organizationId),
  ).toThrow("INVALID_INVITATION_PAYLOAD");
  expect(() =>
    openInvitation(
      { ...p, tag: Buffer.alloc(16).toString("base64") },
      i.organizationId,
    ),
  ).toThrow("INVALID_INVITATION_PAYLOAD");
  expect(
    openInvitation(
      { ...p, expiresAt: "2000-01-01T00:00:00.000Z" },
      i.organizationId,
    ),
  ).toBeNull();
});
test("missing/retired key fails closed with a safe stable error and no plaintext", () => {
  const i = input();
  vi.stubEnv("INVITATION_DELIVERY_KEYS", "{}");
  expect(() => protectInvitation(i)).toThrow("INVITATION_KEY_UNAVAILABLE");
  vi.stubEnv(
    "INVITATION_DELIVERY_KEYS",
    JSON.stringify({
      test: {
        key: Buffer.alloc(32).toString("base64"),
        decryptUntil: "2000-01-01T00:00:00.000Z",
      },
    }),
  );
  expect(() => protectInvitation(i)).toThrow("INVITATION_KEY_UNAVAILABLE");
});
test("SMTP protocol waits for DATA acceptance, uses stable Message-ID and rejects header injection", async () => {
  let data = "";
  const commands: string[] = [];
  const server = createServer((socket) => {
    socket.on("error", () => {
      /* Client intentionally closes after DATA acknowledgement. */
    });
    socket.write("220 local test\r\n");
    let buffer = "",
      body = false;
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      for (let n = buffer.indexOf("\r\n"); n >= 0; n = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, n);
        buffer = buffer.slice(n + 2);
        if (body) {
          if (line === ".") {
            body = false;
            socket.write("250 accepted\r\n");
          } else data += line + "\r\n";
          continue;
        }
        commands.push(line.split(" ")[0] ?? "");
        if (line.startsWith("EHLO"))
          socket.write("250-local\r\n250 AUTH PLAIN\r\n");
        else if (line.startsWith("AUTH")) socket.write("235 authenticated\r\n");
        else if (line === "DATA") {
          body = true;
          socket.write("354 continue\r\n");
        } else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server");
  const send = createSmtpSender(
    {
      host: "127.0.0.1",
      port: address.port,
      from: "sender@example.test",
      username: "test",
      password: "test",
    },
    (host, port) => connect({ host, port }),
  );
  try {
    await send(
      {
        to: "recipient@example.test",
        token,
        expiresAt: input().expiresAt,
        idempotencyKey: "same-effect",
      },
      AbortSignal.timeout(1000),
    );
    expect(commands).toEqual(
      expect.arrayContaining(["EHLO", "AUTH", "MAIL", "RCPT", "DATA"]),
    );
    expect(data).toContain("Message-ID: <");
    const body = data.split("\r\n\r\n")[1] ?? "";
    expect(
      Buffer.from(body.replaceAll("\r\n", ""), "base64").toString(),
    ).toContain(token);
    await expect(
      send(
        {
          to: "bad@example.test\r\nBcc: victim@example.test",
          token,
          expiresAt: input().expiresAt,
          idempotencyKey: "x",
        },
        AbortSignal.timeout(1000),
      ),
    ).rejects.toThrow("INVALID_EMAIL_ADDRESS");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
test("SMTP permanent rejection and abort are bounded and sanitized", async () => {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.write("550 no\r\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server");
  const send = createSmtpSender(
    { host: "127.0.0.1", port: address.port, from: "sender@example.test" },
    (host, port) => connect({ host, port }),
  );
  try {
    await expect(
      send(
        {
          to: "a@example.test",
          token,
          expiresAt: input().expiresAt,
          idempotencyKey: "x",
        },
        AbortSignal.timeout(1000),
      ),
    ).rejects.toMatchObject({ code: "SMTP_REJECTED", permanent: true });
    await expect(
      send(
        {
          to: "a@example.test",
          token,
          expiresAt: input().expiresAt,
          idempotencyKey: "x",
        },
        AbortSignal.abort(),
      ),
    ).rejects.toThrow("SMTP_TIMEOUT");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  expect(new DeliveryError("SMTP_TIMEOUT").message).not.toContain(token);
});
test("runner rejects unauthenticated request before DB/SMTP configuration access", async () => {
  vi.stubEnv("CRON_SECRET", "s".repeat(32));
  for (const authorization of ["", "Bearer wrong"]) {
    const response = await GET(
      new Request("https://example.test/api/internal/outbox", {
        headers: { authorization },
      }),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  vi.stubEnv("CRON_SECRET", "");
  expect(
    (await GET(new Request("https://example.test/api/internal/outbox"))).status,
  ).toBe(401);
});
test("in-flight SMTP timeout closes an unresponsive connection", async () => {
  const server = createServer((socket) => {
    socket.on("error", () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server");
  const send = createSmtpSender(
    { host: "127.0.0.1", port: address.port, from: "sender@example.test" },
    (host, port) => connect({ host, port }),
  );
  try {
    await expect(
      send(
        {
          to: "a@example.test",
          token,
          expiresAt: input().expiresAt,
          idempotencyKey: "timeout",
        },
        AbortSignal.timeout(30),
      ),
    ).rejects.toThrow("SMTP_TIMEOUT");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
