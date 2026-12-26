import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, callApi } from "./api.js";

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers }))));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("callApi", () => {
  it("sends the token and the body, and gives back the answer", async () => {
    answer(201, { message: 1 });
    expect(await callApi("/chat", { token: "abc", body: { text: "hi" } })).toEqual({ message: 1 });
    const [path, init] = vi.mocked(fetch).mock.calls[0] ?? [];
    expect(path).toBe("/api/chat");
    expect(init).toMatchObject({ method: "POST", body: '{"text":"hi"}', headers: { authorization: "Bearer abc", "content-type": "application/json" } });
  });

  it("reads without a body or a token", async () => {
    answer(200, {});
    await callApi("/matches");
    expect(vi.mocked(fetch).mock.calls[0]?.[1]).toMatchObject({ method: "GET", headers: {} });
  });

  it("turns an error of the contract into its code, words and waiting time", async () => {
    answer(429, { error: { code: "rate_limited", message: "Too many messages." } }, { "retry-after": "6" });
    await expect(callApi("/chat")).rejects.toMatchObject({ status: 429, code: "rate_limited", message: "Too many messages.", retryAfterS: 6 });
  });

  it("has words of its own for an answer that is not ours, such as a proxy's error page", async () => {
    answer(502, "<html>Bad Gateway</html>");
    const error: unknown = await callApi("/chat").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, code: "unreadable", message: "The server did not answer properly. Try again." });
  });

  it("says that there is no connection when nothing answers", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(callApi("/chat")).rejects.toMatchObject({ status: 0, code: "no_connection", message: "No connection. Try again when you are back online." });
  });
});
