import { expect, type Locator, type Page } from "@playwright/test";
import { DESKTOP, fillAccount, openMatch, openTab, PHONE, TABS, test } from "./site.js";

/** What has the focus: its name, and what is wrong with how it looks. Null if nothing has it, or if it has been there before. */
function focused(page: Page): Promise<{ name: string; faults: string[] } | null> {
  return page.evaluate(async () => {
    const element = document.activeElement;
    if (element === null || element === document.body || element.hasAttribute("data-seen")) return null;
    element.setAttribute("data-seen", "");
    // The page has scrolled to it, and the fixed score comes or goes a moment later.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const label = element instanceof HTMLInputElement ? element.labels?.[0]?.textContent : null;
    // Without the number of balls, which goes up during a test on the live link.
    const name = (element.getAttribute("aria-label") ?? label ?? element.textContent).replace(/\d+ balls/, "the balls");
    const { outlineStyle, outlineWidth, outlineColor, outlineOffset } = getComputedStyle(element);
    const ring = `${outlineStyle} ${outlineWidth} ${outlineOffset} ${outlineColor}`;
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const at = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    const faults = [];
    if (ring !== "solid 3px 2px rgb(26, 34, 56)") faults.push(`ring: ${ring}`);
    if (top < 0 || bottom > innerHeight) faults.push(`outside the window: ${String(top)} to ${String(bottom)}`);
    else if (at === null || !(element.contains(at) || at.contains(element))) faults.push(`covered by ${at?.outerHTML.slice(0, 80) ?? "nothing"}`);
    // The first pixels under the ring, where a bar that sticks to the top of the window would hide it.
    const edge = document.elementFromPoint((left + right) / 2, top + 1);
    if (edge !== null && !element.contains(edge) && getComputedStyle(edge.closest("[aria-hidden]") ?? edge).position === "fixed") faults.push("its top is behind the fixed score");
    return { name, faults };
  });
}

/** Presses `key` until the focus leaves the page or starts again, and gives what had it on the way. */
async function walk(page: Page, key: "Tab" | "Shift+Tab"): Promise<{ name: string; faults: string[] }[]> {
  await page.evaluate(() => {
    for (const element of document.querySelectorAll("[data-seen]")) element.removeAttribute("data-seen");
  });
  const seen = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press(key);
    const now = await focused(page);
    if (now !== null) seen.push(now);
    // At first it may only come in from outside the page.
    else if (seen.length > 0) return seen;
  }
  throw new Error("the focus has no end");
}

/** By Tab alone, so that this also shows that the keyboard reaches it. */
async function tabTo(page: Page, to: Locator): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (await to.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${to.toString()}`);
}

for (const [device, viewport] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
  test.describe(`by keyboard on a ${device} (M7.3)`, () => {
    test.use({ viewport });

    test("Tab reaches everything, both ways, and the focus is always seen @live", async ({ page }) => {
      await openMatch(page);
      const names = TABS.filter((name) => name !== "Points" || viewport === PHONE);
      for (const name of names) {
        await openTab(page, name);
        // Tab goes on from the last click, so first back past the top of the page.
        await page.getByRole("button", { name: "Sign in" }).focus();
        await page.keyboard.press("Shift+Tab");
        const down = await walk(page, "Tab");
        const up = await walk(page, "Shift+Tab");
        expect([...down, ...up].filter(({ faults }) => faults.length > 0), name).toEqual([]);
        expect(up.map((step) => step.name).reverse(), name).toEqual(down.map((step) => step.name));
        // One stop for the bands and one for the tabs, whose others are reached with the arrow keys.
        const buttons = await page.evaluate(
          () => [...document.querySelectorAll("button, input, summary, a[href]")].filter((element) => element.checkVisibility() && !["radio", "tab"].includes(element.getAttribute("role") ?? "")).length,
        );
        expect(down, name).toHaveLength(buttons + 2);
      }
    });

    test("a fan picks, signs up, writes and asks without a mouse", async ({ page }) => {
      await openMatch(page);
      const { keyboard } = page;

      await tabTo(page, page.getByRole("radio", { name: "Predict 6-10" }));
      await keyboard.press("ArrowDown");
      await expect(page.getByRole("radio", { name: "Predict 0-5" })).toBeFocused();
      await keyboard.press("Enter");

      // The sheet keeps the focus inside, and Escape gives it back.
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      await keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(page.getByRole("radio", { name: "Predict 0-5" })).toBeFocused();

      await keyboard.press("Enter");
      await fillAccount(page, "Asha");
      await keyboard.press("Enter");
      await expect(sheet).toBeHidden();
      const mine = page.getByRole("radio", { name: "0-5" });
      await expect(mine).toBeChecked();
      await expect(mine).toBeFocused();

      await tabTo(page, page.getByRole("tab", { name: "Balls" }));
      await keyboard.press("ArrowRight");
      await keyboard.press("ArrowRight");
      await expect(page.getByRole("tab", { name: "Chat" })).toBeFocused();
      await tabTo(page, page.getByLabel("Your message"));
      await keyboard.type("Come on Mariners");
      await keyboard.press("Enter");
      await expect(page.getByRole("listitem").filter({ hasText: "Come on Mariners" })).toBeVisible();
      await expect(page.getByLabel("Your message")).toBeFocused();

      await keyboard.press("Shift+Tab");
      for (let i = 0; i < 3; i++) await keyboard.press("ArrowLeft");
      await expect(page.getByRole("tab", { name: "Ask" })).toBeFocused();
      await tabTo(page, page.getByRole("button", { name: "What is the score?" }).or(page.getByRole("tabpanel").getByRole("listitem").getByRole("button")).first());
      await keyboard.press("Enter");
      await expect(page.getByRole("list", { name: "Answers" }).getByText(/^From /)).toBeVisible();
    });
  });
}

test.describe("on a phone, with the score fixed at the top", () => {
  test.use({ viewport: PHONE });

  test("the score never hides what has the focus (M7.3)", async ({ page }) => {
    await openMatch(page);
    // A long page, scrolled so that the tabs are just behind the score.
    await page.getByRole("button", { name: /^Show all/ }).click();
    const balls = page.getByRole("tab", { name: "Balls" });
    await page.getByRole("radio", { name: "Predict 6-10" }).focus();
    await balls.evaluate((tab) => {
      scrollBy(0, tab.getBoundingClientRect().top - 4);
    });
    await page.keyboard.press("Tab");
    await expect(balls).toBeFocused();
    expect(await focused(page)).toEqual({ name: "Balls", faults: [] });
  });

  test("the score goes when the page is back at the top, even if it left and came back in one moment (M7.3)", async ({ page }) => {
    await page.addInitScript(() => {
      // The browser may report several changes in one call, oldest first. How often depends on how busy the phone is.
      window.IntersectionObserver = class extends IntersectionObserver {
        constructor(callback: IntersectionObserverCallback) {
          super((entries, observer) => {
            callback(entries, observer);
            // Only after the first report of the browser itself, which would put right what this one does.
            Object.assign(window, {
              leaveAndComeBack: () => {
                const change = (isIntersecting: boolean, top: number) => ({ isIntersecting, boundingClientRect: { top } }) as IntersectionObserverEntry;
                callback([change(false, -200), change(true, 100)], observer);
              },
            });
          });
        }
      };
    });
    await openMatch(page);
    await page.waitForFunction(() => "leaveAndComeBack" in window);
    await page.evaluate(() => {
      (window as unknown as { leaveAndComeBack: () => void }).leaveAndComeBack();
    });
    await page.waitForTimeout(200);
    await expect(page.locator("[aria-hidden=true].fixed")).toHaveCount(0);
  });
});
