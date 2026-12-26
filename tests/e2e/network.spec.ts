import { expect } from "@playwright/test";
import { openMatch, PHONE, test } from "./site.js";

test.use({ viewport: PHONE });

test("a fan who loses the network sees when the score is from, and then every ball that was missed (M3.2, M7.2)", async ({ page, context, site }) => {
  await openMatch(page);
  const newest = page.getByRole("tabpanel").getByRole("listitem").first().locator("p").first();
  await context.setOffline(true);
  await expect(page.getByText(/^You are offline\. Score from \d/)).toBeVisible();
  const before = await newest.textContent();
  await site.bowl("4", "1", "6", "2", "0");
  expect(await newest.textContent()).toBe(before);

  await context.setOffline(false);
  await expect(page.getByText("Caught up: 5 balls")).toBeVisible();
  await expect(page.getByText(/You are offline/)).toBeHidden();
  await site.bowl("1");
  await expect(newest).not.toHaveText(before ?? "");
});
