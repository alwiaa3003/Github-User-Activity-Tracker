import "server-only";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { getDbConfig } from "./config";

// One pool per server process. In dev, Next.js hot reload re-evaluates modules,
// so the pool is cached on globalThis to avoid leaking connections.
const globalForDb = globalThis as unknown as { pgPool?: Pool };

function createPool(): Pool {
  const pool = new Pool(
    getDbConfig({
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    }),
  );
  // An idle client erroring (e.g. Neon closing it) must not crash the process.
  pool.on("error", (err) => console.error("Postgres pool error:", err.message));
  return pool;
}

export function getPool(): Pool {
  globalForDb.pgPool ??= createPool();
  return globalForDb.pgPool;
}

/**
 * Runs a parameterized query. ALWAYS pass values through `params` ($1, $2, ...),
 * never by building the SQL string from user input.
 */
export async function query<T extends QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const result = await getPool().query<T>(text, params as unknown[]);
  return result.rows;
}

/** Runs `fn` inside BEGIN/COMMIT, rolling back if it throws. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
