# Krikbuzz Live

A real-time cricket match centre: a live score and ball by ball, predictions on the next over, chat, and questions about the match in your own words. The match is simulated and never stops.

Live: https://16-4-133-124.sslip.io

The design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and the requirements behind the IDs below are in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Feature status

State on 27 December 2026.

| Part | Status | How it was checked |
|---|---|---|
| M1 Sign up, sign in, roles | Built | Integration tests; contract tests on the live link |
| M2 Live match and scoring | Built | Property test over 1,000 innings; in 15 minutes on the live link, over innings breaks and new matches, the longest gap between balls was 2.5 s |
| M3 Realtime and replay | Built | 200 random reconnects lose and repeat nothing. In 15 minutes on the live link, 50 of 50 clients got every ball, the slowest after 170 ms, with 1,275 reconnects among them |
| M4 Predictions and points table | Built | Tests that race a prediction against the first ball of its over; all 40 results of a match worked out again from its balls |
| M5 Chat and abuse filter | Built | On our set of 153 lines, all the abuse is blocked and 1 of 85 clean lines is wrongly blocked |
| M6 Commentary | Built | 500 lines pass the check on names and numbers, and fail it with a wrong one put in. In 15 minutes on the live link, every ball got one line, the slowest after 4.1 s. With real calls at the pace of the match, 21 of 24 lines of the AI passed the check, and the others are replaced |
| M6 Ask the match | Built | On our set of 158 questions, 99 of 102 are understood, all 40 outside the data are refused, and none of 16 hidden instructions has an effect |
| M7 The page | Built, partly checked | Tests in Chrome: no sideways scroll at 320, 390, 768 and 1440 px, everything works by keyboard, axe finds nothing against WCAG AA, and nothing moves for a fan who asks for less motion. Lighthouse gives the live link 100 for accessibility and 99 for performance. A fan can have a screen reader say every ball. No screen reader has been tried |
| G1 Two servers through Redis | Built | Runs like this on the live link; tests stop the leader and lose a Redis message |
| G2 Three highlights after an innings | Built | Tests of the choice and of the check on 100 simulated innings; Gemini's wording passed the check in 27 of 27 answers. On the live link, a summary came 2.6 s after the last ball of an innings |
| Scorecard | Built | This match and the last one; a test counts two matches by hand from the published balls and compares every figure |
| B1 Offline scorecard, and a page that can be installed | Built | Tests in Chrome open the page with no network, and replace a kept page by a new version |
| B2 Ask by voice | Built, partly checked | Tests in Chrome with a stand-in for the speech service. Not yet tried with a real voice |
| B3 Notifications for wickets | Built, partly checked | Tests with a stand-in for the push service. On the live link, Chrome and Edge on Windows showed real wickets, through the services of Google and Microsoft. Not yet tried on a phone |

## Known limits

- The words of a summary can be dull or praise an ordinary figure. Its numbers and names cannot be wrong through the AI, because code writes them.
- `round_end` is sent once. If it is lost, or if the server stops between the last ball and the message, no one sends it again; the page takes the result from the balls.
- AI wrote both test sets, and the filter and the questions were tuned on them, so real use will do worse than the figures above.
- The commentary check finds wrong names and numbers. It does not find a wrong shot or praise that a ball did not deserve.
- The abuse filter reads chat, not the names of accounts.
- The match runs on one server. If the machine fails, the match stops until it is back, and the daily backups are on the same machine.
- GitHub checks every push, but a release is made by hand on the server. The watch on the live link runs about every 15 minutes, and GitHub may start it late, so a short failure can go unseen.

## Test logins

| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.test` | `krikbuzz-fan-2026` |
| Admin | `admin@krikbuzz.test` | `krikbuzz-admin-2026` |

They exist on the live link only, and they are public on purpose. All that the admin can do beyond a fan is bowl: up to 6 balls a call and 30 a minute, with `POST /api/matches/demo/simulate` and a body such as `{"count": 1, "outcome": "wicket"}`. No route makes an admin. On your own machine, sign up on the page and then run:

```bash
docker compose exec postgres psql -U krikbuzz -d krikbuzz -c "UPDATE users SET role = 'admin' WHERE email = 'you@example.com'"
```

## Where the commentary comes from

- **Gemini writes a line for each ball**, from the data of that ball only, while someone is watching and the free limit of the day lasts. The page marks these lines "AI". Three models share the work on one free key, because none has a limit that fits a ball every 2.5 s. An open model with a wide limit is asked first; it is often busy, and then one of two others is asked. A line with a name or number that is not in its ball is thrown away.
- **A prepared line takes its place** if the AI is late, wrong or used up. 221 lines, written with an AI before the match, are in `server/src/ai/bank.ts`; code picks one and fills in the names. By our estimate the free limits cover nearly every ball for the first half hour of watching in a day, and after an hour about three balls in ten.
- **After each innings comes a summary with three highlights.** Code chooses them and counts them. It also writes the score line. Gemini may only reword the highlights around empty slots, up to 80 times a day, and code then fills in the numbers and names. If one line fails the check, the sentences of code are used. The page says when an AI worded it.
- The database keeps the source of every line: `live`, `bank` or `template`.

## Asking about the match

Signed in, ask in your own words: "Who has the most runs?", "How is Vettath doing?", "over 5 mein kitne run bane". Code works out every number from the stored balls and writes the sentence. An AI only sorts a question into one of 23 kinds, so it cannot invent a number. Anything else is refused, with a list of what can be asked. A question can add to the one before it: "and Falcons?", "in the first innings?", "is he out?". It does not know the powerplay, strike rates, dot balls or one batter against one bowler.

## Setup

Needs Node 26 and Docker.

```bash
npm install
cp .env.example .env      # local values only; they work with docker-compose.yml
npm run db:up             # PostgreSQL on port 5433 and Redis on 6379, this machine only
npm run db:migrate
npm run check             # types, lint, unit and integration tests
npm run test:contract     # every path, field and status code of the API
npm run test:e2e          # the page in Chrome, which must be installed; takes about a minute
npm run eval              # measures the AI parts with real calls; needs GEMINI_API_KEY and about 3 minutes
npm run dev               # the page on http://localhost:5173, the API on 3000 and the live match, all watching
```

Integration tests create and use a separate `krikbuzz_test` database, so they never touch development data.

The contract tests can also run against the live link:

```bash
BASE_URL=https://16-4-133-124.sslip.io npm run test:contract
```

Each such run leaves an account named "Contract test" with one prediction and one chat message, and bowls one ball with the admin login above. `npm run test:live-ws`, with the same `BASE_URL`, connects 50 clients for a minute and measures delivery time, gaps and commentary; `MINUTES=15` makes it longer. `npm run test:e2e`, with the same `BASE_URL`, runs only the tests that change nothing there.

## Deployment

One AWS server runs `deploy/compose.yml`: Caddy for HTTPS, two copies of the app, PostgreSQL, Redis and a daily backup. On a new server with Docker:

```bash
git clone https://github.com/Shane-3/Krikbuzz.git krikbuzz && cd krikbuzz
cp deploy/.env.example deploy/.env    # then put real values in it
sh deploy/release.sh
```

For a new version: `git pull && sh deploy/release.sh`. It restarts one copy of the app at a time, so the match goes on and fans lose no balls. Going back, settings, backups, faults and a new server are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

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
| 2026-12-25 | Server M5b, part 2: the AI check of chat (M5.5, M6.7, part of M5.4) | Checked the model, format and limits in Google's documentation; wrote failing tests against a fake Gemini server, then the request with a limit of 1.5 s, a daily cap counted in the database, and the fallback to the local filter; planted 11 bugs: ten were caught, and the last showed that the day of the count was not tested, so that was added. Not yet measured with the real model, because there is no key yet | |
| 2026-12-26 | Server M5b, part 3: measured with the real model (M5.4) | Ran `npm run eval` on two models; it showed that Google refuses hateful text in another way than its reference page says, so such a message was let through: wrote the failing test, then the fix. With `gemini-decision-2`, 100% of the abuse is blocked and 1 of 85 clean lines is wrongly blocked | Created the Gemini key; approved `gemini-decision-2` in place of version 1 if it scored better, and releasing chat once the targets were met |
| 2026-12-26 | Web M7, part 1: the match screen (M7.1, M7.2 for the score and balls, part of M7.4) | Wrote failing tests, then the match snapshot, the match built in the browser by the same engine as the server, the connection that survives a lost network, and the screen from DESIGN.md: score, over, over wall and ball by ball; planted 18 bugs, and two showed missing tests; screenshots in a real browser showed two faults that no test had caught, a row too wide at 320 px and first-innings balls in the wrong colour | Approved the match screen, its packages and the order of the work that is left |
| 2026-12-26 | Web M7, part 2: sign in and predictions on screen (M1, M4, M7.2, part of M7.3) | Wrote failing tests, then the sign in sheet, the three bands on the over wall, the result of a pick read from the balls by the shared functions, and the points table; used the page in a real browser with mouse and keyboard, which showed that the focus was lost when the sheet closed and that the axis line had gaps | Asked for a design that does not look machine-made; approved keeping the token in localStorage and building without new packages |
| 2026-12-26 | Web M7, part 3: chat on screen (M5.6, M7.2) | Wrote failing tests, then the chat panel with the ball each message was sent after, the countdown after too many messages, and loading what was missed during a break; sent HTML, abuse and too many messages through a real browser | Approved the plan and the order |
| 2026-12-26 | Server M1.3: an admin bowls on demand (section 1) | Wrote failing tests, then `POST /api/matches/:id/simulate`; found that the leader lost a whole tick when someone else bowled between two of its own, a gap of up to 5 s: proved it with a test, then let the leader and an admin share one function that reads the match again and bowls at once | Approved the outcomes that can be asked for, 6 balls a call and 30 a minute |
| 2026-12-26 | Commentary (M6.1 to M6.3, part of M6.7) | Wrote failing tests, then the 221 prepared lines, the check on names and numbers, the live lines from Gemini and their place under each ball; a planted bug showed that the test for M6.2 measured the average pace, which hides a stall, so it now measures the longest gap; added a Redis key so that Gemini is asked only while a fan is watching | Approved prepared lines for most balls and Gemini for wickets and sixes only, a cap of 400 a day and public test logins; the review of the prepared lines is still to do |
| 2026-12-26 | Ask the match (M6.4 to M6.7) | Wrote failing tests, then partnerships, overs and fallen wickets in the engine, the rules for common questions, a sentence for each of 23 kinds of question, the choice by Gemini and the panel; found that its own measuring script counted failed calls as refusals, and corrected it; planted 10 bugs: nine were caught, and the last showed that no test would notice balls of an earlier match, so that was added | Approved that the AI only chooses the kind of question and that code reads the names and computes every number |
| 2026-12-26 | Contract tests and feature status (section 1, M5.3) | Wrote the contract by hand as strict shapes, so that a renamed or added field fails, and 16 tests that run against a new app or the live link; found that Vitest sets `BASE_URL` for itself, so the first version could not have reached the live link; planted 11 breaks of the contract, and all were caught; wrote the feature status and the known limits | Approved the tests, one run on the live link, and deleting its test account afterwards |
| 2026-12-26 | Browser tests and the 15 minute watch (M7.1, M7.3, M7.5, M7.6, M2.7, M6.1) | Wrote 22 tests in Chrome, each with its own server and match; they found that on a phone the fixed score could hide the control that has the keyboard focus, and one CSS rule fixed it; planted nine faults, and all were caught; made the live script check the commentary; a first run reported one ball without exactly one line but did not say which, so the script now names such balls, and a second run of 15 minutes had none | Approved Playwright and axe as development packages, and the watch on the live link |
| 2026-12-26 | Scorecard and `round_end` (section 1, M7.1 to M7.5 for the new tab) | Wrote failing tests, then the scorecard in the shared engine, its route, the message and the tab; found that the scorecard stored with each match had lost the batting order, because `jsonb` does not keep the order of keys, and worked both scorecards out from the balls instead; the browser tests caught that five tabs were too wide at 320 px; made a test that depended on the speed of the computer certain | Approved the fields, the tab and the release |
| 2026-12-26 | Fixed score on a phone (M7.3) | A browser test failed now and then on the live link; recorded what the browser reports on a slowed processor and found that the fixed score stayed whenever one call held two reports, because the code read the oldest; wrote a failing test, then read the newest | Approved releasing the focus fix, which this completes |
| 2026-12-26 | Innings summary (G2) | Wrote failing tests, then the choice of highlights, the summary, its route, the message and its place on the page; let Gemini reword only around slots, so that it writes no number and no name; measured it on simulated innings and rewrote its instructions after the first run read badly; planted nine faults: two showed holes in the tests, which were closed; the first live summary was labelled as worded by an AI although nothing was changed, so such a text now counts as that of code, and the AI gets only the highlights | Approved the summary, its fields in the contract, the release, and the contract run on the live link with deleting its account |
| 2026-12-27 | Checks on GitHub and the watch on the live link (quality limits) | Wrote both workflows and the watch, which also looks for a new ball; the first run on GitHub failed, because two tests of the live match assumed a slower machine, and they are now exact | Approved both, and that releases stay on the server so that GitHub holds no key to it |
| 2026-12-27 | Wicket on the winning run (M2) | Saw "won by 0 wickets" on the live link; wrote a failing test over 2,000 simulated matches, which found it in 10, and changed the simulator and not the engine; searched the whole history for keys and found none | Approved the change of the rule and the release |
| 2026-12-27 | Commentary by an AI for every ball (M6.1, M6.7) | Compared the brief with what was built and found that the AI wrote only for wickets and sixes; measured the limits of four models with real calls and found that two of them together fit the pace of the match; wrote failing tests, then the turns of the two models, half of the day kept for wickets and sixes, and an evaluation at the pace of the match | Asked for a check against the brief and for every gap to be closed |
| 2026-12-27 | Offline scorecard (B1) | Wrote failing tests, then the service worker without a library, the match and the last scorecard kept on the phone, the manifest and the icons; the network always comes first, so that no fan stays on an old version | Approved it as the first bonus, and its release if the checks pass |
| 2026-12-27 | Ask by voice (B2) | Wrote failing tests, then the microphone in the Ask panel and the spoken answer, with nothing new on the server; found in its own code that the button would have kept the number of an old match | Asked for every gap against the brief to be closed |
| 2026-12-27 | Screen reader setting (M7.4) | Built the setting that DESIGN.md promised and the page did not have: a screen reader can say every ball. The layout test showed that its first box was too small to tap | Asked for every gap against the brief to be closed |
| 2026-12-27 | Notifications for wickets (B3) | Wrote failing tests, then web push without a library: empty signed messages, a list of the four push services that may be called, and subscriptions that end with the match; removed a contact address of Shane's from its own first version before anything was sent; tried it with real push services | Asked for every gap against the brief to be closed |
| 2026-12-27 | Ask: teams by role and follow-up questions (M6.4 to M6.6) | Found why "the current batting team" was answered for the whole match: code read a side only from its name and dropped the rest; wrote failing tests, then the sides by role, and code that joins a question to the ones before it, so that the AI still writes nothing and sees no earlier answer; planted 13 faults, and all were caught; measured 158 questions again with the real model | Found both faults by asking on the live link; approved the optional `earlier` field and the release |
| 2026-12-27 | Offered questions that follow the match (M6.4) | Wrote failing tests, then the choice of three questions from the over that has just ended, the state of the match and the players who matter now; each is answered without an AI, and one already asked gives way to another | Saw that the three questions stayed the same for a whole innings and were of no use, and asked for better ones |
| 2026-12-27 | A third free model for commentary (M6.1, M6.7) | Compared the free limits of four other services and found none that fits; measured every model of the free key and found an open one with a wide limit that is often busy; wrote failing tests, then the order in which the models are asked, with a daily cap for each | Ruled out any paid service and asked for free models in rotation |
| 2026-12-27 | Deployment guide | Wrote it from the files that run the live link; then rehearsed a new setup, a restore, a step back to an older version and a broken release on a separate copy, and saw that on a developer's computer it would have taken over the development database | Asked for the guide and for the untested steps to be tried, and approved the release of the third commentary model |
| 2026-12-27 | Notifications that a fan can trust (B3) | Traced a missing notification step by step: the server and Google delivered it, and Windows hid it, because its own switch for Chrome was off; also saw the alerts end with a ten minute match; wrote failing tests, then alerts for two hours, a first notification at once, and a message if the device hides it | Reported that no notification came although they were allowed, and approved both changes |
