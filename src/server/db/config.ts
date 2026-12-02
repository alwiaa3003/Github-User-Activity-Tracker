import type { PoolConfig } from "pg";

// Builds the node-postgres connection config from DATABASE_URL.
// Shared by the app's pool and by scripts/migrate.ts, so this file must not
// import "server-only".
//
// Rules:
// - Remote databases (Neon) always use TLS with certificate verification.
//   Any `sslmode` in the URL is stripped and replaced by an explicit `ssl`
//   option, because pg treats `sslmode=require` inconsistently across versions.
// - localhost / 127.0.0.1 connections (local dev, tests) use no TLS.
// - DATABASE_SSL=disable turns TLS off explicitly, for private networks such as
//   docker-compose (where the database host is "db") or a CI service container.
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
