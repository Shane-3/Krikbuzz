import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Integration tests read TEST_DATABASE_URL from .env. Node 26 loads it without a dotenv dependency.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  test: {
    include: ["shared/src/**/*.test.ts", "server/src/**/*.test.ts", "web/src/**/*.test.{ts,tsx}", "tests/integration/**/*.test.ts", "tests/contract/**/*.test.ts"],
    // For the contract tests. Vitest sets BASE_URL to "/" for its own use, so ours is passed on under another name.
    env: { CONTRACT_URL: process.env.BASE_URL ?? "" },
    globalSetup: ["tests/integration/global-setup.ts"],
    // Every file shares one PostgreSQL. With one worker for each of 16 cores they mostly waited for each other.
    maxWorkers: 6,
    // Longer than the 10 s of waitFor, so a test that hangs says what it was waiting for.
    testTimeout: 15_000,
    // An empty run must fail, so a missing test folder cannot look like a pass.
    passWithNoTests: false,
  },
});
