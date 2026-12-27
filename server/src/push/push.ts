import { battingSide, describeWicket, type BallMessage } from "@krikbuzz/shared";
import { importJWK, SignJWT } from "jose";
import { createECDH, hkdfSync } from "node:crypto";
import type pg from "pg";
import { ballsSince } from "../match/feed.js";

/** A wicket is old news after a minute, so a phone that is off then never hears of it. */
const TTL_S = 60;
const TIMEOUT_MS = 5_000;
/** How long a phone hears of wickets: a few matches, because one lasts only ten minutes. */
export const ALERTS_FOR_S = 7_200;
const AT_ONCE = 20;
/** The most phones for one match. Beyond it, the oldest keep theirs. */
const MAX_PHONES = 5_000;
/** The standard asks for a contact, and Apple refuses a message without one. It is no real address, because no one's own goes to these services unasked. */
const CONTACT = "mailto:web-push@example.com";

/** Of Chrome, Firefox, Safari and Edge. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

/** The server calls the address that a browser gives it, so any other address is refused. */
export function isPushService(endpoint: string): boolean {
  const url = URL.parse(endpoint);
  return url !== null && url.protocol === "https:" && url.port === "" && url.username === "" && url.password === "" && SERVICES.some((service) => service.test(url.hostname));
}

export interface Pusher {
  /** The public key, for the browser. */
  key: string;
  /** Knocks at each phone that asked, if the ball took a wicket. The ball must not wait for this. */
  onBall: (ball: BallMessage) => Promise<void>;
}

interface PusherOptions {
  pool: pg.Pool;
  /** The key pair is made from it, so both instances have the same one and there is no second secret to keep. */
  secret: string;
  onError: (error: unknown) => void;
}

/**
 * Web Push without content (RFC 8030, signed as RFC 8292 says). An empty message needs no encryption: it
 * only wakes the service worker of the page, which then asks this server what happened.
 */
export function createPusher({ pool, secret, onError }: PusherOptions): Pusher {
  const { key, privateJwk } = keysFrom(secret);
  const signingKey = importJWK(privateJwk, "ES256");

  async function knock(endpoint: string): Promise<void> {
    const { origin } = new URL(endpoint);
    try {
      const token = await new SignJWT().setProtectedHeader({ alg: "ES256", typ: "JWT" }).setAudience(origin).setSubject(CONTACT).setExpirationTime("1h").sign(await signingKey);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { authorization: `vapid t=${token}, k=${key}`, ttl: String(TTL_S), urgency: "high", topic: "wicket" },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 404 || response.status === 410) await forget(pool, endpoint);
      else if (!response.ok) throw new Error(`answered ${String(response.status)}`);
    } catch (error) {
      // Without the address: whoever has it can send to the phone.
      onError(new Error(`push to ${origin} failed: ${error instanceof Error ? error.message : "unknown error"}`));
    }
  }

  return {
    key,
    async onBall({ wicket, matchId }) {
      if (wicket === null) return;
      await pool.query("DELETE FROM push_subscriptions WHERE created_at < now() - make_interval(secs => $1)", [ALERTS_FOR_S]);
      const { rows } = await pool.query<{ endpoint: string }>("SELECT endpoint FROM push_subscriptions WHERE match_id = $1 ORDER BY created_at LIMIT $2", [matchId, MAX_PHONES]);
      const waiting = rows.map(({ endpoint }) => endpoint);
      const worker = async () => {
        for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) await knock(next);
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
    },
  };
}

function keysFrom(secret: string) {
  const pair = createECDH("prime256v1");
  pair.setPrivateKey(Buffer.from(hkdfSync("sha256", secret, "", "krikbuzz web push", 32)));
  // 65 bytes: a 4, then x and y.
  const point = pair.getPublicKey();
  const part = (from: number, to: number) => point.subarray(from, to).toString("base64url");
  return { key: point.toString("base64url"), privateJwk: { kty: "EC", crv: "P-256", x: part(1, 33), y: part(33, 65), d: pair.getPrivateKey().toString("base64url") } };
}

/** From now on for two hours and not for ever, so that nobody is woken for weeks by a match that never stops. Gives the round in play, or null if there is no such match. */
export async function remember(pool: pg.Pool, matchId: string, endpoint: string): Promise<number | null> {
  const { rows } = await pool.query<{ round: number }>(
    `INSERT INTO push_subscriptions (endpoint, match_id, round) SELECT $1, id, round FROM matches WHERE id = $2
     ON CONFLICT (endpoint) DO UPDATE SET match_id = excluded.match_id, round = excluded.round, created_at = now() RETURNING round`,
    [endpoint, matchId],
  );
  return rows[0]?.round ?? null;
}

export async function forget(pool: pg.Pool, endpoint: string): Promise<void> {
  await pool.query("DELETE FROM push_subscriptions WHERE endpoint = $1", [endpoint]);
}

export interface LastWicket {
  /** Such as "Vettath caught by Jathar off Lele". */
  text: string;
  /** Such as "Mariners 96/4 after 12.3 overs". */
  score: string;
}

/** The last wicket of the match in play, or null. Undefined if there is no such match. */
export async function lastWicket(pool: pg.Pool, matchId: string): Promise<LastWicket | null | undefined> {
  const match = await pool.query<{ home: string; away: string; seq: string | null }>(
    `SELECT home, away, (SELECT max(seq) FROM balls b WHERE b.match_id = m.id AND b.round = m.round AND b.wicket_kind IS NOT NULL) AS seq FROM matches m WHERE id = $1`,
    [matchId],
  );
  const [row] = match.rows;
  if (row === undefined) return undefined;
  if (row.seq === null) return null;
  // Through the engine, because only the engine counts a score.
  const ball = (await ballsSince(pool, matchId, Number(row.seq) - 1))?.balls[0];
  if (ball?.wicket == null) return null;
  const { runs, wickets, overs } = ball.score;
  return { text: describeWicket(ball.wicket, ball.bowler), score: `${row[battingSide(ball.round, ball.innings)]} ${String(runs)}/${String(wickets)} after ${overs} overs` };
}
