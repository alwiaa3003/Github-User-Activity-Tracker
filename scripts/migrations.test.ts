import { describe, expect, it } from "vitest";
import { migrationChecksum, orderMigrationFiles } from "./migrations";

describe("orderMigrationFiles", () => {
  it("sorts by number and ignores non-sql files", () => {
    expect(orderMigrationFiles(["002_b.sql", "README.md", "001_a.sql"])).toEqual([
      "001_a.sql",
      "002_b.sql",
    ]);
  });

  it("rejects badly named files", () => {
    expect(() => orderMigrationFiles(["1_init.sql"])).toThrow(/001_name\.sql/);
    expect(() => orderMigrationFiles(["001_Init.sql"])).toThrow(/Rename/);
  });

  it("rejects duplicate numbers", () => {
    expect(() => orderMigrationFiles(["001_a.sql", "001_b.sql"])).toThrow(/share the number 001/);
  });
});

describe("migrationChecksum", () => {
  it("is the same for CRLF and LF line endings", () => {
    expect(migrationChecksum("a\r\nb\r\n")).toBe(migrationChecksum("a\nb\n"));
  });

  it("changes when the content changes", () => {
    expect(migrationChecksum("SELECT 1;")).not.toBe(migrationChecksum("SELECT 2;"));
  });
});
