import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Integration tests read TEST_DATABASE_URL from .env. Node 26 loads it without a dotenv dependency.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  test: {
    include: ["shared/src/**/*.test.ts", "server/src/**/*.test.ts", "tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/global-setup.ts"],
    // An empty run must fail, so a missing test folder cannot look like a pass.
    passWithNoTests: false,
  },
});
