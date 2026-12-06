import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests, run in the toolbox: on a stack of their own (`./e2e run`, compose.e2e.yaml),
 * or against the running dev stack (`./dev up`, then `./toolbox sh -c 'cd apps/web && npx
 * playwright test …'`) for a test or two while working on them. The browser opens the app as
 * https://dev.scripturetips.com, which inside either stack is an alias of its Caddy container,
 * whose certificate is accepted here. Screenshots go to test-results/ (not committed).
 */
const baseURL = "https://dev.scripturetips.com";

/**
 * In parallel on the e2e stack (`E2E_STACK`, set by compose.e2e.yaml), one at a time on the dev
 * stack: its dev server compiles pages on demand and is too slow for the tests in parallel
 * (testing.md §11). A fixed number, so a run doesn't depend on the machine's cores.
 */
const workers = process.env["E2E_STACK"] ? 24 : 1;

/** Gecko, for the few checks that differ by engine. Opt in with PW_FIREFOX=1 and --project=firefox. */
const firefox = process.env["PW_FIREFOX"]
  ? [
      {
        name: "firefox",
        testMatch: /engines\.spec\.ts$/,
        use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 900 } },
      },
    ]
  : [];

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  workers,
  // A test passes the first time or fails: a retry would hide a flaky one.
  retries: 0,
  // With the whole suite running at once, a save or a load can wait behind other tests' work on
  // the same API process (building a whole compilation takes it about 3 seconds).
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    // A click or a fill waits this long for its element, then fails saying why: without it, one
    // that never becomes clickable (something over it) waits out the whole test, even 17 minutes.
    actionTimeout: 60_000,
    ...devices["Desktop Chrome"],
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
    ...firefox,
  ],
});
