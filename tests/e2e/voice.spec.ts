import { expect, type Page } from "@playwright/test";
import { openMatch, openTab, PHONE, signUp, test } from "./site.js";

test.use({ viewport: PHONE });

/** Stands in for the speech service, which needs a voice and a network. `said` is what it hears; what the page says goes to `spoken`. */
async function fakeSpeech(page: Page, said: string): Promise<void> {
  await page.addInitScript((words) => {
    class Fake {
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() {
        setTimeout(() => this.onresult?.({ results: [Object.assign([{ transcript: words.slice(0, 7) }], { isFinal: false })] }), 100);
      }
      stop() {
        this.onresult?.({ results: [Object.assign([{ transcript: words }], { isFinal: true })] });
        this.onend?.();
      }
      abort() {
        this.onend?.();
      }
    }
    Object.assign(window, { SpeechRecognition: Fake, spoken: [] });
    window.speechSynthesis.speak = ({ text }) => {
      (window as unknown as { spoken: string[] }).spoken.push(text);
    };
  }, said);
}

test("a fan asks by voice, and hears the answer that is on the page (B2)", async ({ page }) => {
  await fakeSpeech(page, "who has the most runs");
  await openMatch(page);
  await signUp(page);
  await openTab(page, "Ask");
  const microphone = page.getByRole("button", { name: "Ask by voice" });
  await microphone.click();
  await expect(microphone).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Listening. Your browser turns it into text.")).toBeVisible();
  await expect(page.getByLabel("Your question")).toHaveValue("who has");
  await page.screenshot({ path: test.info().outputPath("voice.png") });
  await microphone.click();
  const answer = page.getByRole("list", { name: "Answers" }).getByRole("listitem").first().locator("p").nth(1);
  await expect(answer).toContainText("has the most runs");
  await expect(microphone).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken)).toEqual([await answer.textContent()]);
});

test("a question asked by voice before signing in is asked after it (B2)", async ({ page }) => {
  await fakeSpeech(page, "who has the most runs");
  await openMatch(page);
  await openTab(page, "Ask");
  const microphone = page.getByRole("button", { name: "Ask by voice" });
  await microphone.click();
  await microphone.click();
  await expect(page.getByRole("dialog")).toContainText("who has the most runs");
});

test("there is no microphone in a browser that cannot use it (B2)", async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    delete (window as { SpeechRecognition?: unknown }).SpeechRecognition;
  });
  await openMatch(page);
  await openTab(page, "Ask");
  await expect(page.getByLabel("Your question")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask by voice" })).toHaveCount(0);
});
