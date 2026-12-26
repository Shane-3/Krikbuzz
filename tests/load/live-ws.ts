/**
 * M3.1, M2.7, M6.1: 50 fans watch for a minute, and 10 of them keep losing their connection. Every fan must get
 * every ball once and in order, each live ball within 1 s of its `ts`, with no more than 3 s between balls, and
 * one line of commentary for each ball within 5 s.
 *
 *   BASE_URL=https://... npm run test:live-ws
 *   MINUTES=15 BASE_URL=https://... npm run test:live-ws   long enough to see both breaks: between innings and matches
 */
import type { BallMessage } from "@krikbuzz/shared";
import { connectFan, type Fan } from "../integration/helpers/fan.js";
import { waitFor } from "../integration/helpers/wait.js";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const FANS = 50;
const UNSTEADY = 10;
const WATCH_MS = Number(process.env.MINUTES ?? 1) * 60_000;
const MAX_DELAY_MS = 1_000;
const MAX_GAP_MS = 3_000;
const MAX_LINE_MS = 5_000;

interface Watched {
  balls: BallMessage[];
  /** Only for balls bowled while connected. A replayed ball is old by nature. */
  delays: number[];
  /** The first ball bowled while connected. The line of an earlier one was sent before the fan came. */
  firstLive: number;
  /** The lines of commentary. A lost one is not sent again, so only a steady fan can miss none. */
  lines: { ballSeq: number; at: number }[];
  returns: number;
  /** Close codes of connections that the server or the network ended. */
  lost: number[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function latestSeq(): Promise<number> {
  const response = await fetch(`${BASE_URL}/api/matches`);
  const { matches } = (await response.json()) as { matches: { id: string; lastSeq: number }[] };
  const demo = matches.find((match) => match.id === "demo");
  if (demo === undefined) throw new Error("there is no demo match");
  return demo.lastSeq;
}

/**
 * How far the server's clock is ahead of this one. `ts` comes from the server, so without this a computer
 * that is 2 s out would fail a good server or pass a bad one. The Date header has whole seconds only, so
 * this asks until the second changes: at that moment the server's clock reads exactly that second.
 */
async function clockDifference(): Promise<{ ms: number; error: number }> {
  let before: { second: number; sent: number } | null = null;
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const sent = Date.now();
    const response = await fetch(`${BASE_URL}/api/health`);
    const received = Date.now();
    await response.arrayBuffer();
    const second = Date.parse(response.headers.get("date") ?? "");
    if (Number.isNaN(second)) throw new Error("the server sends no Date header");
    if (before?.second === second - 1_000) {
      // The change came after the last request left and before this answer arrived.
      return { ms: Math.round(second - (before.sent + received) / 2), error: Math.ceil((received - before.sent) / 2) };
    }
    before = { second, sent };
  }
  throw new Error("could not compare the clocks");
}

/** Watches until `until`, then stays for `last()`, so that every fan is asked for the same balls. */
async function watch(start: number, until: number, steady: boolean, last: () => Promise<number>): Promise<Watched> {
  const seen: Watched = { balls: [], delays: [], firstLive: 0, lines: [], returns: 0, lost: [] };
  const seq = () => seen.balls.at(-1)?.seq ?? start;

  const keep = (fan: Fan) => {
    const hello = fan.messages.find((message) => message.type === "hello");
    seen.firstLive = (hello?.ballSeq ?? 0) + 1;
    seen.balls.push(...fan.balls());
    seen.lines.push(...fan.lines());
    for (const { seq, delayMs } of fan.arrivals()) if (hello && seq > hello.ballSeq) seen.delays.push(delayMs);
  };

  for (;;) {
    const fan = connectFan(BASE_URL, `?matchId=demo&since=${String(seq())}`);
    const leaveAt = steady ? until : Math.min(until, Date.now() + 2_000 + Math.random() * 6_000);
    while (Date.now() < leaveAt && fan.closeCode() === null) await sleep(20);
    if (Date.now() >= until && fan.closeCode() === null) {
      const target = await last();
      await waitFor("the last ball", () => (fan.balls().at(-1)?.seq ?? seq()) >= target, 5_000).catch(() => undefined);
    }
    const code = fan.closeCode();
    if (code === null) await fan.close();
    else seen.lost.push(code);
    keep(fan);
    if (Date.now() >= until) return seen;
    seen.returns++;
    await sleep(500 + Math.random() * 3_000);
  }
}

const clock = await clockDifference();
const start = await latestSeq();
const until = Date.now() + WATCH_MS;
let final: Promise<number> | null = null;
const last = () => (final ??= latestSeq());
console.log(`${String(FANS)} fans on ${BASE_URL} for ${String(WATCH_MS / 1000)} s, from ball ${String(start)}`);

const fans = await Promise.all(Array.from({ length: FANS }, (_, i) => watch(start, until, i >= UNSTEADY, last)));
const end = await last();

const complete = fans.filter((fan) => {
  const seqs = fan.balls.map((ball) => ball.seq);
  return seqs.every((seq, i) => seq === start + 1 + i) && (seqs.at(-1) ?? 0) >= end;
}).length;
const raw = fans.flatMap((fan) => fan.delays).sort((a, b) => a - b);
const at = (share: number) => (raw[Math.ceil(raw.length * share) - 1] ?? Number.NaN) + clock.ms;
const times = (fans.at(-1)?.balls ?? []).map((ball) => Date.parse(ball.ts));
const gap = Math.max(...times.slice(1).map((time, i) => time - (times[i] ?? time)));
const breaks = (field: "innings" | "round") => (fans.at(-1)?.balls ?? []).filter((ball, i, all) => i > 0 && all[i - 1]?.[field] !== ball[field]).length;

/** The fans who never lost their connection. The balls of the last 5 s are left out, as their lines may still be on the way. */
const steady = fans.slice(UNSTEADY).filter((fan) => fan.returns === 0);
const waits = steady.flatMap(({ balls, firstLive, lines }) =>
  balls
    .filter((ball) => ball.seq >= firstLive && Date.parse(ball.ts) + MAX_LINE_MS <= (times.at(-1) ?? 0))
    .map((ball) => ({ seq: ball.seq, waits: lines.filter((line) => line.ballSeq === ball.seq).map((line) => line.at + clock.ms - Date.parse(ball.ts)) })),
);
const notOne = waits.filter((ball) => ball.waits.length !== 1);
const slowest = Math.max(...waits.flatMap((ball) => ball.waits));

const returns = fans.reduce((total, fan) => total + fan.returns, 0);
const lost = fans.flatMap((fan) => fan.lost);

const checks: [boolean, string][] = [
  [end > start && complete === FANS, `${String(complete)} of ${String(FANS)} fans got every ball from ${String(start + 1)} to ${String(end)}, once and in order`],
  [at(1) <= MAX_DELAY_MS, `delay: median ${String(at(0.5))} ms, 99% ${String(at(0.99))} ms, longest ${String(at(1))} ms (limit ${String(MAX_DELAY_MS)})`],
  [gap <= MAX_GAP_MS, `longest gap between balls: ${String(gap)} ms (limit ${String(MAX_GAP_MS)}), over ${String(breaks("innings"))} change(s) of innings and ${String(breaks("round"))} new match(es)`],
  [
    waits.length > 0 && notOne.length === 0 && slowest <= MAX_LINE_MS,
    `commentary: ${String(waits.length - notOne.length)} of ${String(waits.length)} balls seen live by ${String(steady.length)} steady fans have exactly one line, the slowest after ${String(slowest)} ms (limit ${String(MAX_LINE_MS)})${notOne.slice(0, 10).map(({ seq, waits }) => `; ball ${String(seq)} has ${String(waits.length)}`).join("")}`,
  ],
];
for (const [passed, text] of checks) console.log(`${passed ? "PASS" : "FAIL"}  ${text}`);
console.log(`      ${String(raw.length)} live deliveries, ${String(returns)} returns, connections lost: ${String(lost.length)}${lost.length > 0 ? ` (codes ${lost.join(", ")})` : ""}`);
console.log(
  `      the server clock is ${String(clock.ms)} ms ahead of this one (within ${String(clock.error)} ms); delays above include that, and the raw longest is ${String(raw.at(-1))} ms`,
);
process.exitCode = checks.every(([passed]) => passed) ? 0 : 1;
