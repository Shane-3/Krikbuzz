import { expect } from "@playwright/test";
import { openMatch, openTab, PHONE, test } from "./site.js";

test.use({ viewport: PHONE });

test("the scorecard moves with the match, and a match that ends becomes the last one", async ({ page, site }) => {
  await openMatch(page);
  await openTab(page, "Scorecard");
  const last = page.locator("details");
  await expect(last.locator("summary")).toHaveText("Last match: Match tied");

  const inPlay = page.getByRole("tabpanel").getByRole("heading", { level: 3 }).first();
  const before = Number(/ (\d+)\//.exec((await inPlay.textContent()) ?? "")?.[1]);
  await site.bowl("4");
  await expect(inPlay).toContainText(` ${String(before + 4)}/`);

  // The rest of the wickets end this match, and the ball after them starts the next.
  await site.bowl(...Array<"wicket">(8).fill("wicket"));
  await expect(last.locator("summary")).toHaveText(/^Last match: (Mariners|Falcons) won by \d+ runs?$/);
  await expect(last.getByRole("heading", { level: 3 })).toHaveCount(2);
});
