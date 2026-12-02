import type { PoolConfig } from "pg";

export function getDbConfig(overrides: PoolConfig = {}, env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const raw = env.DATABASE_URL;
  if (!raw) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  }

  const url = new URL(raw);
  const isLocal = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
  const sslDisabled = env.DATABASE_SSL === "disable";

  url.searchParams.delete("sslmode");

  return {
    connectionString: url.toString(),
    ssl: isLocal || sslDisabled ? false : { rejectUnauthorized: true },
    ...overrides,
  };
}
