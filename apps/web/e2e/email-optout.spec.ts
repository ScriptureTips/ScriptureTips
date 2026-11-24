import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, codeFor, MAILPIT, passBotCheck, shot } from "./support.ts";

arriveFromOwnAddress();

/** The opt-out link in the newest email to `to`, as a path on this site. */
async function optOutLink(page: import("@playwright/test").Page, to: string): Promise<string> {
  let link = "";
  await expect
    .poll(async () => {
      const found = await (
        await page.request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)
      ).json();
      const id = found.messages?.[0]?.ID;
      if (!id) return "";
      const message = await (await page.request.get(`${MAILPIT}/api/v1/message/${id}`)).json();
      const url = /https?:\/\/\S+\/email-optout\?t=[\w-]{43}/.exec(message.Text ?? "")?.[0];
      link = url ? new URL(url).pathname + new URL(url).search : "";
      return link;
    })
    .toBeTruthy();
  return link;
}

async function askForCode(page: import("@playwright/test").Page, email: string) {
  await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Email address" }).fill(email);
  await passBotCheck(page);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText(`We've sent a 6-digit code to ${email}`)).toBeVisible();
}

test('vision §11: "didn\'t ask for this" stops sign-in emails to that address, and can be undone', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `optout-${Date.now()}${test.info().project.name}@example.com`;
  await askForCode(page, email);
  await codeFor(page, email);
  const link = await optOutLink(page, email);

  const response = await page.goto(link);
  expect(response?.headers()["cache-control"]).toContain("no-store");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response?.headers()["x-robots-tag"]).toBe("noindex");
  await expect(page.getByRole("heading", { name: "What we've done" })).toBeVisible();
  await expect(page.getByText("We won't email your address again")).toBeVisible();
  await page.screenshot(shot("email-optout"));

  // The address now gets the same screen, and no email.
  await askForCode(page, email);
  await page.waitForTimeout(1_500);
  const mails = await (
    await page.request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
  ).json();
  expect(mails.messages).toHaveLength(1);

  await page.goto(link);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Email this address again" }).click();
  await expect(page.getByText(/We can email this address again/)).toBeVisible();
  await page.screenshot(shot("email-optout-revoked"));
});

test("vision §11: a link that isn't a real token says so", async ({ page }) => {
  await page.goto("/email-optout?t=nonsense");
  await expect(page.getByText("That link isn't valid.")).toBeVisible();
  await page.screenshot(shot("email-optout-invalid"));
});

test("vision §11: once a code is used the opt-out link tells them to close the account first", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `has-account-${Date.now()}${test.info().project.name}@example.com`;
  await askForCode(page, email);
  const link = await optOutLink(page, email);
  await page.getByRole("textbox", { name: "Code" }).fill(await codeFor(page, email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);

  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
  await expect(page.getByText("close it first")).toBeVisible();
  await page.screenshot(shot("email-optout-account"));
});
