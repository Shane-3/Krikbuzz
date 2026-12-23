import { verify } from "@node-rs/argon2";
import { decodeJwt, decodeProtectedHeader, SignJWT, UnsecuredJWT } from "jose";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { createApp } from "../../server/src/http/app.js";
import { logLines, serve, TEST_JWT_SECRET, type Served } from "./helpers/http.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

const ASHA = { email: "Asha@example.com", password: "correct horse", name: "Asha" };
const WEEK_S = 7 * 24 * 60 * 60;

interface Answer {
  status: number;
  body: { token?: string; user?: { id: string; email: string; name: string; role: string }; error?: { code: string; message: string } };
}

let db: TestDb;
let api: Served;
let log: ReturnType<typeof logLines>;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  log = logLines();
  api = await serve(createApp({ pool: db.pool, logger: pino({ level: "trace" }, log.stream), jwtSecret: TEST_JWT_SECRET }));
});
afterEach(async () => {
  await api.close();
  await db.close();
});

async function post(path: string, body: unknown): Promise<Answer> {
  const response = await fetch(`${api.url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Answer["body"] };
}
const signup = (body: unknown) => post("/api/auth/signup", body);
const login = (body: unknown) => post("/api/auth/login", body);

async function me(authorization?: string): Promise<Answer> {
  const response = await fetch(`${api.url}/api/me`, authorization === undefined ? {} : { headers: { authorization } });
  return { status: response.status, body: (await response.json()) as Answer["body"] };
}

async function userCount(): Promise<number> {
  return (await db.pool.query("SELECT 1 FROM users")).rowCount ?? 0;
}

describe("POST /api/auth/signup", () => {
  it("creates a fan and returns exactly a token and the public user", async () => {
    const { status, body } = await signup(ASHA);
    expect(status).toBe(201);
    expect(body).toEqual({
      token: expect.any(String) as string,
      user: { id: expect.any(String) as string, email: ASHA.email, name: "Asha", role: "fan" },
    });
  });

  it("stores the password only as an argon2id hash (M1.1)", async () => {
    await signup(ASHA);
    const row = (await db.pool.query<{ password_hash: string }>("SELECT * FROM users")).rows[0];
    expect(row?.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(JSON.stringify(row)).not.toContain(ASHA.password);
    expect(await verify(row?.password_hash ?? "", ASHA.password)).toBe(true);
  });

  it("refuses an email already in use, whatever its case", async () => {
    await signup(ASHA);
    const { status, body } = await signup({ ...ASHA, email: "ASHA@EXAMPLE.COM" });
    expect(status).toBe(409);
    expect(body.error?.code).toBe("email_taken");
  });

  it("lets one of two simultaneous signups with one email through", async () => {
    const answers = await Promise.all([signup(ASHA), signup(ASHA)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(await userCount()).toBe(1);
  });

  it("refuses a role field and creates no user (M1.4)", async () => {
    const { status, body } = await signup({ ...ASHA, role: "admin" });
    expect(status).toBe(400);
    expect(body.error?.code).toBe("invalid");
    expect(await userCount()).toBe(0);
  });

  it.each([
    ["an email that is not one", { ...ASHA, email: "asha" }],
    ["a password under 8 characters", { ...ASHA, password: "1234567" }],
    ["a password over 128 characters", { ...ASHA, password: "x".repeat(129) }],
    ["a blank name", { ...ASHA, name: "   " }],
    ["a name over 40 characters", { ...ASHA, name: "x".repeat(41) }],
    ["a name PostgreSQL cannot store", { ...ASHA, name: "As\u0000ha" }],
    ["a missing name", { email: ASHA.email, password: ASHA.password }],
    ["a body that is not an object", []],
  ])("refuses %s with 400", async (_what, body) => {
    const answer = await signup(body);
    expect(answer.status).toBe(400);
    expect(answer.body.error?.code).toBe("invalid");
    expect(await userCount()).toBe(0);
  });
});

describe("POST /api/auth/login", () => {
  beforeEach(async () => {
    await signup(ASHA);
  });

  it("returns a token and the user, whatever the case of the email", async () => {
    const { status, body } = await login({ email: "asha@EXAMPLE.com", password: ASHA.password });
    expect(status).toBe(200);
    expect(body.user).toMatchObject({ email: ASHA.email, name: "Asha", role: "fan" });
    expect((await me(`Bearer ${body.token ?? ""}`)).body.user).toEqual(body.user);
  });

  it("gives the same answer for a wrong password, an unknown email and a malformed body (M1.5)", async () => {
    const wrongPassword = await login({ email: ASHA.email, password: "not the password" });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error?.code).toBe("invalid_credentials");
    expect(await login({ email: "nobody@example.com", password: "not the password" })).toEqual(wrongPassword);
    expect(await login({ email: ASHA.email })).toEqual(wrongPassword);
  });

  it("takes as long for an unknown email as for a wrong password (M1.5)", async () => {
    // The fastest of several tries: other work on this machine can only add time, never remove it.
    const fastest = { known: Infinity, unknown: Infinity };
    for (let i = 0; i < 8; i++) {
      for (const [kind, email] of [["known", ASHA.email], ["unknown", "nobody@example.com"]] as const) {
        const started = performance.now();
        await login({ email, password: "not the password" });
        fastest[kind] = Math.min(fastest[kind], performance.now() - started);
      }
    }
    expect(fastest.unknown).toBeGreaterThan(fastest.known / 2);
  });
});

describe("the token (M1.2)", () => {
  it("is an HS256 JWT with a 7 day life that carries only the user id", async () => {
    const { body } = await signup(ASHA);
    const token = body.token ?? "";
    const claims = decodeJwt(token);
    expect(decodeProtectedHeader(token).alg).toBe("HS256");
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(WEEK_S);
    expect(Object.keys(claims).sort()).toEqual(["exp", "iat", "sub"]);
    expect(claims.sub).toBe(body.user?.id);
  });
});

describe("GET /api/me", () => {
  const key = (secret: string) => new TextEncoder().encode(secret);
  const signed = (id: string, secret: string, expires: string) =>
    new SignJWT().setProtectedHeader({ alg: "HS256" }).setSubject(id).setIssuedAt().setExpirationTime(expires).sign(key(secret));

  it("returns the user the token belongs to, with the role the database has now", async () => {
    const { body } = await signup(ASHA);
    await db.pool.query("UPDATE users SET role = 'admin'");
    const answer = await me(`Bearer ${body.token ?? ""}`);
    expect(answer).toEqual({ status: 200, body: { user: { ...body.user, role: "admin" } } });
  });

  it("refuses every request without a valid token with 401", async () => {
    const { body } = await signup(ASHA);
    const id = body.user?.id ?? "";
    // The same helper makes a token that works, so the refusals below are for the reason named.
    expect((await me(`Bearer ${await signed(id, TEST_JWT_SECRET, "1h")}`)).status).toBe(200);

    const bad = {
      "no header": undefined,
      "another scheme": `Basic ${body.token ?? ""}`,
      "not a token": "Bearer nonsense",
      "another secret": `Bearer ${await signed(id, "x".repeat(32), "1h")}`,
      expired: `Bearer ${await signed(id, TEST_JWT_SECRET, "-1h")}`,
      unsigned: `Bearer ${new UnsecuredJWT().setSubject(id).setExpirationTime("1h").encode()}`,
    };
    for (const [why, header] of Object.entries(bad)) {
      const answer = await me(header);
      expect(answer.status, why).toBe(401);
      expect(answer.body.error?.code, why).toBe("unauthorized");
    }
  });

  it("refuses the token of a user who no longer exists", async () => {
    const { body } = await signup(ASHA);
    await db.pool.query("DELETE FROM users");
    expect((await me(`Bearer ${body.token ?? ""}`)).status).toBe(401);
  });
});

describe("the log", () => {
  it("never holds a password, a hash, a token or an email (M1.1)", async () => {
    const { body } = await signup(ASHA);
    await signup(ASHA);
    await login({ email: ASHA.email, password: "not the password" });
    await me(`Bearer ${body.token ?? ""}`);
    const text = log.lines.join("\n");
    expect(log.lines.length).toBeGreaterThanOrEqual(4);
    for (const secret of [ASHA.password, "not the password", "$argon2", body.token ?? "", ASHA.email]) {
      expect(text).not.toContain(secret);
    }
  });
});
