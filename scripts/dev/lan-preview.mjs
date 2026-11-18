import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function privateIPv4(host) {
  if (net.isIP(host) !== 4) return false;
  const [a, b] = host.split(".").map(Number);
  return (
    a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  );
}

export function certificateDirectory(directory) {
  const destination = resolve(directory),
    temporary = realpathSync(tmpdir());
  const within = (parent, child) => {
    const part = relative(parent, child);
    return (
      part &&
      part !== ".." &&
      !part.startsWith(".." + (process.platform === "win32" ? "\\" : "/")) &&
      !isAbsolute(part)
    );
  };
  if (!within(resolve(tmpdir()), destination))
    throw Error("CERTIFICATES_MUST_STAY_UNDER_USER_TEMP");
  let ancestor = destination;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  const realAncestor = realpathSync(ancestor);
  if (realAncestor !== temporary && !within(temporary, realAncestor))
    throw Error("CERTIFICATES_MUST_STAY_UNDER_USER_TEMP");
  return destination;
}

export function certificates(directory, host) {
  if (!privateIPv4(host) && host !== "127.0.0.1")
    throw Error("INVALID_LAN_HOST");
  directory = certificateDirectory(directory);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const root = join(directory, "ca.pem"),
    rootKey = join(directory, "ca-key.pem"),
    cert = join(directory, "server.pem"),
    key = join(directory, "server-key.pem");
  const openssl = (...args) => {
    try {
      execFileSync(process.env.OPENSSL ?? "openssl", args, { stdio: "pipe" });
    } catch {
      throw Error(
        "OPENSSL_FAILED: install OpenSSL or set OPENSSL to its executable",
      );
    }
  };
  if (existsSync(root) !== existsSync(rootKey))
    throw Error("INCOMPLETE_LOCAL_CA");
  if (!existsSync(root)) {
    openssl(
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-sha256",
      "-days",
      "30",
      "-subj",
      "/CN=jabotiOS local test CA",
      "-keyout",
      rootKey,
      "-out",
      root,
      "-addext",
      "basicConstraints=critical,CA:TRUE,pathlen:0",
      "-addext",
      "keyUsage=critical,keyCertSign,cRLSign",
    );
  }
  const ca = new X509Certificate(readFileSync(root));
  if (!ca.ca || Date.parse(ca.validTo) <= Date.now() + 86400000)
    throw Error(
      "LOCAL_CA_EXPIRES_SOON: create a new certificate directory explicitly",
    );
  let reusable = false;
  if (existsSync(cert) && existsSync(key)) {
    const leaf = new X509Certificate(readFileSync(cert));
    reusable =
      Boolean(leaf.checkIP(host)) &&
      leaf.verify(ca.publicKey) &&
      Date.parse(leaf.validTo) > Date.now() + 3600000;
  }
  if (!reusable) {
    const csr = join(directory, "server.csr"),
      ext = join(directory, "server.ext");
    writeFileSync(
      ext,
      [
        "basicConstraints=critical,CA:FALSE",
        "keyUsage=critical,digitalSignature,keyEncipherment",
        "extendedKeyUsage=serverAuth",
        `subjectAltName=IP:${host},IP:127.0.0.1,DNS:localhost`,
        "",
      ].join("\n"),
    );
    openssl(
      "req",
      "-new",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-sha256",
      "-subj",
      "/CN=jabotiOS LAN preview",
      "-keyout",
      key,
      "-out",
      csr,
    );
    openssl(
      "x509",
      "-req",
      "-in",
      csr,
      "-CA",
      root,
      "-CAkey",
      rootKey,
      "-CAcreateserial",
      "-out",
      cert,
      "-days",
      "7",
      "-sha256",
      "-extfile",
      ext,
    );
  }
  openssl(
    "x509",
    "-in",
    root,
    "-outform",
    "DER",
    "-out",
    join(directory, "jabotiOS-local-CA.cer"),
  );
  return {
    key: readFileSync(key),
    cert: Buffer.concat([readFileSync(cert), readFileSync(root)]),
    ca: readFileSync(root),
    caDer: readFileSync(join(directory, "jabotiOS-local-CA.cer")),
    caPath: root,
    fingerprint: ca.fingerprint256,
  };
}

export function route(raw, origin, method = "GET") {
  if (!raw?.startsWith("/") || raw.startsWith("//") || raw.includes("\\"))
    return null;
  let url, path;
  try {
    url = new URL(raw, origin);
    if (/%(?:2f|5c|25)/iu.test(url.pathname)) return null;
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  if (path === "/__lan/ca.cer") return "certificate";
  if (/^\/(?:__lan|api\/internal)(?:\/|$)/iu.test(path)) return null;
  if (/^\/auth\/v1/iu.test(path)) {
    if (path === "/auth/v1/.well-known/jwks.json")
      return method === "GET" || method === "HEAD" ? "provider" : null;
    return /^\/auth\/v1\/(token|user|logout|signup|verify|recover|resend|settings|health)\/?$/u.test(
      path,
    )
      ? "provider"
      : null;
  }
  if (/^\/storage\/v1/iu.test(path)) {
    return path.startsWith("/storage/v1/object/") && !/%(?:2f|5c)/iu.test(path)
      ? "provider"
      : null;
  }
  if (/^\/(rest|graphql)(?:\/|$)/iu.test(path)) return null;
  return "application";
}

function headersWithoutHops(headers) {
  const removed = new Set([
    "connection",
    "proxy-connection",
    "keep-alive",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    ...String(headers.connection ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase()),
  ]);
  return Object.fromEntries(
    Object.entries(headers).filter(([k]) => !removed.has(k.toLowerCase())),
  );
}

export function gateway({ tls, origin, application, provider }) {
  for (const upstream of [application, provider]) {
    const u = new URL(upstream);
    if (
      u.protocol !== "http:" ||
      u.hostname !== "127.0.0.1" ||
      u.username ||
      u.password
    )
      throw Error("UPSTREAM_MUST_BE_FIXED_LOOPBACK");
  }
  const authority = new URL(origin).host;
  const server = https.createServer(
    { key: tls.key, cert: tls.cert, minVersion: "TLSv1.2" },
    (req, res) => {
      const target =
        req.headers.host === authority
          ? route(req.url, origin, req.method)
          : null;
      if (!target) {
        res.writeHead(403, { "Cache-Control": "no-store" });
        res.end("LAN route denied");
        return;
      }
      if (target === "certificate") {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.writeHead(405);
          res.end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/x-x509-ca-cert",
          "Content-Disposition": 'attachment; filename="jabotiOS-local-CA.cer"',
          "Cache-Control": "no-store",
        });
        res.end(req.method === "HEAD" ? undefined : tls.caDer);
        return;
      }
      const destination = new URL(
        req.url,
        target === "provider" ? provider : application,
      );
      const headers = {
        ...headersWithoutHops(req.headers),
        host: authority,
        "x-forwarded-host": authority,
        "x-forwarded-proto": "https",
        "x-forwarded-for": req.socket.remoteAddress ?? "",
      };
      const forwarded = http.request(
        destination,
        { method: req.method, headers },
        (upstream) => {
          res.writeHead(
            upstream.statusCode ?? 502,
            headersWithoutHops(upstream.headers),
          );
          upstream.on("error", () => res.destroy());
          upstream.pipe(res);
        },
      );
      forwarded.setTimeout(120000, () => forwarded.destroy());
      forwarded.on("error", () => {
        if (!res.headersSent) {
          res.writeHead(502, { "Cache-Control": "no-store" });
          res.end("Local upstream unavailable");
        } else res.destroy();
      });
      req.on("aborted", () => forwarded.destroy());
      res.on("close", () => {
        if (!res.writableFinished) forwarded.destroy();
      });
      req.pipe(forwarded);
    },
  );
  server.requestTimeout = 120000;
  server.headersTimeout = 15000;
  server.on("upgrade", (_req, socket) => socket.destroy());
  return server;
}

async function freeLoopbackPort(port) {
  const probe = net.createServer();
  await new Promise((ok, fail) => {
    probe.once("error", fail);
    probe.listen(port, "127.0.0.1", ok);
  });
  await new Promise((ok) => probe.close(ok));
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log(
      "node scripts/dev/lan-preview.mjs --host <private LAN IPv4> [--port 3253] [--backend-port 3254]\nRequires an already seeded local Supabase and .next/BUILD_ID; never resets data.\nSet JABOTIOS_TEST_SUPABASE_WORKDIR and optionally OPENSSL/JABOTIOS_LAN_CERT_DIR.",
    );
    return;
  }
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw Error("REMOVE_NODE_TLS_REJECT_UNAUTHORIZED_BYPASS");
  const options = new Map();
  for (let i = 2; i < process.argv.length; i += 2) {
    if (
      !["--host", "--port", "--backend-port"].includes(process.argv[i]) ||
      !process.argv[i + 1] ||
      options.has(process.argv[i])
    )
      throw Error("INVALID_LAN_ARGUMENTS");
    options.set(process.argv[i], process.argv[i + 1]);
  }
  const host = options.get("--host"),
    port = Number(options.get("--port") ?? "3253"),
    backendPort = Number(options.get("--backend-port") ?? "3254");
  if (
    !host ||
    !privateIPv4(host) ||
    !Object.values(networkInterfaces())
      .flat()
      .some((a) => a?.address === host && !a.internal)
  )
    throw Error("HOST_MUST_BE_A_PRIVATE_IPV4_ASSIGNED_TO_THIS_PC");
  if (
    ![port, backendPort].every(
      (p) => Number.isInteger(p) && p >= 1024 && p <= 65535,
    ) ||
    port === backendPort
  )
    throw Error("INVALID_LAN_PORTS");
  const root = fileURLToPath(new URL("../..", import.meta.url));
  if (!existsSync(join(root, ".next/BUILD_ID")))
    throw Error("RUN_PNPM_BUILD_FIRST");
  const workdir = process.env.JABOTIOS_TEST_SUPABASE_WORKDIR;
  if (
    !workdir ||
    !/^project_id\s*=\s*"jabotios[-a-z0-9]+"/mu.test(
      readFileSync(join(workdir, "supabase/config.toml"), "utf8"),
    )
  )
    throw Error("EXPLICIT_LOCAL_TEST_PROVIDER_REQUIRED");
  let local;
  try {
    local = JSON.parse(
      execFileSync(
        process.execPath,
        [
          join(root, "node_modules/supabase/dist/supabase.js"),
          "--workdir",
          workdir,
          "status",
          "--output",
          "json",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ),
    );
  } catch {
    throw Error("LOCAL_SUPABASE_NOT_READY");
  }
  const api = new URL(local.API_URL),
    database = new URL(local.DB_URL);
  if (
    api.hostname !== "127.0.0.1" ||
    api.protocol !== "http:" ||
    database.hostname !== "127.0.0.1" ||
    api.username ||
    api.password
  )
    throw Error("PROVIDER_MUST_STAY_ON_LOOPBACK");
  const directory =
    process.env.JABOTIOS_LAN_CERT_DIR ??
    join(
      tmpdir(),
      "jabotios-lan-" +
        createHash("sha256").update(resolve(root)).digest("hex").slice(0, 12),
    );
  const tls = certificates(directory, host),
    origin = `https://${host}:${port}`;
  await freeLoopbackPort(backendPort);
  const server = gateway({
    tls,
    origin,
    application: `http://127.0.0.1:${backendPort}`,
    provider: api.origin,
  });
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(port, host, ok);
  });
  function runtime(mode) {
    const url = new URL(database);
    url.username = `app_${mode}_runtime`;
    url.password = "jabotios_test";
    return url.toString();
  }
  const child = spawn(
    process.execPath,
    [
      join(root, "node_modules/next/dist/bin/next"),
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(backendPort),
    ],
    {
      cwd: root,
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        NODE_EXTRA_CA_CERTS: tls.caPath,
        NODE_OPTIONS:
          `${process.env.NODE_OPTIONS ?? ""} --use-system-ca`.trim(),
        DATABASE_URL: runtime("user"),
        SYSTEM_DATABASE_URL: runtime("system"),
        PUBLIC_DATABASE_URL: runtime("public"),
        SUPABASE_URL: origin,
        SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
        STORAGE_ADMIN_KEY: local.SERVICE_ROLE_KEY,
        CRON_SECRET: randomBytes(32).toString("hex"),
      },
    },
  );
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    child.kill();
    server.close();
    server.closeAllConnections();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  child.once("error", () => {
    process.exitCode = 1;
    stop();
  });
  child.once("exit", (code) => {
    if (!stopping) process.exitCode = code ?? 1;
    stop();
  });
  console.log(
    `[LAN] ${origin}/login\n[LAN] CA download: ${origin}/__lan/ca.cer\n[LAN] CA SHA256: ${tls.fingerprint}\n[LAN] Public certificate file: ${join(directory, "jabotiOS-local-CA.cer")}\n[LAN] Install/trust this public CA on the test phone. Private keys stay on this PC. Ctrl+C stops both local servers.`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch((error) => {
    console.error(`[LAN] ${error.message}`);
    process.exitCode = 1;
  });
