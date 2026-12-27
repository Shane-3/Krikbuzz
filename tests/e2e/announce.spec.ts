import { expect } from "@playwright/test";
import { openMatch, test } from "./site.js";

test("a screen reader is told of every ball only if the fan asks for it, also after a reload (M7.4)", async ({ page, site }) => {
  await openMatch(page);
  const region = page.locator("p[aria-live=polite]").first();
  await site.bowl("2");
  await expect(page.getByRole("tabpanel").getByRole("listitem").first()).toContainText("2 runs.");
  await expect(region).not.toContainText("2 runs.");
  await page.getByRole("switch", { name: "Screen reader says every ball" }).click();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Screen reader says every ball" })).toBeChecked();
  await site.bowl("3");
  await expect(region).toContainText("3 runs.");
});
