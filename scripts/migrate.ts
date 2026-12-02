import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { Client } from "pg";
import { getDbConfig } from "../src/server/db/config";
import { migrationChecksum, orderMigrationFiles } from "./migrations";

const MIGRATION_LOCK_KEY = 727_001;
const MIGRATIONS_DIR = path.join(process.cwd(), "migrations");

type Migration = { name: string; sql: string; checksum: string };

async function loadMigrations(): Promise<Migration[]> {
  const files = orderMigrationFiles(await readdir(MIGRATIONS_DIR));
  return Promise.all(
    files.map(async (name) => {
      const sql = await readFile(path.join(MIGRATIONS_DIR, name), "utf8");
      return { name, sql, checksum: migrationChecksum(sql) };
    }),
  );
}

async function main() {
  loadEnvConfig(process.cwd());
  const statusOnly = process.argv.includes("--status");

  const client = new Client(getDbConfig());
  await client.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name        text PRIMARY KEY,
        checksum    text NOT NULL,
        applied_at  timestamptz NOT NULL DEFAULT now()
      )`);

    const migrations = await loadMigrations();
    let appliedCount = 0;

    for (const m of migrations) {
      await client.query("BEGIN");
      try {
        await client.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK_KEY]);

        const existing = await client.query<{ checksum: string }>(
          "SELECT checksum FROM schema_migrations WHERE name = $1",
          [m.name],
        );

        if (existing.rows[0]) {
          await client.query("COMMIT");
          if (existing.rows[0].checksum !== m.checksum) {
            throw new Error(
              `${m.name} was edited after it was applied. Never change an applied ` +
                `migration; add a new numbered file instead.`,
            );
          }
          console.log(`  applied   ${m.name}`);
          continue;
        }

        if (statusOnly) {
          await client.query("COMMIT");
          console.log(`  pending   ${m.name}`);
          continue;
        }

        await client.query(m.sql);
        await client.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [
          m.name,
          m.checksum,
        ]);
        await client.query("COMMIT");
        appliedCount++;
        console.log(`  ran       ${m.name}`);
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      }
    }

    if (!statusOnly) {
      console.log(appliedCount ? `Applied ${appliedCount} migration(s).` : "Database is up to date.");
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error("Migration failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
