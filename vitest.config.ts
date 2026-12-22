import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["shared/src/**/*.test.ts", "server/src/**/*.test.ts", "tests/integration/**/*.test.ts"],
    // An empty run must fail, so a missing test folder cannot look like a pass.
    passWithNoTests: false,
  },
});
