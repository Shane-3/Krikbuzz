import { z } from "zod";

const GOOGLE = "https://generativelanguage.googleapis.com";
export const DECISION_MODEL = "gemini-decision-1";
const TIMEOUT_MS = 1_500;

export interface YesNoQuestion {
  instructions: string;
  criteria: { true_description: string; false_description: string };
}

/**
 * Asks yes or no questions about one input and gives the probability of yes for each. "refused" means
 * that Google would not read the input because of its content. Anything else that goes wrong rejects.
 */
export type Decide = (input: string, questions: Record<string, YesNoQuestion>) => Promise<Record<string, number> | "refused">;

const Answer = z.object({
  answers: z.record(z.string(), z.object({ noul: z.number().min(0).max(1) })).default({}),
  prompt_feedback: z.object({ block_reason: z.string().optional() }).optional(),
});
const CONTENT_REASONS = ["safety", "blocklist", "prohibited_content"];

/** The Decisions API, https://aistudio.google.com/docs/decisions-api. It can only score, never write. */
export function createGemini({ apiKey, model = DECISION_MODEL, baseUrl = GOOGLE }: { apiKey: string; model?: string; baseUrl?: string }): Decide {
  return async (input, questions) => {
    const response = await fetch(`${baseUrl}/v1beta/decisions`, {
      method: "POST",
      // In a header, because addresses end up in logs.
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        model,
        input,
        questions: Object.fromEntries(Object.entries(questions).map(([key, question]) => [key, { type: "noul", ...question }])),
      }),
      // It covers reading the answer too, not only its start.
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // The errors here never quote the answer, which could repeat what a fan wrote.
    if (!response.ok) throw new Error(`Gemini answered ${String(response.status)}`);
    const body = Answer.safeParse(await response.json().catch(rethrowTimeout));
    if (!body.success) throw new Error("Gemini sent an answer of another shape");
    const { answers, prompt_feedback: feedback } = body.data;
    if (feedback?.block_reason !== undefined && CONTENT_REASONS.includes(feedback.block_reason)) return "refused";
    return Object.fromEntries(
      Object.keys(questions).map((key) => {
        const answer = answers[key];
        if (answer === undefined) throw new Error(`Gemini left out the answer to "${key}"`);
        return [key, answer.noul];
      }),
    );
  };
}

/** What is not JSON becomes null and so another shape. A timeout keeps its own error. */
function rethrowTimeout(error: unknown): null {
  if (error instanceof SyntaxError) return null;
  throw error;
}
