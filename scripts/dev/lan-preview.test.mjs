import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import {
  certificateDirectory,
  certificates,
  gateway,
  privateIPv4,
  route,
} from "./lan-preview.mjs";

test("LAN binding accepts only private IPv4 addresses", () => {
  for (const ip of ["10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.100.15"])
    assert.equal(privateIPv4(ip), true);
  for (const ip of [
    "127.0.0.1",
    "0.0.0.0",
    "26.255.150.28",
    "8.8.8.8",
    "172.32.0.1",
    "localhost",
    "::1",
  ])
    assert.equal(privateIPv4(ip), false);
});

test("LAN routes never proxy database/admin paths or alternate authorities", () => {
  const origin = "https://192.168.100.15:3253";
  for (const path of [
    "/rest/v1/payments",
    "/graphql/v1",
    "/auth/v1/admin/users",
    "/auth/v1/user/../admin/users",
    "/storage/v1/bucket",
    "/storage/v1/object/%2fadmin",
    "https://evil.invalid/",
    "//evil.invalid/",
    "/__lan/ca-key.pem",
    "/x\\rest/v1",
    "/api/internal/outbox",
    "/api/%69nternal/outbox",
    "/API/INTERNAL/outbox",
    "/api/%2569nternal/outbox",
    "/%E0%A4%A",
  ])
    assert.equal(route(path, origin), null, path);
  assert.equal(route("/auth/v1/token?grant_type=password", origin), "provider");
  assert.equal(
    route("/storage/v1/object/sign/jabotios-private/a/b?token=opaque", origin),
    "provider",
  );
  assert.equal(route("/o/equipe-unica/analytics", origin), "application");
  assert.equal(route("/auth/callback", origin), "application");
  assert.equal(route("/auth/v1/.well-known/jwks.json", origin), "provider");
  assert.equal(route("/auth/v1/.well-known/jwks.json", origin, "POST"), null);
});

test("certificate material cannot be written in the checkout or directly in the shared temporary root", () => {
  assert.throws(
    () => certificateDirectory(process.cwd()),
    /CERTIFICATES_MUST_STAY_UNDER_USER_TEMP/u,
  );
  assert.throws(
    () => certificateDirectory(tmpdir()),
    /CERTIFICATES_MUST_STAY_UNDER_USER_TEMP/u,
  );
  assert.throws(
    () => certificates(process.cwd(), "127.0.0.1"),
    /CERTIFICATES_MUST_STAY_UNDER_USER_TEMP/u,
  );
});

test("LAN upstreams are fixed loopback HTTP origins", () => {
  for (const provider of [
    "http://192.168.100.15:64321",
    "https://public.invalid",
    "http://key:secret@127.0.0.1:80",
  ])
    assert.throws(
      () =>
        gateway({
          tls: {},
          origin: "https://127.0.0.1",
          application: "http://127.0.0.1:1",
          provider,
        }),
      /UPSTREAM_MUST_BE_FIXED_LOOPBACK/u,
    );
});

test("real TLS gateway verifies CA, streams bytes and preserves session/Origin without trusting forwarded headers", async () => {
  const directory = mkdtempSync(join(tmpdir(), "jabotios-lan-socket-test-"));
  const seen = [];
  const application = http.createServer((req, res) => {
    seen.push({
      upstream: "application",
      path: req.url,
      host: req.headers.host,
      origin: req.headers.origin,
      forwarded: req.headers["x-forwarded-host"],
      proto: req.headers["x-forwarded-proto"],
    });
    res.setHeader("Set-Cookie", [
      "session=test; Secure; HttpOnly; SameSite=Lax",
      "active=test; Secure; HttpOnly",
    ]);
    res.setHeader("Cache-Control", "private, no-store");
    req.pipe(res);
  });
  const provider = http.createServer((req, res) => {
    seen.push({
      upstream: "provider",
      path: req.url,
      authorization: req.headers.authorization,
    });
    req.pipe(res);
  });
  let server;
  try {
    const tls = certificates(directory, "127.0.0.1");
    await Promise.all(
      [application.listen(0, "127.0.0.1"), provider.listen(0, "127.0.0.1")].map(
        (s) => once(s, "listening"),
      ),
    );
    const a = application.address(),
      p = provider.address();
    assert.equal(typeof a, "object");
    assert.equal(typeof p, "object");
    // The expected gateway authority stays deterministic while the real socket uses an ephemeral port.
    const origin = "https://127.0.0.1:3253";
    server = gateway({
      tls,
      origin,
      application: `http://127.0.0.1:${a.port}`,
      provider: `http://127.0.0.1:${p.port}`,
    });
    // Named-pipe TLS verifies the same certificate path without the host antivirus
    // replacing loopback TCP certificates. HTTP upstreams still use real TCP sockets.
    const pipe =
      process.platform === "win32"
        ? `\\\\.\\pipe\\jabotios-lan-${basename(directory)}`
        : join(directory, "tls.sock");
    server.listen(pipe);
    await once(server, "listening");
    function request(
      path,
      {
        ca = tls.ca,
        headers = {},
        body = Buffer.from("abc"),
        method = "POST",
      } = {},
    ) {
      return new Promise((ok, fail) => {
        const r = https.request(
          {
            socketPath: pipe,
            servername: "localhost",
            path,
            method,
            ca,
            headers: { host: "127.0.0.1:3253", ...headers },
          },
          (res) => {
            const chunks = [];
            res.on("data", (b) => chunks.push(b));
            res.on("end", () =>
              ok({
                status: res.statusCode,
                headers: res.headers,
                bytes: Buffer.concat(chunks),
              }),
            );
          },
        );
        r.on("error", fail);
        r.end(body);
      });
    }
    await assert.rejects(
      request("/login", { ca: [] }),
      /certificate|self.signed/iu,
    );
    const bytes = Buffer.from(Array.from({ length: 65536 }, (_, i) => i % 256));
    const page = await request("/o/equipe-unica/analytics", {
      body: bytes,
      headers: {
        origin,
        "x-forwarded-host": "evil.invalid",
        "x-forwarded-proto": "http",
      },
    });
    assert.equal(page.status, 200);
    assert.deepEqual(page.bytes, bytes);
    assert.equal(page.headers["set-cookie"].length, 2);
    assert.equal(page.headers["cache-control"], "private, no-store");
    assert.equal(seen[0].host, "127.0.0.1:3253");
    assert.equal(seen[0].origin, origin);
    assert.equal(seen[0].forwarded, "127.0.0.1:3253");
    assert.equal(seen[0].proto, "https");
    await request("/login", { headers: { origin: "https://evil.invalid" } });
    assert.equal(seen.at(-1).origin, "https://evil.invalid");
    const upload = await request("/storage/v1/object/jabotios-private/a/b", {
      body: bytes,
      headers: { authorization: "Bearer synthetic-user" },
    });
    assert.equal(upload.status, 200);
    assert.deepEqual(upload.bytes, bytes);
    assert.equal(seen.at(-1).upstream, "provider");
    assert.equal(seen.at(-1).authorization, "Bearer synthetic-user");
    const before = seen.length;
    assert.equal((await request("/rest/v1/payments")).status, 403);
    assert.equal((await request("/api/%69nternal/outbox")).status, 403);
    assert.equal(
      (await request("/login", { headers: { host: "evil.invalid" } })).status,
      403,
    );
    assert.equal((await request("/__lan/ca-key.pem")).status, 403);
    assert.equal(seen.length, before);
    assert.equal((await request("/__lan/ca.cer")).status, 405);
    const caDownload = await request("/__lan/ca.cer", {
      method: "GET",
      body: Buffer.alloc(0),
    });
    assert.equal(caDownload.status, 200);
    assert.deepEqual(caDownload.bytes, tls.caDer);
    assert.equal((await request("/auth/v1/.well-known/jwks.json")).status, 403);
    assert.equal(
      (
        await request("/auth/v1/.well-known/jwks.json", {
          method: "GET",
          body: Buffer.alloc(0),
        })
      ).status,
      200,
    );
    assert.deepEqual(
      certificates(directory, "127.0.0.1").ca,
      readFileSync(join(directory, "ca.pem")),
    );
  } finally {
    for (const s of [server, application, provider])
      if (s) {
        s.closeAllConnections();
        await new Promise((ok) => s.close(ok));
      }
    // Only the exact mkdtemp-owned test directory is removed; no user certificate directory is touched.
    if (
      dirname(resolve(directory)) !== resolve(tmpdir()) ||
      !basename(directory).startsWith("jabotios-lan-socket-test-")
    )
      throw Error("UNEXPECTED_TEST_DIRECTORY");
    rmSync(directory, { recursive: true });
  }
});
