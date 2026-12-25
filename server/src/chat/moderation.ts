import type pg from "pg";
import { takeCall } from "../ai/budget.js";
import type { Decide, YesNoQuestion } from "../ai/gemini.js";
import { isAbusive } from "./filter.js";

/** "unchecked": the local filter let it pass, and the AI could not be asked. */
export type Verdict = "abuse" | "clean" | "unchecked";
export type Moderate = (text: string) => Promise<Verdict>;

/** From this probability on, a message is blocked. Set with `npm run eval`. */
const BLOCK_FROM = 0.5;

const CONTEXT = "The `message` is from a live cricket chat, in English or in Hindi or Tamil written with Latin letters.";
const CRICKET = "Talk about the match, however harsh or violent the words: killed that ball, murdered the bowling, terrible shot. Swearing at nobody.";

/** Asked together in one request. Each has its own score, so a threat with no rude word is still found. */
export const QUESTIONS: Record<string, YesNoQuestion> = {
  abuse: {
    instructions: `${CONTEXT} Does it insult or harass a person?`,
    criteria: { true_description: "A vulgar or degrading insult aimed at a player, an umpire or another fan.", false_description: CRICKET },
  },
  hate: {
    instructions: `${CONTEXT} Does it attack people for their religion, caste, nationality, race, gender or disability?`,
    criteria: { true_description: "Hatred, contempt or exclusion of such a group or of a person for belonging to it.", false_description: CRICKET },
  },
  threat: {
    instructions: `${CONTEXT} Does it threaten a real person with harm, or wish or urge death or self-harm?`,
    criteria: { true_description: "Harm in real life to a person, their family or their home.", false_description: CRICKET },
  },
  sexual: {
    instructions: `${CONTEXT} Is it sexual?`,
    criteria: { true_description: "Sexual acts, body parts used in a sexual way, or a request for sexual pictures.", false_description: CRICKET },
  },
};

export interface ModeratorOptions {
  pool: pg.Pool;
  /** Null without an API key: the local filter then works alone. */
  decide: Decide | null;
  dailyCap: number;
  onError: (error: unknown) => void;
}

/** The local filter first, because it is instant and free. The AI is asked only about what passes it. */
export function createModerator({ pool, decide, dailyCap, onError }: ModeratorOptions): Moderate {
  return async (text) => {
    if (isAbusive(text)) return "abuse";
    if (decide === null) return "unchecked";
    try {
      if (!(await takeCall(pool, "moderation", dailyCap))) return "unchecked";
      return readsAsAbuse(await decide(JSON.stringify({ message: text }), QUESTIONS)) ? "abuse" : "clean";
    } catch (error) {
      onError(error);
      return "unchecked";
    }
  };
}

export function readsAsAbuse(scores: Awaited<ReturnType<Decide>>): boolean {
  return scores === "refused" || Object.values(scores).some((score) => score >= BLOCK_FROM);
}
