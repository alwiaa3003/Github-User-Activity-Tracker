/**
 * Applies the numbered SQL files in /migrations, in order, and records each
 * one in the `schema_migrations` table so it never runs twice.
 *
 *   npm run migrate            apply pending migrations
 *   npm run migrate -- --status list applied / pending migrations only
 *
 * Each migration runs in its own transaction: a failing file is rolled back
 * completely and later files are not attempted.
 *
 * Safe with Neon's pooled (PgBouncer, transaction mode) connection string:
 * it takes a transaction-scoped advisory lock instead of a session lock, so
 * two concurrent deploys cannot apply the same migration twice.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { Client } from "pg";
import { getDbConfig } from "../src/server/db/config";

// Arbitrary constant that identifies "the migration lock" for pg_advisory_xact_lock.
const MIGRATION_LOCK_KEY = 727_001;
const MIGRATIONS_DIR = path.join(process.cwd(), "migrations");
const FILE_PATTERN = /^\d{3}_[a-z0-9_]+\.sql$/;

type Migration = { name: string; sql: string; checksum: string };

async function loadMigrations(): Promise<Migration[]> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();

  const bad = files.filter((f) => !FILE_PATTERN.test(f));
  if (bad.length > 0) {
    throw new Error(`Migration files must look like 001_name.sql. Rename: ${bad.join(", ")}`);
  }

  return Promise.all(
    files.map(async (name) => {
      const sql = await readFile(path.join(MIGRATIONS_DIR, name), "utf8");
      // Normalize line endings so the checksum is the same on Windows and Linux.
      const checksum = createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
      return { name, sql, checksum };
    }),
  );
}

async function main() {
  // Loads .env / .env.local like Next.js does. Variables already set in the
  // shell take precedence, so `DATABASE_URL=... npm run migrate` works too.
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

        // The file is trusted, developer-written SQL (never user input), so it
        // is sent as-is; it may contain several statements.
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
