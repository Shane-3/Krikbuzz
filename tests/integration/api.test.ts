import pg from "pg";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { createApp } from "../../server/src/http/app.js";
import { logLines, serve, TEST_JWT_SECRET, type Served } from "./helpers/http.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

let db: TestDb;
let api: Served;
let log: ReturnType<typeof logLines>;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  log = logLines();
  api = await serve(createApp({ pool: db.pool, logger: pino({ level: "info" }, log.stream), jwtSecret: TEST_JWT_SECRET }));
});
afterEach(async () => {
  await api.close();
  await db.close();
});

describe("GET /api/health", () => {
  it("answers 200 {status: ok}", async () => {
    const response = await fetch(`${api.url}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("sends the security headers from Helmet", async () => {
    const response = await fetch(`${api.url}/api/health`);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(response.headers.get("x-powered-by")).toBeNull();
  });
});

describe("GET /api/matches", () => {
  it("always includes the demo match", async () => {
    const response = await fetch(`${api.url}/api/matches`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { matches: { id: string }[] };
    expect(body.matches).toContainEqual({
      id: "demo",
      home: "Mariners",
      away: "Falcons",
      status: "live",
      round: 1,
      lastSeq: 0,
    });
  });
});

describe("errors", () => {
  it("answers an unknown path with 404 in the error format", async () => {
    const response = await fetch(`${api.url}/api/nothing-here`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "not_found", message: expect.any(String) as string } });
  });

  it("refuses a body over 10 KB with 413", async () => {
    const response = await fetch(`${api.url}/api/health`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(11 * 1024) }),
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: "too_large" } });
  });

  it("refuses broken JSON with 400", async () => {
    const response = await fetch(`${api.url}/api/health`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_json" } });
  });

  it("answers a fault with 500, logs it, and does not show its detail", async () => {
    const broken = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
    await broken.end();
    const faulty = await serve(createApp({ pool: broken, logger: pino({ level: "info" }, log.stream), jwtSecret: TEST_JWT_SECRET }));
    try {
      const response = await fetch(`${faulty.url}/api/matches`);
      expect(response.status).toBe(500);
      const text = await response.text();
      expect(JSON.parse(text)).toMatchObject({ error: { code: "internal" } });
      expect(text).not.toContain("pool");
      expect(log.lines.some((line) => line.includes("Cannot use a pool after calling end"))).toBe(true);
    } finally {
      await faulty.close();
    }
  });
});

describe("request log", () => {
  it("records each request without its headers, so a token is never written", async () => {
    await fetch(`${api.url}/api/health`, { headers: { authorization: "Bearer secret-token-123" } });
    const entry = log.lines.map((line) => JSON.parse(line) as Record<string, unknown>).find((e) => e.path === "/api/health");
    expect(entry).toMatchObject({ method: "GET", path: "/api/health", status: 200 });
    expect(log.lines.join("\n")).not.toContain("secret-token-123");
  });
});
