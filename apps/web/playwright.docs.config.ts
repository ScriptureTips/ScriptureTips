import { defineConfig, devices } from "@playwright/test";

/**
 * The user guide's screenshots (`guide-shots/`), taken by `./guide shots` on the guide's own
 * stack (compose.e2e.yaml with `./guide up`). Each script follows its lesson in the real app
 * from a new account, then writes its pictures into `guide/en-NZ/images`, at twice the
 * screen's resolution (the guide shows them at half their pixel size).
 */
export default defineConfig({
  testDir: "guide-shots",
  testMatch: /.*\.shots\.ts$/,
  outputDir: "test-results/guide",
  workers: 1,
  retries: 0,
  expect: { timeout: 15_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "https://dev.scripturetips.com",
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
    colorScheme: "light",
    timezoneId: "Pacific/Auckland",
    locale: "en-NZ",
    actionTimeout: 60_000,
  },
});
