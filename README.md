# Krikbuzz Live

A real-time cricket match centre. Test logins and feature status will be added as each part is built.

## Setup

Needs Node 26 and Docker.

```bash
npm install
cp .env.example .env      # local values only; they work with docker-compose.yml
npm run db:up             # PostgreSQL on port 5433 and Redis on 6379, this machine only
npm run db:migrate
npm run check             # types, lint, unit and integration tests
npm run dev               # the API on http://localhost:3000 and the live match, restarting on change
```

Integration tests create and use a separate `krikbuzz_test` database, so they never touch development data.

## Deployment

Live: https://16-4-133-124.sslip.io (API and WebSocket so far; the web app is still to come)

One AWS server runs `deploy/compose.yml`: Caddy for HTTPS, two copies of the app, PostgreSQL, Redis and a daily backup. On a new server with Docker:

```bash
git clone https://github.com/Shane-3/Krikbuzz.git krikbuzz && cd krikbuzz
cp deploy/.env.example deploy/.env    # then put real values in it
sh deploy/release.sh
```

For a new version: `git pull && sh deploy/release.sh`. It restarts one copy of the app at a time, so the match goes on and fans lose no balls.

## AI usage log

| Date | Part | What AI did | What Shane changed or decided |
|---|---|---|---|
| 2026-12-22 | Project skeleton | Wrote the npm workspace, strict TypeScript config, Vitest and ESLint config, Docker Compose for PostgreSQL and Redis, `.env.example`, and failing stubs for scripts not built yet. Found that typescript-eslint does not support TypeScript 7 and that the machine runs Node 26 | Chose Node 26 everywhere and TypeScript 6.0.3 with typescript-eslint; ARCHITECTURE.md updated to match |
| 2026-12-23 | Cricket engine piece 1 (M2.3 to M2.5) | Proposed the `byeType` field for byes off a no-ball; wrote the failing tests, then `applyBall`, `formatOvers`, `runRate` and delivery checks; found and fixed a NULL gap in a schema CHECK by running it on PostgreSQL 19 | Asked for every extra type to be supported, not limited; chose 2 decimal run rate and a hand-written seeded generator over fast-check; left out penalty runs |
| 2026-12-23 | Cricket engine piece 2 (M2.6) | Wrote the failing tests, then batter, bowler and extras figures, the Mulberry32 generator and a 1,000-innings property test; added the "no-ball without byes has exactly 1 extra" check, run on PostgreSQL 19; proved the property test fails on a planted bug | Approved the plan and the extra no-ball check |
| 2026-12-23 | Folder structure | Found build output beside source, a duplicated test helper and a path in CLAUDE.md that did not match the code; moved files, updated links and ARCHITECTURE.md §3 | Asked for a tidy structure; chose to move the planning documents into `docs/` and to update CLAUDE.md to `shared/src/engine` |
| 2026-12-23 | Cricket engine piece 3a (M2 rules) | Wrote the failing tests, then strike rotation, the crease check (gaps filled only by new batters), one bowler per over, no consecutive overs and a 4-over limit; moved the property test onto these rules; proved the strike tests fail on a planted bug | Approved the plan, including the catch and run out simplifications |
| 2026-12-23 | Cricket engine piece 3b (M2 rules) | Wrote the failing tests, then free hit, possible wickets for each delivery, innings end (10 wickets, 20 overs, target) and three more impossible deliveries, with matching schema checks run on PostgreSQL 19; made half the property-test innings chases; proved the free hit test fails on a planted bug | Approved the plan; answered the explain-back on strike after a catch off the last ball |
| 2026-12-23 | Server S1: migrations | Set up the server workspace, wrote failing integration tests, then the migration runner with an advisory lock, `001_init.sql` from Appendix A, `npm run db:migrate`, a test database with one schema per test, and repeatable schema check tests; proved the race test fails without the lock | Approved pg, @types/pg and tsx; the plan of five server slices |
| 2026-12-23 | Server S2: ball transaction (M2.1, M2.2) | Wrote failing integration tests, then `storeBall` (one transaction: fenced UPDATE of `last_seq`, then INSERT) and `bowl` (commit, then publish); planted two bugs to check the tests, which showed the commit-before-publish test was too weak, and strengthened it | Approved the S2 plan |
| 2026-12-24 | Server S3: simulator (M2.7 groundwork) | Wrote failing tests over 2,000 seeded matches, then the simulator, odds and two fictional sides; tuned the odds from measured figures (241.9 deliveries a match, overs 31.3/43.8/24.9%); found its own wrong claim about choosing bowlers and added a five-bowler test that fails with random choice | Asked Claude to commit and push from now on, with no co-author line |
| 2026-12-24 | Server S4a: rounds and restart (M2.2, M2.7) | Wrote failing tests, then `matchResult` in the engine, the `demo` seed migration, `rebuildMatch` (stored balls back through the engine) and `finishRound` (result, scorecard, next round, in one transaction); planted bugs showed the repeat-finish test was too weak, and strengthened it | Approved the S4a plan |
| 2026-12-24 | Server S4b: live loop and leader election (M2.2, M2.7) | Wrote failing integration tests, then `startElection` (`pg_try_advisory_lock` on a connection of its own) and `startLive` (one ball a tick, timed from the plan so delays do not add up; reload from the database after any failed store; no pause between rounds); a flaky takeover test showed the killed instance could win the lock back, so the test now models a crash; a planted bug showed the one-leader test was too weak, and strengthened it | Approved the S4b plan |
| 2026-12-24 | Server S5a: the app and its first routes (M2, section 1) | Wrote failing tests over real HTTP, then the Express app with Helmet, a 10 KB body limit, a request log without headers, the error format, `/api/health`, `/api/matches` and the process entry point; planted two bugs, and both were caught | Agreed to try for the lock every 250 ms; approved express, zod, pino and helmet; split S5 into two parts |
| 2026-12-24 | Server S5b: ball messages and the balls endpoint (section 1, M3.2 groundwork) | Wrote failing tests, then the shared ball message (score read from the engine), `inningsOf` for the last ball of an innings, `ballsSince` (each round run through the engine from its first ball) and `GET /api/matches/:id/balls?since=` with Zod; the test compares the endpoint with each ball as it was bowled, over a round boundary; planted two bugs, and both were caught | Approved S5b; agreed to drop Supertest from ARCHITECTURE.md |
| 2026-12-24 | Server M1a: signup, login and /api/me (M1.1, M1.2, M1.4, M1.5) | Wrote failing tests, then argon2id hashing, 7 day HS256 tokens that carry only the user id, strict signup input, one answer and one duration for every failed login, and `requireUser`, which reads the user from the database on every call; planted four bugs, and all were caught | Approved M1a, @node-rs/argon2 and jose; decided that `ball` counts every delivery in the over |
| 2026-12-24 | Server M1b: login and signup limits (M1.6) | Wrote failing tests, then a sliding window limiter as one Redis script, a client that fails fast, and the 429 answer with `Retry-After`; a try is counted before the password is checked and given back on success; planted six bugs in two rounds, and all were caught | Approved ioredis; decided that fans can still log in when Redis is down |
| 2026-12-24 | Server M3a: WebSocket hub and replay on one instance (M3.2, M3.3) | Wrote failing tests, including balls bowled at the exact moment of a replay and 200 random reconnects during a live match, then the hub (queue, replay, send the queue, go live), `/ws` and the close codes; planted bugs in two rounds, including subscribing after the read, and all were caught | Approved ws; moved the admin route to after the hub, because the plan was a day behind |
| 2026-12-24 | Server M3b: two instances through Redis (M3.6, G1) | Wrote failing tests, then the Redis bus and a relay that passes balls on only in order and reads lost ones from PostgreSQL; simplified the relay after lint pointed at its flags; planted bugs in two rounds, and all were caught; killed the leading server of two and measured the gap | Found that the DigitalOcean credit had ended and checked the AWS account; approved the four WebSocket decisions |
| 2026-12-24 | First deployment | Wrote the ARM image, the production Docker Compose file, the Caddy settings and the release script; installed Docker on the server; tested the live link from outside, with 10 fans watching while both copies of the app restarted | Created the AWS server, its address and its key |
| 2026-12-24 | Server M3c: slow, dead and excess connections, and the 50-client test (M3.1, M3.4, M3.5) | Wrote failing tests with a client that stops reading and never answers a ping, then the 1 MB limit, the ping and the limit per address; found that a ping every 30 s could take 90 s to notice a dead connection, against a limit of 60 s, and changed it to 15 s; a planted bug showed that nothing tested a fan who is only a little behind, and added that test; wrote `npm run test:live-ws`, which corrects for a wrong clock on the computer that runs it | Approved the M3c plan |
| 2026-12-24 | Server M3d: retention (section 1, M2.7) | Wrote failing tests, then `dropOldRounds`, `truncated` on REST and `reset` on the WebSocket for a fan who was away too long; a test makes the clean-up slow and then fail, and the match bowls on; planted seven bugs: six were caught, and the seventh showed that a wait on stopping was not needed, so it was removed | Approved deleting balls older than 6 rounds on the live server |
| 2026-12-24 | Backup after a reboot | Found on the live server that the backup had run before PostgreSQL was ready and would wait a day to try again; proved it with a dump that fails once, then made it try again after 5 minutes | |
| 2026-12-24 | Server M4a: predictions and their lock (M4.1, M4.2) | Wrote failing tests, then `POST /api/matches/:id/predictions`; one test holds a ball half stored and checks that a prediction waits and is then refused, another starts 40 overs while fans predict and has the database check that nothing is added late; planted eight bugs, and all were caught; measured that over 1,000 predictions a second delay a ball by up to 262 ms, inside the 500 ms to spare | Approved M4a, and predictions before the admin endpoint |
| 2026-12-24 | Server M4b: scoring and the leaderboard (M4.3, M4.4, part of M4.5) | Wrote failing tests, then the runs of an over in the engine, scoring inside the ball transaction, void picks for overs never bowled, and `GET /api/matches/:id/leaderboard`; one test plays a whole match and works out all 40 results again from the published balls; planted 13 bugs, and all were caught | Approved M4b |
| 2026-12-24 | Server M4c: results and leaderboard to every fan (M4.5) | Wrote failing tests, then a second Redis channel for messages that are not balls, `prediction_result` and `leaderboard` after each over, and `GET /api/matches/:id/predictions/me`; planted eight bugs, and one showed that the order of the two messages was not tested, so that was added | Approved M4c, with the result sent to everyone so the WebSocket needs no login; had the test accounts deleted from the live server |
| 2026-12-25 | Server M5a: chat and its limit (M5.1, M5.2) | Wrote failing tests, then `POST` and `GET /api/matches/:id/chat`, sending through Redis to fans on both instances, and 5 messages in 10 s for each fan; made sure that an error from Redis cannot carry chat text into the log; planted 11 bugs, and all were caught | Approved M5a, and keeping it off the live link until the abuse filter is ready |
| 2026-12-25 | Server M5b, part 1: the local abuse filter (M5.3, part of M5.4 and M5.5) | Wrote a test set of 153 chat lines in English, Hindi and Tamil before the filter, then failing tests, then a word list that sees through spaces, symbols, repeated letters and other alphabets; planted 12 bugs in two rounds, which showed four weak tests and one rule that was not needed; `npm run eval` gives 86.8% of abuse blocked by the filter alone, below the target of 95%, and no clean line blocked. AI wrote both the lines and the list, so the figure is kinder than real use | Approved M5b |
