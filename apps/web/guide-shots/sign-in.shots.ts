import { expect, test } from "@playwright/test";
import { codeFor, passBotCheck } from "../e2e/support.ts";
import { shot } from "./support.ts";

/** Lesson A1, "Sign in and set up your account" (guide/en-NZ/sign-in.html), step by step. */
test("sign in and set up your account", async ({ page }) => {
  const n = String(Math.floor(10_000 + Math.random() * 90_000));
  const email = `demo-user-${n}@example.com`;
  await page.setExtraHTTPHeaders({
    "x-forwarded-for": `198.51.100.${1 + Math.floor(Math.random() * 254)}`,
  });

  // 1. The email address, and the code that's sent to it.
  await page.goto("/sign-in");
  await page.waitForLoadState("networkidle");
  const address = page.getByRole("textbox", { name: "Email address" });
  await address.fill(email);
  await passBotCheck(page);
  const send = page.getByRole("button", { name: "Send code" });
  await shot(page, {
    name: "sign-in-email",
    around: [page.getByRole("heading", { level: 1 }), page.locator("form.account-form")],
    callouts: [
      { on: address, n: 1 },
      { on: send, n: 2 },
    ],
  });
  await send.click();

  // 2. The code from the email.
  const code = page.getByRole("textbox", { name: "Code" });
  await code.fill(await codeFor(page, email));
  const signIn = page.getByRole("button", { name: "Sign in" });
  await shot(page, {
    name: "sign-in-code",
    around: [page.getByRole("heading", { level: 1 }), page.locator("form.account-form")],
    callouts: [
      { on: code, n: 3 },
      { on: signIn, n: 4 },
    ],
  });
  await signIn.click();

  // 3. Handle, display name and canon.
  await expect(page).toHaveURL(/\/account$/);
  const handle = page.getByRole("textbox", { name: "Handle" });
  await handle.fill(`demo-user-${n}`);
  const name = page.getByRole("textbox", { name: "Display name" });
  await name.fill("A Reader");
  const canon = page.getByRole("radio", { name: /^Protestant/ });
  await canon.check();
  await shot(page, {
    name: "sign-in-account",
    around: [
      page.getByRole("group", { name: "About you" }),
      page.getByRole("group", { name: "Your canon" }),
    ],
    callouts: [
      { on: handle, n: 5 },
      { on: name, n: 6 },
      { on: page.locator("label", { has: canon }), n: 7 },
    ],
  });
});
