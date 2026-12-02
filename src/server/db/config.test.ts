import { describe, expect, it } from "vitest";
import { getDbConfig } from "./config";

const env = (vars: Record<string, string>) => vars as NodeJS.ProcessEnv;

describe("getDbConfig", () => {
  it("always verifies TLS for remote hosts, ignoring sslmode in the URL", () => {
    const c = getDbConfig({}, env({ DATABASE_URL: "postgresql://u:p@ep-x-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require" }));
    expect(c.ssl).toEqual({ rejectUnauthorized: true });
    expect(c.connectionString).not.toContain("sslmode");
    expect(c.connectionString).toContain("channel_binding=require");
  });

  it("uses no TLS for localhost", () => {
    expect(getDbConfig({}, env({ DATABASE_URL: "postgresql://u:p@localhost:5432/db" })).ssl).toBe(false);
    expect(getDbConfig({}, env({ DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/db" })).ssl).toBe(false);
  });

  it("allows turning TLS off explicitly for private networks (docker-compose, CI)", () => {
    expect(getDbConfig({}, env({ DATABASE_URL: "postgresql://u:p@db:5432/db", DATABASE_SSL: "disable" })).ssl).toBe(false);
    expect(getDbConfig({}, env({ DATABASE_URL: "postgresql://u:p@db:5432/db" })).ssl).toEqual({ rejectUnauthorized: true });
  });

  it("explains a missing DATABASE_URL", () => {
    expect(() => getDbConfig({}, env({}))).toThrow(/DATABASE_URL is not set/);
  });

  it("applies overrides", () => {
    expect(getDbConfig({ max: 3 }, env({ DATABASE_URL: "postgresql://u:p@localhost/db" })).max).toBe(3);
  });
});
