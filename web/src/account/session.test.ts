import { describe, expect, it, vi } from "vitest";
import { ApiError, type CallApi } from "../api.js";
import { createSession } from "./session.js";

const meera = { id: "u1", name: "Meera", email: "meera@example.com", role: "fan" };

function shelf(start: Record<string, string> = {}) {
  const items = new Map(Object.entries(start));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}
const answers = (value: unknown) => vi.fn(() => Promise.resolve(value)) as unknown as CallApi;
const fails = (status: number) => vi.fn(() => Promise.reject(new ApiError(status, "x", "No."))) as unknown as CallApi;

describe("the session", () => {
  it("starts signed out, and signs in with the token of the answer", async () => {
    const call = answers({ token: "t1", user: meera });
    const session = createSession(shelf(), call);
    expect(session.get()).toBeNull();
    const heard = vi.fn();
    session.subscribe(heard);
    await session.enter("login", { email: "meera@example.com", password: "secret-word" });
    expect(call).toHaveBeenCalledWith("/auth/login", { body: { email: "meera@example.com", password: "secret-word" } });
    expect(session.get()).toEqual({ token: "t1", user: { id: "u1", name: "Meera" } });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("is still there after a refresh, and keeps no email or password in the browser", async () => {
    const storage = shelf();
    await createSession(storage, answers({ token: "t1", user: meera })).enter("signup", { email: "meera@example.com", password: "secret-word", name: "Meera" });
    expect(createSession(storage, answers({})).get()?.user.name).toBe("Meera");
    expect([...storage.items.values()].join()).not.toMatch(/example\.com|secret-word/);
  });

  it.each(["not json", "null", '{"token":5}', '{"token":"t1"}', '{"token":"t1","user":{"id":"u1"}}'])("starts signed out if what was kept is damaged: %s", (kept) => {
    expect(createSession(shelf({ "krikbuzz.session": kept }), answers({})).get()).toBeNull();
  });

  it("works for this visit when the browser refuses to keep anything", async () => {
    const refuse = () => {
      throw new Error("SecurityError");
    };
    const session = createSession({ getItem: refuse, setItem: refuse, removeItem: refuse }, answers({ token: "t1", user: meera }));
    await session.enter("login", { email: "a", password: "b" });
    expect(session.get()?.token).toBe("t1");
    session.leave();
    expect(session.get()).toBeNull();
  });

  it("sends its token with every call", async () => {
    const call = answers({ token: "t1", user: meera });
    const session = createSession(shelf(), call);
    await session.enter("login", { email: "a", password: "b" });
    await session.call("/matches/demo/chat", { text: "hi" });
    expect(call).toHaveBeenLastCalledWith("/matches/demo/chat", { token: "t1", body: { text: "hi" } });
  });

  const signedIn = { "krikbuzz.session": '{"token":"old","user":{"id":"u1","name":"Meera"}}' };
  it("signs out when the server no longer knows the token", async () => {
    const storage = shelf(signedIn);
    const session = createSession(storage, fails(401));
    await expect(session.call("/me")).rejects.toMatchObject({ status: 401 });
    expect(session.get()).toBeNull();
    expect(storage.items.size).toBe(0);
  });

  it.each([0, 409, 429, 500])("stays signed in after error %i", async (status) => {
    const session = createSession(shelf(signedIn), fails(status));
    await expect(session.call("/me")).rejects.toMatchObject({ status });
    expect(session.get()?.token).toBe("old");
  });

  it("keeps a newer sign in when an answer to the old token comes late", async () => {
    let refuse: (error: Error) => void = () => undefined;
    const call = vi.fn((path: string) => (path === "/me" ? new Promise((_, reject) => (refuse = reject)) : Promise.resolve({ token: "new", user: meera }))) as unknown as CallApi;
    const session = createSession(shelf(signedIn), call);
    const late = session.call("/me").catch(() => undefined);
    await session.enter("login", { email: "a", password: "b" });
    refuse(new ApiError(401, "unauthorized", "Sign in to continue."));
    await late;
    expect(session.get()?.token).toBe("new");
  });
});
