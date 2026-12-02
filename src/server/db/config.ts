import type { PoolConfig } from "pg";

// Builds the node-postgres connection config from DATABASE_URL.
// Shared by the app's pool and by scripts/migrate.ts, so this file must not
// import "server-only".
//
// Rules:
// - Remote databases (Neon) always use TLS with certificate verification.
//   Any `sslmode` in the URL is stripped and replaced by an explicit `ssl`
//   option, because pg treats `sslmode=require` inconsistently across versions.
// - localhost / 127.0.0.1 connections (local Docker, tests) use no TLS.
export function getDbConfig(overrides: PoolConfig = {}): PoolConfig {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  }

  const url = new URL(raw);
  const isLocal = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);

  url.searchParams.delete("sslmode");

  return {
    connectionString: url.toString(),
    ssl: isLocal ? false : { rejectUnauthorized: true },
    ...overrides,
  };
}
