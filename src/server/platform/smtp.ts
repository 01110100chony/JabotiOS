import "server-only";
import { connect as connectTls } from "node:tls";
import type { Socket } from "node:net";
import { createHash } from "node:crypto";
import { DeliveryError, emailAddress } from "./invitation-protection";
export type InvitationEmail = Readonly<{
  to: string;
  token: string;
  expiresAt: string;
  idempotencyKey: string;
}>;
export type InvitationSender = (
  message: InvitationEmail,
  signal: AbortSignal,
) => Promise<void>;
type SmtpConfiguration = Readonly<{
  host: string;
  port: number;
  from: string;
  username?: string | undefined;
  password?: string | undefined;
}>;
export function createSmtpSender(
  config: SmtpConfiguration,
  connectSocket: (host: string, port: number) => Socket = (host, port) =>
    connectTls({
      host,
      port,
      servername: host,
      minVersion: "TLSv1.2",
      rejectUnauthorized: true,
    }),
): InvitationSender {
  if (
    !config.host.trim() ||
    !Number.isInteger(config.port) ||
    config.port < 1 ||
    config.port > 65535 ||
    Boolean(config.username) !== Boolean(config.password)
  )
    throw new DeliveryError("SMTP_CONFIGURATION_MISSING");
  const from = emailAddress(config.from);
  return async (message, signal) => {
    emailAddress(message.to);
    if (signal.aborted) throw new DeliveryError("SMTP_TIMEOUT");
    const socket = connectSocket(config.host, config.port);
    let buffer = "";
    const replies: number[] = [];
    let failure: DeliveryError | undefined;
    let waiting:
      | {
          resolve: (code: number) => void;
          reject: (error: DeliveryError) => void;
        }
      | undefined;
    function fail(error: DeliveryError) {
      failure = error;
      waiting?.reject(error);
      waiting = undefined;
      socket.destroy();
    }
    function abort() {
      fail(new DeliveryError("SMTP_TIMEOUT"));
    }
    signal.addEventListener("abort", abort, { once: true });
    socket.on("error", () => fail(new DeliveryError("SMTP_CONNECTION_FAILED")));
    socket.on("close", () => {
      if (waiting) fail(new DeliveryError("SMTP_CONNECTION_CLOSED"));
    });
    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      if (buffer.length > 65536) {
        fail(new DeliveryError("SMTP_INVALID_REPLY", true));
        return;
      }
      for (
        let boundary = buffer.indexOf("\r\n");
        boundary >= 0;
        boundary = buffer.indexOf("\r\n")
      ) {
        const line = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (!/^\d{3}[- ]/u.test(line)) {
          fail(new DeliveryError("SMTP_INVALID_REPLY", true));
          return;
        }
        if (line[3] === " ") {
          const code = Number(line.slice(0, 3));
          if (waiting) {
            waiting.resolve(code);
            waiting = undefined;
          } else replies.push(code);
        }
      }
    });
    async function reply(expected: number[]) {
      if (failure) throw failure;
      const code =
        replies.shift() ??
        (await new Promise<number>((resolve, reject) => {
          waiting = { resolve, reject };
        }));
      if (!expected.includes(code))
        throw new DeliveryError(
          code >= 500 ? "SMTP_REJECTED" : "SMTP_UNAVAILABLE",
          code >= 500,
        );
    }
    async function command(value: string, expected: number[]) {
      socket.write(value + "\r\n");
      await reply(expected);
    }
    try {
      await reply([220]);
      await command("EHLO jabotios", [250]);
      if (config.username && config.password)
        await command(
          "AUTH PLAIN " +
            Buffer.from(
              "\0" + config.username + "\0" + config.password,
            ).toString("base64"),
          [235],
        );
      await command("MAIL FROM:<" + from + ">", [250]);
      await command("RCPT TO:<" + message.to + ">", [250, 251]);
      await command("DATA", [354]);
      const text = `Você recebeu um convite para a equipe no jabotiOS.\n\nCódigo do convite: ${message.token}\nVálido até: ${message.expiresAt}\n\nSe você não esperava este convite, ignore esta mensagem.`;
      const encoded =
        Buffer.from(text, "utf8")
          .toString("base64")
          .match(/.{1,76}/gu)
          ?.join("\r\n") ?? "";
      const id = createHash("sha256")
        .update(message.idempotencyKey)
        .digest("hex");
      await command(
        [
          `From: <${from}>`,
          `To: <${message.to}>`,
          "Subject: Convite jabotiOS",
          `Message-ID: <${id}@jabotios>`,
          `Date: ${new Date().toUTCString()}`,
          "MIME-Version: 1.0",
          "Content-Type: text/plain; charset=UTF-8",
          "Content-Transfer-Encoding: base64",
          "",
          encoded,
          "\.",
        ].join("\r\n"),
        [250],
      );
      socket.end("QUIT\r\n");
    } finally {
      signal.removeEventListener("abort", abort);
      socket.destroy();
    }
  };
}
export function configuredInvitationSender(): InvitationSender {
  const host = process.env.SMTP_HOST,
    from = process.env.SMTP_FROM;
  if (!host || !from) throw new DeliveryError("SMTP_CONFIGURATION_MISSING");
  return createSmtpSender({
    host,
    from,
    port: Number(process.env.SMTP_PORT ?? 465),
    username: process.env.SMTP_USERNAME,
    password: process.env.SMTP_PASSWORD,
  });
}
