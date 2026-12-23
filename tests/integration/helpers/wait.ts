/**
 * Polls until `check` returns true, or fails after `timeoutMs` with `what` in the message.
 * `context` is read only on a timeout, to say why, for example the errors an instance reported.
 */
export async function waitFor(
  what: string,
  check: () => boolean | Promise<boolean>,
  timeoutMs = 10_000,
  context: () => unknown = () => undefined,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`, { cause: context() });
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
