import { defineConfig, devices } from "@playwright/test";
import { studioOrigin } from "./tests/studio-fixture.js";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.e2e.ts",
  workers: 1,
  timeout: 60000,
  expect: { timeout: 10000 },
  reporter: "list",
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: studioOrigin,
        timezoneId: "Africa/Johannesburg",
        viewport: { width: 1440, height: 990 },
      },
    },
  ],
  webServer: {
    command:
      "pnpm --filter @handovr/web exec vite --host 127.0.0.1 --port 4300 --strictPort",
    url: studioOrigin,
    timeout: 30000,
    env: { HANDOVR_DEV_API_URL: "http://127.0.0.1:4301" },
  },
});
