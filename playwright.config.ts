import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

// The tests start the app themselves and need TEST_DATABASE_URL, as the integration tests do.
if (existsSync(".env")) process.loadEnvFile(".env");
const live = process.env.BASE_URL !== undefined;

export default defineConfig({
  testDir: "tests/e2e",
  // Against the live link, only the tests that change nothing there.
  ...(live ? { grep: /@live/ } : { globalSetup: "./tests/integration/global-setup.ts" }),
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  forbidOnly: true,
  reporter: "list",
  use: {
    // The Chrome that is installed already, here and on GitHub's machines, so no browser is downloaded.
    channel: "chrome",
    screenshot: "only-on-failure",
  },
});
