import { expect, type Page } from "@playwright/test";
import { openMatch, signUp, TABS, test } from "./site.js";

const LONG = "W".repeat(40);

/** What sticks out on the right or left, so a failure names it. Empty if the page fits. */
function sticksOut(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    if (scrollWidth <= clientWidth) return [];
    const out = [...document.querySelectorAll("body *")].filter((element) => {
      const { left, right } = element.getBoundingClientRect();
      return right > clientWidth + 0.5 || left < -0.5;
    });
    return [`${String(scrollWidth)} px in ${String(clientWidth)}`, ...out.map((element) => `${element.tagName} ${element.className}`)];
  });
}

/** Everything a finger can press that is lower than 44 px (DESIGN.md, Accessibility). */
function tooLow(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("button, input, a[href]")]
      .filter((element) => element.checkVisibility() && element.getBoundingClientRect().height < 44)
      .map((element) => `${element.textContent || element.getAttribute("name") || element.tagName}: ${String(element.getBoundingClientRect().height)}`),
  );
}

for (const width of [320, 390, 768, 1440]) {
  test.describe(`at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    async function everyTab(page: Page): Promise<void> {
      for (const name of TABS) {
        const tab = page.getByRole("tab", { name });
        // From 1024 px the points table stands on the page.
        if (name === "Points" && width >= 1024) continue;
        await tab.click();
        expect(await sticksOut(page), name).toEqual([]);
        expect(await tooLow(page), name).toEqual([]);
      }
    }

    test("nothing scrolls sideways and everything can be tapped (M7.1) @live", async ({ page }) => {
      await openMatch(page);
      await everyTab(page);
      await page.getByRole("button", { name: "Sign in" }).click();
      expect(await sticksOut(page), "sign in").toEqual([]);
      expect(await tooLow(page), "sign in").toEqual([]);
      await page.getByRole("button", { name: "New here?" }).click();
      expect(await sticksOut(page), "create an account").toEqual([]);
    });

    test("nor with the longest name, message and question (M7.1)", async ({ page, site }) => {
      await openMatch(page);
      await signUp(page, LONG);
      await page.getByRole("radio", { name: "Predict 6-10" }).click();
      await page.getByText("Your pick").waitFor();
      await page.getByRole("tab", { name: "Chat" }).click();
      await page.getByLabel("Your message").fill("w".repeat(280));
      await page.getByRole("button", { name: "Send" }).click();
      await page.getByRole("listitem").filter({ hasText: LONG }).waitFor();
      await page.getByRole("tab", { name: "Ask" }).click();
      await page.getByLabel("Your question").fill("w".repeat(200));
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      await page.getByRole("list", { name: "Answers" }).getByText("I can only").waitFor();
      // The points of the pick go on the wall and the fan onto the points table.
      await site.bowl(...Array<"1">(12).fill("1"));
      await expect(page.locator("td", { hasText: LONG })).toBeAttached();
      await everyTab(page);
    });
  });
}
