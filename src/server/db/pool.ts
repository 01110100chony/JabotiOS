import "server-only";

import { Pool } from "pg";

let applicationPool: Pool | undefined;
// Vercel keeps one pool per warm function instance. Cap each runtime role so
// autoscaling does not multiply the local default across every instance.
const maxConnectionsPerPool = process.env.VERCEL ? 1 : 10;

export function getApplicationPool(): Pool {
  if (applicationPool) return applicationPool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_CONFIGURATION_MISSING");

  applicationPool = new Pool({
    connectionString,
    max: maxConnectionsPerPool,
    application_name: "jabotios-web",
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  applicationPool.on("error", () => {
    console.error("application.database.idle_connection_failed");
  });
  return applicationPool;
}

let systemPool: Pool | undefined;
export function getSystemPool(): Pool {
  if (systemPool) return systemPool;
  const connectionString = process.env.SYSTEM_DATABASE_URL;
  if (!connectionString)
    throw new Error("SYSTEM_DATABASE_CONFIGURATION_MISSING");
  systemPool = new Pool({
    connectionString,
    max: maxConnectionsPerPool,
    application_name: "jabotios-outbox",
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 5000,
  });
  systemPool.on("error", () => {
    console.error("outbox.database.idle_connection_failed");
  });
  return systemPool;
}

let publicPool: Pool | undefined;
export function getPublicPool(): Pool {
  if (publicPool) return publicPool;
  const connectionString = process.env.PUBLIC_DATABASE_URL;
  if (!connectionString) throw Error("PUBLIC_DATABASE_CONFIGURATION_MISSING");
  publicPool = new Pool({
    connectionString,
    max: maxConnectionsPerPool,
    application_name: "jabotios-public-capability",
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 5000,
  });
  publicPool.on("error", () =>
    console.error("public.database.idle_connection_failed"),
  );
  return publicPool;
}
