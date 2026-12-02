// Pure helpers for scripts/migrate.ts (kept separate so they are unit-testable).
import { createHash } from "node:crypto";

export const MIGRATION_FILE_PATTERN = /^\d{3}_[a-z0-9_]+\.sql$/;

/** Sorts .sql files by name and rejects names that do not look like 001_name.sql. */
export function orderMigrationFiles(files: string[]): string[] {
  const sqlFiles = files.filter((f) => f.endsWith(".sql")).sort();
  const bad = sqlFiles.filter((f) => !MIGRATION_FILE_PATTERN.test(f));
  if (bad.length > 0) {
    throw new Error(`Migration files must look like 001_name.sql. Rename: ${bad.join(", ")}`);
  }
  const numbers = sqlFiles.map((f) => f.slice(0, 3));
  const duplicate = numbers.find((n, i) => numbers.indexOf(n) !== i);
  if (duplicate) throw new Error(`Two migrations share the number ${duplicate}.`);
  return sqlFiles;
}

/** Checksum that ignores Windows vs Unix line endings. */
export function migrationChecksum(sql: string): string {
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}
