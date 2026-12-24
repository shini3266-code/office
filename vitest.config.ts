import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    globalSetup: ["tests/db/server.ts"],
    testTimeout: 20_000,
    hookTimeout: 60_000,
    maxWorkers: 4,
  },
});
