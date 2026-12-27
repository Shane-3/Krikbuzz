import { z } from "zod";

const GOOGLE = "https://generativelanguage.googleapis.com";
export const DECISION_MODEL = "gemini-decision-2";
const TIMEOUT_MS = 1_500;
export const WRITING_MODEL = "gemini-3.5-flash-lite";
/** As quick, and with a free limit of its own. */
export const SECOND_WRITING_MODEL = "gemini-3.1-flash-lite";
/** Google's open model: a wide free limit, but often busy. It says so within half a second, so another model can still be asked. */
export const OPEN_WRITING_MODEL = "gemma-4-26b-a4b-it";
/** A line must reach the fans within 5 s of its ball (M6.1), and two models may be asked for it, the open one and another. */
export const OPEN_WRITE_TIMEOUT_MS = 1_500;
const WRITE_TIMEOUT_MS = 3_000;

export interface YesNoQuestion {
  instructions: string;
  criteria: { true_description: string; false_description: string };
}

/**
 * Asks yes or no questions about one input and gives the probability of yes for each. "refused" means
 * that Google would not read the input because of its content. Anything else that goes wrong rejects.
 */
export type Decide = (input: string, questions: Record<string, YesNoQuestion>) => Promise<Record<string, number> | "refused">;

export interface ChoiceQuestion {
  instructions: string;
  /** What each option means. It always chooses one, so "none of these" must be an option too. */
  options: Record<string, string>;
}

/** The option chosen, and how sure it is, from 0 to 1. The caller must check the option: it is text from outside. */
export interface Choice {
  choice: string;
  confidence: number;
}

/** Chooses one option for each question about one input. "refused" and rejections are as for Decide. */
export type Choose = (input: string, questions: Record<string, ChoiceQuestion>) => Promise<Record<string, Choice> | "refused">;

const Share = z.number().min(0).max(1);
const YesNoAnswer = z.object({ noul: Share }).transform(({ noul }) => noul);
const ChoiceAnswer = z.object({ choice: z.string(), confidence: Share });
const Decided = z.object({
  answers: z.record(z.string(), z.unknown()).default({}),
  // The reference page says that a refusal comes here. In fact it comes as an error with status 400.
  prompt_feedback: z.object({ block_reason: z.string().optional() }).optional(),
  error: z.object({ code: z.union([z.string(), z.number()]).optional() }).optional(),
});
const CONTENT_REASONS = ["safety", "blocklist", "prohibited_content"];

interface DecisionOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
}

/** The Decisions API, https://aistudio.google.com/docs/decisions-api. It can only score, never write. */
export function createGemini(options: DecisionOptions): Decide {
  return (input, questions) => decisions(options, input, mapValues(questions, (question) => ({ type: "noul", ...question })), YesNoAnswer);
}

/** The same API, choosing from a list. */
export function createChooser(options: DecisionOptions): Choose {
  return (input, questions) => decisions(options, input, mapValues(questions, ({ instructions, options: criteria }) => ({ type: "choice", instructions, criteria })), ChoiceAnswer);
}

async function decisions<T>({ apiKey, model = DECISION_MODEL, baseUrl = GOOGLE }: DecisionOptions, input: string, questions: Record<string, object>, shape: z.ZodType<T>): Promise<Record<string, T> | "refused"> {
  const { response, json } = await post(`${baseUrl}/v1beta/decisions`, apiKey, TIMEOUT_MS, { model, input, questions });
  // The errors here never quote the answer, which could repeat what a fan wrote.
  const body = Decided.safeParse(json);
  const reason = body.data?.error?.code ?? body.data?.prompt_feedback?.block_reason;
  if (CONTENT_REASONS.includes(String(reason))) return "refused";
  if (!response.ok) throw new Error(`Gemini answered ${String(response.status)}`);
  if (!body.success) throw new Error("Gemini sent an answer of another shape");
  const { answers } = body.data;
  return mapValues(questions, (_question, key) => {
    const answer = shape.safeParse(answers[key]);
    if (!answer.success) throw new Error(`Gemini left out the answer to "${key}", or gave it another shape`);
    return answer.data;
  });
}

function mapValues<A, B>(record: Record<string, A>, change: (value: A, key: string) => B): Record<string, B> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value, key)]));
}

/** Writes a short text about `input`, or rejects. The caller must check the text: it can hold anything. */
export type Write = (instructions: string, input: string) => Promise<string>;

const Written = z.object({
  status: z.string(),
  steps: z.array(z.object({ type: z.string(), content: z.array(z.object({ text: z.string().optional() })).optional() })),
});

interface WriterOptions extends DecisionOptions {
  timeoutMs?: number;
  maxTokens?: number;
}

/** The Interactions API, https://aistudio.google.com/docs/text-generation. */
export function createWriter({ apiKey, model = WRITING_MODEL, baseUrl = GOOGLE, timeoutMs = WRITE_TIMEOUT_MS, maxTokens = 100 }: WriterOptions): Write {
  return async (instructions, input) => {
    const { response, json } = await post(`${baseUrl}/v1beta/interactions`, apiKey, timeoutMs, {
      model,
      system_instruction: instructions,
      input,
      // More thinking took longer and used up the tokens before the text was written.
      generation_config: { thinking_level: "minimal", max_output_tokens: maxTokens },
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
