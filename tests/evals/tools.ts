export interface Setup {
  apiKey: string;
  model: string;
}

/** Google's free limit is 200 requests and 50,000 tokens a minute. */
const AT_ONCE = 4;

/** Runs `check` on every item, a few at a time, and keeps their order. */
export async function eachOf<T, R>(items: readonly T[], check: (item: T) => Promise<R>, pauseMs = 0): Promise<R[]> {
  const results: R[] = [];
  const waiting = [...items.entries()];
  const worker = async () => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      const [i, item] = next;
      results[i] = await check(item);
      if (pauseMs > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

export const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

/** Such as "90 lines (half within 210 ms, 95% within 400 ms)". */
export function times(ms: readonly number[]): string {
  const sorted = [...ms].sort((a, b) => a - b);
  const at = (share: number) => `${String(Math.round(sorted[Math.floor(sorted.length * share)] ?? 0))} ms`;
  return `${String(sorted.length)} lines (half within ${at(0.5)}, 95% within ${at(0.95)})`;
}
