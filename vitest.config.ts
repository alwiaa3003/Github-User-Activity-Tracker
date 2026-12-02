import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // `server-only` throws when imported outside Next.js; tests run in plain Node.
      "server-only": path.resolve(__dirname, "src/test/empty-module.ts"),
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
