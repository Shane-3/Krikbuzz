import { z } from "zod";

const GOOGLE = "https://generativelanguage.googleapis.com";
export const DECISION_MODEL = "gemini-decision-2";
const TIMEOUT_MS = 1_500;
export const WRITING_MODEL = "gemini-3.5-flash-lite";
/** A line must reach the fans within 5 s of its ball (M6.1). */
const WRITE_TIMEOUT_MS = 4_000;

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
  // The reference page says that a refusal comes here. In fact it comes as an error with status 400.
  prompt_feedback: z.object({ block_reason: z.string().optional() }).optional(),
  error: z.object({ code: z.union([z.string(), z.number()]).optional() }).optional(),
});
const CONTENT_REASONS = ["safety", "blocklist", "prohibited_content"];

/** The Decisions API, https://aistudio.google.com/docs/decisions-api. It can only score, never write. */
export function createGemini({ apiKey, model = DECISION_MODEL, baseUrl = GOOGLE }: { apiKey: string; model?: string; baseUrl?: string }): Decide {
  return async (input, questions) => {
    const { response, json } = await post(`${baseUrl}/v1beta/decisions`, apiKey, TIMEOUT_MS, {
      model,
      input,
      questions: Object.fromEntries(Object.entries(questions).map(([key, question]) => [key, { type: "noul", ...question }])),
    });
    // The errors here never quote the answer, which could repeat what a fan wrote.
    const body = Answer.safeParse(json);
    const reason = body.data?.error?.code ?? body.data?.prompt_feedback?.block_reason;
    if (CONTENT_REASONS.includes(String(reason))) return "refused";
    if (!response.ok) throw new Error(`Gemini answered ${String(response.status)}`);
    if (!body.success) throw new Error("Gemini sent an answer of another shape");
    const { answers } = body.data;
    return Object.fromEntries(
      Object.keys(questions).map((key) => {
        const answer = answers[key];
        if (answer === undefined) throw new Error(`Gemini left out the answer to "${key}"`);
        return [key, answer.noul];
      }),
    );
  };
}

/** Writes a short text about `input`, or rejects. The caller must check the text: it can hold anything. */
export type Write = (instructions: string, input: string) => Promise<string>;

const Written = z.object({
  status: z.string(),
  steps: z.array(z.object({ type: z.string(), content: z.array(z.object({ text: z.string().optional() })).optional() })),
});

/** The Interactions API, https://aistudio.google.com/docs/text-generation. */
export function createWriter({ apiKey, model = WRITING_MODEL, baseUrl = GOOGLE, timeoutMs = WRITE_TIMEOUT_MS }: { apiKey: string; model?: string; baseUrl?: string; timeoutMs?: number }): Write {
  return async (instructions, input) => {
    const { response, json } = await post(`${baseUrl}/v1beta/interactions`, apiKey, timeoutMs, {
      model,
      system_instruction: instructions,
      input,
      // More thinking took longer and used up the tokens before the text was written.
      generation_config: { thinking_level: "minimal", max_output_tokens: 100 },
      store: false,
    });
    if (!response.ok) throw new Error(`Gemini answered ${String(response.status)}`);
    const body = Written.safeParse(json);
    if (!body.success) throw new Error("Gemini sent an answer of another shape");
    if (body.data.status !== "completed") throw new Error("Gemini did not finish its text");
    const parts = body.data.steps.filter(({ type }) => type === "model_output").flatMap(({ content }) => content ?? []);
    return parts.map(({ text }) => text ?? "").join("").trim();
  };
}

async function post(address: string, apiKey: string, timeoutMs: number, body: unknown): Promise<{ response: Response; json: unknown }> {
  const response = await fetch(address, {
    method: "POST",
    // In a header, because addresses end up in logs.
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(body),
    // It covers reading the answer too, not only its start.
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { response, json: await response.json().catch(rethrowTimeout) };
}

/** What is not JSON becomes null and so another shape. A timeout keeps its own error. */
function rethrowTimeout(error: unknown): null {
  if (error instanceof SyntaxError) return null;
  throw error;
}
