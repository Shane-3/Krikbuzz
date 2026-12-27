import { expect } from "@playwright/test";
import { openMatch, openTab, PHONE, test } from "./site.js";

test.use({ viewport: PHONE });

test("the page opens with no network, with the last scorecard and how old it is, and goes live when it is back (B1)", async ({ page, context, site }) => {
  await openMatch(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("page")).keys()).length)).toBeGreaterThanOrEqual(4);
  await site.bowl("4", "1");
  const newest = page.getByRole("tabpanel").getByRole("listitem").first();
  await expect(newest).toContainText("1 run.");

  await context.setOffline(true);
  await page.goto("about:blank");
  await page.goto("/");
  await expect(page.getByText(/^You are offline\. Score from \d/)).toBeVisible();
  await expect(newest).toContainText("1 run.");
  // Not the font of the phone: the page is whole.
  await expect.poll(() => page.evaluate(() => [...document.fonts].filter(({ unicodeRange }) => unicodeRange.includes("U+20-7E")).map(({ status }) => status))).toEqual(["loaded"]);
  await openTab(page, "Scorecard");
  await expect(page.getByRole("table").first()).toBeVisible();
  await expect(page.getByText(/^Last match: /)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("offline.png") });
  await openTab(page, "Chat");
  await expect(page.getByText("The chat did not load.")).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText(/You are offline/)).toBeHidden();
  await openTab(page, "Balls");
  await site.bowl("6");
  await expect(newest).toContainText("Six.");
});

test("a new version replaces the kept page on the next visit, and the old files go (B1)", async ({ page }) => {
  await openMatch(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("page")).keys()).length)).toBeGreaterThanOrEqual(4);
  await page.evaluate(async () => {
    const cache = await caches.open("page");
    await cache.put("/", new Response("<title>An old version</title>", { headers: { "content-type": "text/html" } }));
    await cache.put("/assets/index-old.js", new Response("old"));
  });
  await page.reload();
  await expect(page).toHaveTitle("Krikbuzz Live");
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("page")).keys()).some(({ url }) => url.endsWith("/assets/index-old.js")))).toBe(false);
  expect(await page.evaluate(async () => (await (await caches.open("page")).match("/"))?.text())).toContain("<title>Krikbuzz Live</title>");
});

test("a browser can install the page", async ({ page }) => {
  await openMatch(page);
  const manifest = (await (await page.request.get((await page.locator("link[rel=manifest]").getAttribute("href")) ?? "")).json()) as { name: string; display: string; start_url: string; icons: { src: string; sizes: string }[] };
  expect(manifest).toMatchObject({ name: "Krikbuzz Live", display: "standalone", start_url: "/" });
  expect(manifest.icons.map(({ sizes }) => sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  for (const { src } of manifest.icons) expect((await page.request.get(src)).headers()["content-type"]).toBe("image/png");
});
