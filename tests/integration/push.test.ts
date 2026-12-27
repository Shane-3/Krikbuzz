import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { importJWK, jwtVerify } from "jose";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { createPusher, isPushService } from "../../server/src/push/push.js";
import { startTestApp, TEST_JWT_SECRET, type TestApp } from "./helpers/app.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

let db: TestDb;
let app: TestApp;
/** Stands in for the push services of Google, Mozilla, Apple and Microsoft. */
let service: Server;
let address: string;
let knocks: { path: string; headers: IncomingHttpHeaders; bytes: number }[];
let status: number;
let errors: unknown[];

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  app = await startTestApp(db.pool);
  [knocks, status, errors] = [[], 201, []];
  service = createServer((req, res) => {
    let bytes = 0;
    req.on("data", (chunk: Buffer) => (bytes += chunk.length));
    req.on("end", () => {
      knocks.push({ path: req.url ?? "", headers: req.headers, bytes });
      res.writeHead(status).end();
    });
  });
  await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${String((service.address() as AddressInfo).port)}`;
});
afterEach(async () => {
  await app.close();
  await new Promise((resolve) => service.close(resolve));
  await db.close();
});

const pusher = () => createPusher({ pool: db.pool, secret: TEST_JWT_SECRET, onError: (error) => errors.push(error) });
const post = (body: unknown, id = "demo") => fetch(`${app.url}/api/matches/${id}/push`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const FCM = "https://fcm.googleapis.com/fcm/send/abc";
const rows = async () => (await db.pool.query<{ endpoint: string; round: number }>("SELECT endpoint, round FROM push_subscriptions ORDER BY endpoint")).rows;
const subscribe = (path: string, round = 1, ago = "0 minutes") =>
  db.pool.query("INSERT INTO push_subscriptions (endpoint, match_id, round, created_at) VALUES ($1, 'demo', $2, now() - $3::interval)", [address + path, round, ago]);
/** With this seed the first ten balls hold a wicket. */
const withWicket = async () => {
  const balls = await bowlBalls(db.pool, 60, 632);
  const wicket = balls.find((ball) => ball.wicket !== null);
  if (wicket === undefined) throw new Error("no wicket");
  return { balls, wicket };
};

describe("asking for wickets (B3)", () => {
  it("is for two hours, can be repeated, and can be taken back", async () => {
    expect(await (await post({ endpoint: FCM, on: true })).json()).toEqual({ round: 1, seconds: 7_200 });
    expect((await post({ endpoint: FCM, on: true })).status).toBe(200);
    expect(await rows()).toEqual([{ endpoint: FCM, round: 1 }]);
    expect(await (await post({ endpoint: FCM, on: false })).json()).toEqual({ round: null, seconds: 0 });
    expect(await rows()).toEqual([]);
  });

  it("takes the address of a known push service only, so that nobody can make the server call another one", async () => {
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.evil.example/x", "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com:8443/x", "https://user@fcm.googleapis.com/x", "nonsense", `https://fcm.googleapis.com/${"x".repeat(1_100)}`, 5]) {
      expect([endpoint, (await post({ endpoint, on: true })).status]).toEqual([endpoint, 400]);
    }
    expect(["https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-pn1p.notify.windows.com/w/?token=x"].map(isPushService)).toEqual([true, true, true]);
    expect(await rows()).toEqual([]);
  });

  it("answers 404 for an unknown match, 400 without on, and 429 after 10 in a minute", async () => {
    expect((await post({ endpoint: FCM, on: true }, "nowhere")).status).toBe(404);
    expect((await post({ endpoint: FCM })).status).toBe(400);
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await post({ endpoint: FCM, on: true })).status);
    expect(statuses.at(-1)).toBe(429);
  });

  it("gives the public key that the browser needs, the same on every instance", async () => {
    const { key } = (await (await fetch(`${app.url}/api/push/key`)).json()) as { key: string };
    expect(key).toBe(pusher().key);
    const bytes = Buffer.from(key, "base64url");
    expect([bytes.length, bytes[0]]).toEqual([65, 4]);
    expect(key).not.toBe(createPusher({ pool: db.pool, secret: "another-secret-of-32-characters-or-more", onError: () => undefined }).key);
  });
});

describe("when a wicket falls (B3)", () => {
  it("knocks once at every phone that asked, signed, and with nothing in it", async () => {
    await subscribe("/a");
    await subscribe("/b");
    const { balls, wicket } = await withWicket();
    const { onBall, key } = pusher();
    for (const ball of balls.filter((ball) => ball.wicket === null)) await onBall(ball);
    expect(knocks).toEqual([]);
    await onBall(wicket);
    expect(knocks.map(({ path }) => path).sort()).toEqual(["/a", "/b"]);
    const [{ headers, bytes }] = knocks as [(typeof knocks)[number]];
    expect([bytes, headers.ttl, headers.topic, headers.urgency]).toEqual([0, "60", "wicket", "high"]);
    const [, token = "", k] = /^vapid t=(.+), k=(.+)$/.exec(headers.authorization ?? "") ?? [];
    expect(k).toBe(key);
    const point = Buffer.from(key, "base64url");
    const publicKey = await importJWK({ kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") }, "ES256");
    const { payload } = await jwtVerify(token, publicKey, { audience: address });
    expect(payload.sub).toBe("mailto:web-push@example.com");
    expect((payload.exp ?? 0) - Date.now() / 1000).toBeLessThan(24 * 3600);
    expect(errors).toEqual([]);
  });

  it("goes on in the next match, because a match lasts only ten minutes, and ends after two hours", async () => {
    await subscribe("/earlier-match", 0, "119 minutes");
    await subscribe("/too-long-ago", 1, "121 minutes");
    const { wicket } = await withWicket();
    await pusher().onBall(wicket);
    expect(knocks.map(({ path }) => path)).toEqual(["/earlier-match"]);
    expect((await rows()).map(({ endpoint }) => endpoint)).toEqual([`${address}/earlier-match`]);
  });

  it("starts the two hours again for a phone that asks again", async () => {
    await db.pool.query("INSERT INTO push_subscriptions (endpoint, match_id, round, created_at) VALUES ($1, 'demo', 1, now() - interval '3 hours')", [FCM]);
    await post({ endpoint: FCM, on: true });
    expect((await db.pool.query("SELECT 1 FROM push_subscriptions WHERE created_at > now() - interval '1 minute'")).rowCount).toBe(1);
  });

  it("forgets a phone that is gone", async () => {
    await subscribe("/gone");
    const { wicket } = await withWicket();
    status = 410;
    await pusher().onBall(wicket);
    expect(knocks.map(({ path }) => path)).toEqual(["/gone"]);
    expect(await rows()).toEqual([]);
  });

  it("keeps a phone whose service only fails, and does not fail the ball", async () => {
    await subscribe("/busy");
    const { wicket } = await withWicket();
    status = 503;
    await pusher().onBall(wicket);
    expect([(await rows()).length, errors.length]).toEqual([1, 1]);
    // The address is a secret of the fan: whoever has it can send to the phone.
    expect(String(errors[0])).not.toContain("/busy");
  });

  it("tells a phone that asks what the last wicket of the match was", async () => {
    const wicketOf = async (id = "demo") => fetch(`${app.url}/api/matches/${id}/wicket`);
    expect(await (await wicketOf()).json()).toEqual({ wicket: null });
    const { balls } = await withWicket();
    const last = balls.findLast((ball) => ball.wicket !== null);
    const { wicket } = (await (await wicketOf()).json()) as { wicket: { text: string; score: string } };
    expect(wicket.text).toMatch(/ (bowled|caught|lbw|stumped|run out)/);
    expect(wicket.score).toContain(`${String(last?.score.runs)}/${String(last?.score.wickets)}`);
    expect(wicket.score).toMatch(/^(Mariners|Falcons) /);
    expect((await wicketOf("nowhere")).status).toBe(404);
  });
});
