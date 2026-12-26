import { expect, type Page } from "@playwright/test";
import { openMatch, PHONE, signUp, test } from "./site.js";

test.use({ viewport: PHONE });

/** Everything that moves or changes slowly from now on. */
async function watchMotion(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    document.addEventListener("transitionrun", ({ propertyName }) => seen.add(propertyName));
    document.addEventListener("animationstart", ({ animationName }) => seen.add(animationName));
  });
  return () => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen].sort());
}

for (const reducedMotion of ["reduce", "no-preference"] as const) {
  test.describe(`motion: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } });

    test(reducedMotion === "reduce" ? "nothing moves when a fan asks for less motion (M7.6)" : "otherwise the wall grows and the points rise, so the test above can fail", async ({ page, site }) => {
      await openMatch(page);
      await signUp(page);
      await page.getByRole("radio", { name: "Predict 6-10" }).click();
      await page.getByText("Your pick").waitFor();
      const motion = await watchMotion(page);
      // Three balls to end this over, and the six of the pick. It then stands with its points until the next ball.
      await site.bowl("4", "wicket", ...Array<"1">(7).fill("1"));
      await expect(page.getByText(/^Over 10 gave 6\. You picked 6-10/)).toBeVisible();
      // An animation reports itself a frame or two after the text is there.
      await page.waitForTimeout(500);
      // The outline of a wicket stays: it is held for a second and then gone, and nothing about it moves.
      const moves = (await motion()).filter((name) => name !== "wicket-hold");
      if (reducedMotion === "reduce") expect(moves).toEqual([]);
      else expect(moves).toEqual(expect.arrayContaining(["height", "points-rise"]));
    });
  });
}
