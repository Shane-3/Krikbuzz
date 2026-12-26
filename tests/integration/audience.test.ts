import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import { afterEach, beforeEach, expect, it } from "vitest";
import { isWatched, reportFans } from "../../server/src/live/audience.js";
import { REDIS_DOWN, testRedis } from "./helpers/app.js";
import { waitFor } from "./helpers/wait.js";

let redis: Redis;
let name: string;
beforeEach(async () => {
  redis = await testRedis();
  name = randomUUID();
});
afterEach(() => {
  redis.disconnect();
});

it("a fan on any instance counts, until a while after the last one leaves", async () => {
  let fans = 0;
  const reports = [() => 0, () => fans].map((count) => reportFans({ redis, name, count, everyMs: 20, onError: () => undefined }));
  expect(await isWatched(redis, name)).toBe(false);
  fans = 1;
  await waitFor("the fan to count", () => isWatched(redis, name));
  fans = 0;
  await waitFor("the fan to be forgotten", async () => !(await isWatched(redis, name)));
  for (const report of reports) report.stop();
});

it("reports a Redis that is down, and carries on", async () => {
  const down = await testRedis(REDIS_DOWN);
  const errors: unknown[] = [];
  const report = reportFans({ redis: down, name, count: () => 1, everyMs: 20, onError: (error) => errors.push(error) });
  await waitFor("two reports", () => errors.length > 1);
  report.stop();
  down.disconnect();
});
