import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` throws when imported outside Next.js; tests run in plain Node.
      "server-only": fileURLToPath(new URL("./src/test/empty-module.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "mcp/**/*.test.ts", "scripts/**/*.test.ts"],
    // Unit tests never touch real services; these keep stray imports harmless.
    env: {
      DATABASE_URL: "postgresql://test:test@localhost:5432/test",
      GEMINI_API_KEY: "test-key",
      AUTH_SECRET: "test-secret-test-secret-test-secret",
    },
  },
});
