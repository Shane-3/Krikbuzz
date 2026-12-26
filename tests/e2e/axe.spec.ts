import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { DESKTOP, openMatch, PHONE, signUp, TABS, test } from "./site.js";

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function check(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => `${node.html.slice(0, 160)} ${node.failureSummary ?? ""}`) })), where).toEqual([]);
}

async function eachTab(page: Page, wide: boolean, visit: (name: string) => Promise<void>): Promise<void> {
  for (const name of TABS) {
    if (name === "Points" && wide) continue;
    await page.getByRole("tab", { name }).click();
    await visit(name);
  }
}

for (const [device, viewport] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
  test.describe(`axe finds nothing against WCAG AA on a ${device} (M7.5)`, () => {
    test.use({ viewport });
    const wide = viewport === DESKTOP;

    test("signed out, and in the sign in sheet @live", async ({ page }) => {
      await openMatch(page);
      await eachTab(page, wide, (name) => check(page, name));
      await page.getByRole("button", { name: "Sign in" }).click();
      await check(page, "sign in");
      await page.getByRole("button", { name: "New here?" }).click();
      await check(page, "create an account");
    });

    test("signed in, with a pick, a message, an answer and points", async ({ page, site }) => {
      await openMatch(page);
      await signUp(page);
      await page.getByRole("radio", { name: "Predict 6-10" }).click();
      await page.getByText("Your pick").waitFor();
      await page.getByRole("tab", { name: "Chat" }).click();
      await page.getByLabel("Your message").fill("What a shot");
      await page.getByRole("button", { name: "Send" }).click();
      await page.getByRole("listitem").filter({ hasText: "What a shot" }).waitFor();
      await page.getByRole("tab", { name: "Ask" }).click();
      await page.getByLabel("Your question").fill("What is the score?");
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      await page.getByRole("list", { name: "Answers" }).getByText(/^From /).waitFor();
      await site.bowl("4", "6", "wicket", "wide", "no_ball", ...Array<"1">(12).fill("1"));
      await expect(page.locator("td", { hasText: "(you)" })).toBeAttached();
      await eachTab(page, wide, (name) => check(page, name));
    });

    test("with a refused message, and without a network", async ({ page, context }) => {
      await openMatch(page);
      await signUp(page);
      await page.getByRole("tab", { name: "Chat" }).click();
      await page.getByLabel("Your message").fill("you are a chutiya");
      await page.getByRole("button", { name: "Send" }).click();
      await page.getByText("reads as abuse").waitFor();
      await context.setOffline(true);
      await page.getByText("You are offline").waitFor();
      await check(page, "offline");
    });
  });
}
