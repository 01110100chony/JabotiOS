import "server-only";

import { Pool } from "pg";

let applicationPool: Pool | undefined;

export function getApplicationPool(): Pool {
  if (applicationPool) return applicationPool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_CONFIGURATION_MISSING");

  applicationPool = new Pool({
    connectionString,
    max: 10,
    application_name: "jabotios-web",
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  return applicationPool;
}
