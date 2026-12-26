import type { BallMessage, MatchEvent } from "@krikbuzz/shared";
import { test as base, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createCommentator } from "../../server/src/ai/commentary.js";
import { createSummarizer } from "../../server/src/ai/summary.js";
import { migrate, MIGRATIONS_DIR } from "../../server/src/db/migrate.js";
import { bowlNext } from "../../server/src/match/next-ball.js";
import type { AskedOutcome } from "../../server/src/match/odds.js";
import { announceOver } from "../../server/src/play/announce.js";
import { startTestApp } from "../integration/helpers/app.js";
import { bowlBalls } from "../integration/helpers/bowl-balls.js";
import { createTestDb } from "../integration/helpers/test-db.js";

const WEB_DIR = fileURLToPath(new URL("../../web/dist", import.meta.url));
/** Into the second innings of the second match, so the wall, the feed and the target are as full as on a real evening. */
const BALLS = 175;

export interface Site {
  url: string;
  /** Bowls these balls to everyone watching. Nothing else moves the match, so a test can take its time. */
  bowl: (...outcomes: AskedOutcome[]) => Promise<void>;
}

/** Each test has its own server and match. With BASE_URL, the page is the one there. */
export const test = base.extend<{ site: Site }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the names of the fixtures from this pattern
  site: async ({}, use) => {
    const live = process.env.BASE_URL;
    if (live !== undefined) {
      await use({ url: live, bowl: () => Promise.reject(new Error("a test never bowls on the live link")) });
      return;
    }
    if (!existsSync(WEB_DIR)) throw new Error("web/dist is missing: run npm run test:e2e, which builds it first");
    const db = await createTestDb();
    await migrate(db.pool, MIGRATIONS_DIR);
    const app = await startTestApp(db.pool, { webDir: WEB_DIR });
    const errors: unknown[] = [];
    const onError = (error: unknown) => errors.push(error);
    const tell = (event: MatchEvent) => {
      app.hub.tell(event);
      return Promise.resolve();
    };
    const publish = (ball: BallMessage) => {
      app.hub.publish(ball);
    };
    const noAi = { pool: db.pool, write: null, watched: () => Promise.resolve(false), dailyCap: 0, tell, onError };
    const { onBall } = createCommentator(noAi);
    const { onInningsEnd } = createSummarizer(noAi);
    const bowl: Site["bowl"] = async (...outcomes) => {
      for (const outcome of outcomes) {
        await bowlNext({ pool: db.pool, matchId: "demo", publish, onBall, onOverEnd: (ball) => announceOver(db.pool, ball, tell), onInningsEnd, onRoundEnd: tell, onError }, null, Math.random, outcome);
      }
    };
    // A short match first, all wickets, so that there is a last one.
    await bowl(...Array<"wicket">(20).fill("wicket"));
    const balls = await bowlBalls(db.pool, BALLS);
    for (const ball of balls) await onBall(ball);
    const endOfFirst = balls.findLast(({ innings }) => innings === 1);
    if (endOfFirst !== undefined) await onInningsEnd(endOfFirst);
    await use({ url: app.url, bowl });
    await app.close();
    await db.close();
    if (errors.length > 0) throw new Error("the match had errors", { cause: errors });
  },
  baseURL: async ({ site }, use) => {
    await use(site.url);
  },
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      // The browser reports every refused request here too, such as a wrong password.
      if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text());
    });
    await use(page);
    if (errors.length > 0) throw new Error(`the page had errors: ${errors.join("; ")}`);
  },
});

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1440, height: 900 };
export const TABS = ["Balls", "Scorecard", "Chat", "Points", "Ask"];

export async function openMatch(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("radiogroup").waitFor();
  // Sizes measured in the font of the system would say nothing.
  await page.evaluate(() => document.fonts.ready);
}

export async function signUp(page: Page, name = "Asha"): Promise<void> {
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "New here?" }).click();
  await fillAccount(page, name);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Sign out" }).waitFor();
}

export async function fillAccount(page: Page, name: string): Promise<void> {
  await page.getByLabel("Name in chat").fill(name);
  await page.getByLabel("Email").fill(`${crypto.randomUUID()}@example.com`);
  await page.getByLabel("Password, at least").fill("only-for-this-test");
}

/** Opens a tab. In the scorecard it opens the last match too, or nothing would check it. */
export async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole("tab", { name }).click();
  if (name !== "Scorecard") return;
  const last = page.locator("details");
  await last.waitFor();
  if ((await last.getAttribute("open")) === null) await last.locator("summary").click();
}
