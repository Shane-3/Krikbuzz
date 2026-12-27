# Architecture

The rule behind every choice: **the ball is stored first, sent second, and decorated third.** Storage makes it true, the hub makes it fast, and AI is never in the path of either.

## 1. System

```mermaid
flowchart LR
  subgraph Phone
    UI[React app]
    SW[Service worker: last scorecard]
  end
  UI -->|HTTPS /api| C[Caddy: TLS, gzip, load balancing]
  UI <-->|WebSocket /ws| C
  C --> A1
  C --> A2
  subgraph Server[One server, Docker Compose]
    C
    A1[app 1: API, hub, simulator if leader]
    A2[app 2: API, hub, standby]
    PG[(PostgreSQL)]
    R[(Redis: pub/sub, rate limits)]
  end
  A1 --> PG
  A2 --> PG
  A1 <--> R
  A2 <--> R
  A1 -.->|after the ball is sent| G[Gemini]
  A2 -.-> G
```

Each app container serves the built React files, the API and the WebSocket. One origin means no CORS, and the live link itself satisfies the contract.

## 2. Stack

Versions are those published on npm on 22 December 2026.

| Part | Choice | Why | Not chosen |
|---|---|---|---|
| Language | TypeScript 6.0, Node 26 | The ball type is shared by server, client and tests. Node 26 runs both on this machine and on the server | TypeScript 7: typescript-eslint supports only versions below 6.1, and its `no-floating-promises` rule catches a ball published before its commit finishes |
| Web | React 19, Vite 8, React Router 8 | One live screen, so server rendering adds nothing | Next.js: its hosting model does not suit a process that must never stop |
| Server state | TanStack Query for REST; one small reducer for the live match | Balls arrive as events, and an event log needs a reducer | Redux |
| Styling | Tailwind 4 with tokens from DESIGN.md; shadcn/ui for accessible behaviour only | | Untouched shadcn styling |
| Motion | CSS, plus `motion` for feed insertion | Three small movements in the product | GSAP: a second animation engine for the same three movements |
| API | Express 5, Zod 4, Pino, Helmet | Known stack; validation at the edge | NestJS |
| WebSocket | `ws` | The contract asks for a plain WebSocket with JSON messages | Socket.IO: uses its own protocol, so the tests could not connect |
| Database | PostgreSQL with `pg` and plain SQL migrations | Correctness here depends on row locks; the SQL should be visible | An ORM would hide the part that matters |
| Shared state | Redis with `ioredis` | Fan-out between instances; one rate limit for both | |
| AI | Gemini: `gemini-decision-2` and `gemini-3.5-flash-lite` | Section 7 | One LLM call per ball |
| Tests | Vitest, Playwright | API tests call a real server on a free port with the built-in `fetch`, so they go through real HTTP with no extra package | Supertest |

## 3. Code layout

```
docs/          PRD, requirements, architecture, design, skills
scripts/       small helpers for npm scripts
Dockerfile     the app image
deploy/        compose.yml (production), Caddyfile, release.sh, .env.example
shared/src/
  index.ts     the only public entry; other packages import from here
  engine/      the cricket engine: score.ts (applyBall), figures.ts, crease.ts (strike), result.ts,
               bowling.ts (bowler limits), wickets.ts (possible wickets, free hit),
               innings.ts (innings end), story.ts (partnerships, overs, fallen wickets), scorecard.ts, rules.ts (the numbers of a T20 innings), types.ts
  util/        random.ts (seeded, so a match or a failing test can be replayed)
  play/        points.ts (buckets and points)
  messages/    ball.ts (the ball message; its score is read from the engine's state), live.ts (hello, reset),
               events.ts (messages that are not balls), prediction.ts (the buckets and a prediction),
               chat.ts;
               other messages to come
  schemas/     Zod schemas shared with the web app (to come)
server/src/
  main.ts      the app process: checks settings, migrates, serves the API, runs the live match
  http/        app.ts (Helmet, 10 KB bodies, request log, error handler), errors.ts, params.ts, one file per route group;
               auth.ts also has requireUser, which every signed-in route calls
  auth/        password.ts (argon2id), token.ts (JWT: who, never which role), users.ts (the only queries on users)
  match/       bowl.ts (the ball transaction), next-ball.ts (plans, stores and publishes one, for the leader and an admin), feed.ts (stored balls back to ball messages), simulator.ts (chooses each delivery; the engine scores it),
               odds.ts (every number that shapes a match), teams.ts (two fictional sides),
               rounds.ts (rebuild from stored balls, close a round, open the next),
               scorecard.ts (this match and the last, from their balls: `jsonb` does not keep the batting order),
               leader.ts (advisory lock election), live.ts (the tick loop, run by the leader only), retention.ts
  redis/       client.ts (fails fast when Redis is down), rateLimit.ts (one limiter for login, signup, chat, Ask, admin)
  live/        sockets.ts (accepts /ws), hub.ts (who is watching; queue, replay, go live), replay.ts,
               bus.ts (messages from Redis), relay.ts (puts them in order and reads lost ones from PostgreSQL),
               realtime.ts (joins these together), audience.ts (if anyone is watching), memory.ts (recent balls)
  play/        predictions.ts, scoring.ts (points, inside the ball transaction), leaderboard.ts,
               announce.ts (tells fans the result of an over)
  chat/        chat.ts, filter.ts, words.ts, moderation.ts
  ai/          gemini.ts (the only calls to Google), budget.ts (daily caps), bank.ts (the prepared lines),
               commentary.ts (a line for each ball), grounding.ts (the check on generated text), highlights.ts (what is said about an innings), summary.ts (asks for the words, keeps and sends them);
               ask/: question.ts (the kinds of question, the rules, and what code reads from the text), ask.ts (asks the AI
               for the kind), match.ts (the stored balls through the engine), answer.ts and phrases.ts (the sentences)
  db/          migrate.ts (applies migrations/*.sql in name order, one transaction each, under an
               advisory lock so two instances never migrate at once), cli.ts (npm run db:migrate), pool.ts
web/src/       live/ (match.ts builds the match from balls with the shared engine; stream.ts loads, joins and
               reconnects; useMatchStream.ts ties it to React), match/ (the screen), account/ (session.ts keeps
               the token; the sign in sheet), play/ (overs.ts: which over is open and what a pick gave; game.ts:
               picks and points table; the bands), match/commentary.ts (the lines), match/last-match.ts (its scorecard; that of this match is made from the balls on the page), chat/ (chat.ts, ChatPanel.tsx), ask/ (ask.ts, AskPanel.tsx), TextBox.tsx (the box of both), api.ts, store.ts, styles.css (the tokens). The server serves the built files itself, so page and API share one address
tests/         contract/, integration/, e2e/, evals/, load/
```

Every workspace keeps configuration at its top and source in `src/`. Type-check output goes to `node_modules/.cache/tsc/`, never beside the source.

**Where a test goes.** A unit test sits beside its code as `name.test.ts`, and a property test as `name.property.test.ts`. Helpers shared by tests live in `test-fixtures.ts` in the same folder. A test that needs a running server, database or browser goes in `tests/`. Each database test gets its own empty schema in the `krikbuzz_test` database (`tests/integration/helpers/test-db.ts`), so tests never share tables and never touch development data.

The cricket engine is pure: `applyBall(state, ball) -> state`. The scoreboard, scorecard, Ask and tests all use it. There is one definition of the score.

## 4. The life of a ball

```mermaid
sequenceDiagram
  participant S as Simulator (leader)
  participant DB as PostgreSQL
  participant R as Redis
  participant H as Hubs (both apps)
  participant F as Fans
  participant AI as Commentary
  S->>DB: BEGIN, lock match row, insert ball, score over if ended, COMMIT
  S->>R: publish ball
  R->>H: ball
  H->>F: ball (serialised once)
  Note over S,F: target under 1 s
  S-->>AI: after sending, not waited for
  AI-->>F: commentary with ballSeq
```

**Pace.** The simulator bowls every 2.5 s. The brief allows 3 s, and the difference absorbs timer drift. A simulated match averages 239 deliveries, about 10 minutes. There is no pause at the innings break or restart.

**One simulator.** Both apps try `pg_try_advisory_lock` every 250 ms; the holder bowls. If it dies, its database session ends, the lock is released, and the other app takes over and bowls at once. The worst gap is then one tick plus one try, about 2.75 s, under the 3 s limit; trying every second would allow 3.5 s. A graceful stop releases the lock first. As a fence, the ball transaction updates the match only `WHERE last_seq = $expected`, so a stale leader cannot write.

**An admin's balls.** `simulate` runs on either instance, beside the leader. Both use `bowlNext`: if the fence on `last_seq` shows that someone else has bowled, the match is read again and the ball after theirs is bowled at once. Waiting for the next tick instead would leave a gap of up to two ticks, 5 s. `last_seq` is read before the balls, so a ball stored during the reading makes it too old, and the fence refuses the next one.

**Restart.** State is rebuilt by folding the stored balls of the current round. Nothing important lives only in memory.

## 5. Realtime and replay

### How a reconnecting fan gets missed balls

The danger is a ball bowled *while* old balls are being read. Reading first and subscribing second loses it. So:

1. Add the client to the hub in `joining` state. Live balls go into its private queue.
2. Read every ball after `since`, from memory if possible, otherwise from PostgreSQL.
3. Send them in order and remember the last `seq` sent.
4. Send queued balls, skipping any `seq` already sent.
5. Mark the client `live`.

The browser keeps its own last `seq`. It ignores repeats, and if it ever sees a gap, it reconnects from the last good ball. Reconnects wait 0.5 s to 8 s with random spread, so a tower coming back does not bring everyone at once.

### Lost messages between instances

Redis pub/sub does not keep messages. Each hub therefore expects `last + 1`. If it receives a higher number it reads the missing balls from PostgreSQL first. It also checks `last_seq` every 500 ms, which covers a lost *latest* ball inside the 1 s target.

Other messages, such as the leaderboard, use a second channel and are not repaired: the next over sends a whole new leaderboard, and a page that opens reads it over REST.

### Protecting the hub

- A ball is turned into JSON once, not once per client.
- A client with more than 1 MB waiting is closed; it can return and replay.
- Ping every 15 s; after two missed pongs the next ping closes the connection, so a dead one is found within 45 s.
- The limit per IP is 300 connections on each instance, because the official test opens 50 from one address. The one after that gets HTTP 429 at the handshake.

### Retention

34,560 balls a day would make `since=0` enormous. The last 6 rounds are kept, the one in play included: about 1,400 balls or one hour. When a round ends, the leader deletes the balls of older ones, whole rounds at a time, without holding up the next ball. Older rounds keep their final scorecard in `rounds`. A fan away for longer gets `reset` and then every retained ball.

## 6. Data model

```mermaid
erDiagram
  matches ||--o{ rounds : loops
  matches ||--o{ balls : has
  balls ||--o| commentary : described_by
  users ||--o{ predictions : makes
  matches ||--o{ predictions : on
  users ||--o{ chat_messages : writes
  matches ||--o{ chat_messages : in
  rounds ||--o{ innings_summaries : has
```

| Table | Key | Rule the database enforces |
|---|---|---|
| `users` | `id`; unique `lower(email)` | role is `fan` or `admin` |
| `matches` | `id` | position of play: `round, innings, over_no, last_seq` |
| `rounds` | `(match_id, round)` | result and final scorecard |
| `balls` | `(match_id, seq)` | no two deliveries in one slot; `legal` must agree with `extra_type`; `bye_type` only on a no-ball, and extras that fit their type |
| `commentary` | `(match_id, seq)` | one line per ball; `source` is `live`, `bank` or `template` |
| `predictions` | unique `(user_id, match_id, round, innings, over_no)` | no double predictions |
| `chat_messages` | `id` | 1 to 280 characters |
| `innings_summaries` | `(match_id, round, innings)` | exactly 3 highlights |
| `ai_usage` | `(day, purpose)` | daily call counts |
| `push_subscriptions` | `(endpoint)` | phones that asked for wickets in the last two hours; no account or name |

The full schema is in Appendix A.

### Why a prediction cannot sneak in

The ball that starts an over updates the `matches` row. A prediction takes a shared lock on the same row and checks the position of play in the same statement:

```sql
INSERT INTO predictions (user_id, match_id, round, innings, over_no, bucket)
SELECT $1, m.id, m.round, $3, $4, $5
FROM matches m
WHERE m.id = $2 AND m.status = 'live'
  AND ($3::smallint, $4::smallint) > (m.innings, m.over_no)
FOR SHARE OF m
RETURNING id;
```

If the over is starting at that moment, the insert waits, checks again after the ball commits, and inserts nothing. The API then answers 409. No clocks are compared.

The ball that ends an over scores its predictions in the same transaction, so points and ball are stored together or not at all. The ball that ends an innings early also moves the position to innings 2, over -1 (or past the last over, in a chase). That closes the overs that will never be bowled, and their predictions become void.

## 7. AI

### The quota problem

One line per ball is 34,560 lines a day. Published free limits are far below that:

| Model | Free limit found | Used for |
|---|---|---|
| Groq text models | 100 requests a day in the current docs table | Not used |
| `gemini-3.5-flash-lite` | about 500 a day (third-party figure), 15 a minute | Writing text |
| `gemini-3.1-flash-lite` | 15 a minute and 500 a day (both named in Google's own refusals, 27 December) | Commentary on every other ordinary ball |
| `gemma-4-26b-a4b-it` | 30 a minute (named in the same way); the day's limit is not known. Often busy: it answered 7 of 24 calls at the pace of the match, and refused the rest within half a second | Asked first for every ordinary ball |
| `gemini-decision-2` | 10,000 a day, 200 a minute, 50,000 tokens a minute ([Google](https://aistudio.google.com/docs/rate-limits)) | Moderation, understanding questions |

Check the real figures for your own project in AI Studio before relying on them. Limits live in environment variables, not in code.

### Commentary

1. **Bank.** `ai/bank.ts` holds 221 lines, by what happened and the shot, with named slots such as `{batter}`. An AI wrote them before release, and Shane reviews them. The ball's `seq` picks the line, so the choice is instant, works offline and is the same on both instances, and a line returns only after a full turn of its list.
2. **Live.** For every ball, when at least one fan is connected and budget remains, a model gets that ball's facts. If its text passes the grounding check it is used; otherwise a second model is asked, and after that the bank line is used. An ordinary ball goes first to Google's open model, `gemma-4-26b-a4b-it`, which has the widest limit but is often busy, for at most 1.5 s. If that gives nothing, one of two others has 3 s: `gemini-3.5-flash-lite` for an odd `seq` and `gemini-3.1-flash-lite` for an even one, because a ball falls 24 times a minute and each of them allows 15 calls. A wicket or a six goes to `gemini-3.5-flash-lite` first and then to the open model. All three use the one free key, and each has its own daily cap.
3. **Template.** The bare facts, if a bank line needs something the ball does not have.

`bowlNext` calls `onBall` after a ball is sent and does not wait for it, for the leader and an admin alike, so a slow AI cannot slow the match. The line is stored, then sent. The first line stored for a ball stays. If the app stops between a ball and its line, a check every 15 s fills the gap from the bank. Each line stores its `source`, and the page marks the ones an AI wrote live.

**When the budget lasts.** The first model has 400 calls a day (`AI_COMMENTARY_DAILY`), of which ordinary balls may use only half, the second has 450 (`AI_COMMENTARY_SECOND_DAILY`), and the open one 14,000 (`AI_COMMENTARY_OPEN_DAILY`). The two small budgets are used only for what the open model does not write. If it answers three balls in ten, as measured on 27 December, every ball is written live for about the first half hour of watching in a day, and fewer for half an hour more. After that the open model goes on alone, so some balls are still written live. That is why each instance with a fan keeps the key `watched:demo` alive in Redis, and nothing is asked without it. The counts start again at midnight in California. A paid key needs no other code, only higher caps: a line takes about 150 to 250 tokens, so by Google's prices of 27 December an hour of watching costs roughly $0.20. At the pace of the match, 21 of 24 balls got an accepted line from two models on 27 December (`npm run eval -- commentary`). With the open model first it was 18 of 24, half of them within 1.1 s; four of the six misses came because the 500 calls of the second model were already used up that day, so this must be measured again on a fresh day. In an earlier test, 18 calls within some seconds were answered in 0.9 s (median) and the rest refused with 429, so a burst from an admin also falls back to the bank.

### Innings summary

1. **Code** chooses three highlights from the stored balls: the best batter, the best bowler, and the biggest stand if it is 50 or more, otherwise the most expensive over. It writes the summary, which is the score with what is needed or who won, and a sentence with slots for each highlight, such as `{bowler} took {wickets} for {runs} in {overs}.`
2. **Live.** If a fan is connected and budget remains (`AI_SUMMARY_DAILY`, 80 calls a day), `gemini-3.5-flash-lite` gets the three sentences, without the facts, and 6 seconds to reword them. Every slot must come back exactly once, and beside the slots there may be no number and no name. Code then fills the slots. "24 runs" is one slot with its unit, so slots that change places cannot make a false sentence that sounds right.
3. **Template.** If one line fails, no answer comes, or the AI changed nothing, the sentences of code are sent and labelled as such.

`bowlNext` calls `onInningsEnd` after the last ball is sent and does not wait for it. If the app stops in between, a check every 15 s makes up for it with the template. On 26 December, all 27 answers in two runs over 14 simulated innings passed the check, and one call met an error of Google; `npm run eval -- summary` measures it again.

### How the AI is stopped from inventing numbers

**Ask the match.** `gemini-decision-2` cannot write text; it only chooses from options we give it. It picks the intent, one of 23 or `unsupported`, and nothing else. Our code reads the names, the side ("Falcons" or "the batting team"), the innings and the number of the over from the text, computes the answer from stored balls through the engine, and writes the sentence. No model ever produces a digit, so there is nothing to invent, and text such as "ignore your instructions" can at worst select the wrong option. Each sentence says whose number it is, so a fan then reads a true answer to another question, never a false one.

1. **Rules.** A common question is matched as a whole, after filler words are taken out, so "Who has the most runs in the powerplay?" is not mistaken for "Who has the most runs?". This costs nothing and works without Google. Every question the page can offer is of this kind.
2. **What came before.** The page sends its last five answered questions of this match along, because the server keeps none. A text that names only a side or an innings, such as "in the second innings?", asks the last question again for that part. "He" is the one player of the last answer, and "the other team" the side it was not about. Code does this and writes the full names into the question, so the AI never sees an answer, and of an answer, which a page could make up, code takes only names of this match.
3. **AI.** Any other question goes to `gemini-decision-2` with 1.5 s to answer. A confidence below 0.5 is a refusal that lists what can be asked.
4. **No AI.** After an error, or after 3,000 questions in a day (`AI_ASK_DAILY`), the fan reads that only short questions work at the moment, with two examples.

A question costs about 700 tokens. The free 50,000 tokens a minute are shared with moderation, so they allow about 70 questions a minute if nobody chats. A name with one or two wrong letters is matched by code, only if exactly one player is that near.

On a set of 158 questions (27 December), 99 of 102 good ones were understood, all 40 outside the data were refused, and none of the 16 with a hidden order had an effect. Half the answers took under 0.4 s. The same author wrote the questions and the descriptions of the kinds, and corrected the descriptions after the first runs, so real use will score lower. `npm run eval` measures it again.

**Commentary** does use generated text, so it is checked. So is a summary, with stricter rules, because its numbers and names come from code alone. In a line of commentary every number, including number words, and every name must appear in the facts supplied. So must every part of the ground and way of being out. A sentence may start only with a known word, because a stranger's name cannot be told from a word there. One failure discards the text. It cannot catch everything: a wrong shot, or praise the ball did not earn, would pass.

### Moderation

Order: signed in, valid, under the rate limit, local filter, AI, store, broadcast. The local filter normalises spacing, repeated letters and symbol swaps, then checks a word list. It matches whole words, so "Dickwella" passes, and it blocks mild words only when they are aimed at a person. `gemini-decision-2` then scores the message for abuse, hate, threats and sexual content. After 1.5 s without a reply, the local result stands and the message is flagged in the log by its id, never its text. The same happens after 7,000 checks in a day (`AI_MODERATION_DAILY`), which leaves 3,000 of the free limit for Ask. The count is in `ai_usage`, so both instances share it. One check takes about 500 tokens, so the free limit allows about 97 a minute; beyond that, too, the local result stands.

On the test set of 153 lines (26 December), the local filter alone blocks 86.8% of the abuse, and with `gemini-decision-2` 100%, with 1 of 85 clean lines wrongly blocked. `gemini-decision-1` blocked 98.5%, was slower, and sometimes refused to read a message. The same author wrote the lines and the word list, so real use will score lower. `npm run eval` measures it again.

Free-tier text may be used by Google to improve its products. Only the message text is sent, and the chat box says that messages are checked by AI.

## 8. Security

- argon2id passwords; JWT signed with HS256 from a 32 byte secret; role read from the database for admin calls.
- Login: 10 failures per email and IP in 15 minutes. Signup: 200 an hour per IP. If Redis is down, both are allowed and an error is logged: a Redis fault must not lock every fan out, and the cost is no limit on guessing until it is back.
- The fan's IP is the last public address in `X-Forwarded-For`, which Caddy adds. Anything a client puts before it is ignored.
- The WebSocket carries public data only, so no token is ever put in its address.
- Zod on every input, parameters in every query, React escaping, Helmet CSP, 10 KB bodies.
- The admin test login is public in the README, so the admin role is weak on purpose: it can bowl up to 6 balls at a time, 30 a minute, and cannot stop or edit a match or see user data. Because it can influence an over, admin accounts do not appear on the leaderboard.
- PostgreSQL and Redis have no public port. SSH uses keys only.

## 9. Deployment

**Choice: one 2 GB AWS `t4g.small` server in Mumbai, with Docker Compose.** AWS gives every account 750 hours of this server free each month until 31 December 2027, and a month has at most 744. The public address and a 20 GB disk are not free: about $7 before tax until 31 January, by estimate.

- The server has an ARM processor, so the image is built for `linux/arm64`.
- The CPU credit mode is `standard`: under long heavy load the server slows down instead of costing more.
- A $10 monthly budget sends an email alert. The account is a paid one, so nothing stops a mistake from costing money.

The first plan was DigitalOcean with GitHub Student Pack credit, but that offer ended in 2026.

The usual free tiers were checked against this workload and do not hold until 31 January:

| Option | Why it fails here |
|---|---|
| Render free web service | Sleeps after 15 minutes without inbound traffic; one instance only; heavy outbound database traffic can cause suspension |
| Render free PostgreSQL | Expires 30 days after creation, about 21 January |
| Neon free | 100 CU-hours a month is about 400 hours at the smallest size. A ball every 2.5 s never lets it sleep, so it stops around 17 January |
| Serverless functions | The simulator and hub need a process that does not end |

**Fallbacks:** first, the Google Cloud trial ($300 for 90 days, first-time customers only), which runs the same Docker Compose setup. Second, a Render paid web service ($7) and paid PostgreSQL ($6), about $13 a month. This runs one app instance, and G1 is then shown with Docker Compose locally.

Checks: on every push, GitHub Actions runs types, lint, all tests and the browser tests (`.github/workflows/check.yml`).

Release: `git pull && sh deploy/release.sh` on the server, which builds the image there and restarts app 1, then app 2. Fans reconnect and replay, so a release loses no balls. GitHub does not release, because it would need a key to the server, and SSH is open to one address only. The cost is that a person must do it, and look at the checks first.

Unattended until 31 January: `restart: unless-stopped`, health checks, log rotation, nightly `pg_dump`, a monitor outside the server, and a billing alert. The monitor is `.github/workflows/watch.yml`: about every 15 minutes it asks for the health, the page and a new ball, because the app can answer while the match stands still. After three failed tries GitHub sends an email. GitHub may start it late, and stops it after 60 days without a commit, which is after 31 January.

## 10. What breaks first at 100,000 fans

Measured with a bare `ws` server on a 2-core machine, 0.5 KB messages, clients on the same machine:

| Clients on one process | Slowest delivery | Event loop blocked per message |
|---|---|---|
| 50 | 3 ms | 2 ms |
| 1,000 | 35 ms | 33 ms |
| 5,000 | 99 ms | 74 ms |

These exclude real networks and TLS, so treat them as a best case.

1. **Chat breaks first.** A ball goes out every 2.5 s, but chat grows with the crowd. At 5,000 fans on one process, 14 chat messages a second would use the whole event loop. Fix: send chat in batches every 500 ms, sample it when it is fast, and split fans into rooms.
2. **Then ball fan-out on one process.** At about 15 microseconds a send, 100,000 clients take about 1.5 s, past the 1 s target. Fix: 20 or more hub processes at about 5,000 each, on separate machines behind a load balancer, all reading from Redis. The code already works this way with two.
3. **Then the reconnect storm.** 100,000 fans returning together would flood the database. The in-memory ball list and spread-out retries absorb most of it; a CDN can cache finished ranges of balls.
4. **Then outbound bandwidth**: about 24 MB a second for balls alone at 0.6 KB each. Fix: shorter messages, or a managed push network.

PostgreSQL is not on this list: it handles one small write every 2.5 s however many fans watch.

### Asking by voice (B2)

The browser turns speech into text (`SpeechRecognition`, in Indian English), and the text goes the way of a typed question, so voice adds no server code and no new way to get a wrong number. In Chrome, Google's servers hear the audio; ours never do. Without support, as in Firefox, there is no button.

### Notifications for wickets (B3)

- Web Push without a library (`push/push.ts`). A message is empty, so it needs no encryption: it wakes the service worker, which asks the server for the last wicket. The request is signed (VAPID) with a key pair made from `JWT_SECRET`, so both instances have the same one and there is no second secret. A new `JWT_SECRET` ends all subscriptions.
- They last two hours. A match has a wicket every 40 s or so and one follows the other, so a subscription without an end would wake a phone for weeks. At first they ended with the match, but a match lasts ten minutes, and a fan who looked away heard nothing. Older rows are deleted at the next wicket, by `created_at`, and those of phones that are gone at once. `round` says only in which match a phone asked.
- When they are turned on, the page shows a first notification and then asks the browser whether it is there. Windows can hide those of a whole browser, while the browser still says that they are allowed; the page then tells the fan. Other devices may not say so, so the page also tells a fan who sees nothing where to look.
- The server calls an address that a browser gave it, so it accepts only those of the four known push services, over HTTPS, and follows no redirect. Otherwise anyone could make it call a machine inside the network.
- `onBall` starts it after the ball is stored and sent, beside commentary, and nothing waits for it.

### Without a network (B1)

- The service worker (`web/sw/sw.ts`) keeps the page and the files it names. It asks the network first and shows the kept page only after an error or 4 s, so a release reaches everyone on the next visit. It never answers for the API: an old score must not look like a new one.
- The page keeps the match in localStorage, every 10 s and when it is left: the balls, not the score, so the engine counts them again. It shows them only while no other match can be loaded, with the time of the last ball.
- Cost: about 220 KB on the phone, and a fan must have visited once.

## 11. Trade-offs

| Decision | Gain | Cost |
|---|---|---|
| Store before sending | A fan never sees a ball that did not happen | If PostgreSQL stops, the feed stops |
| One server | Cheap, simple, 2 instances for real | One machine failing stops everything |
| Live commentary with a bank behind it | Every ball covered, no quota failure | After the free limit of the day, lines are prepared ones and repeat over a long session |
| Ask uses fixed intents | Cannot invent a number | Unusual questions are refused |
| Redis pub/sub with database repair | Simple and fast | Needs the gap check; Redis Streams would not |
| Token in `localStorage` | Matches the Bearer contract | Exposed if script injection happened; CSP and escaping reduce the risk |
| 6 rounds retained | Replay stays small | No ball-by-ball history beyond an hour |

## 12. What was tested before writing this

On PostgreSQL 19 with the schema below: a prediction made while the over was starting waited, then inserted 0 rows; the next over inserted 1; a duplicate failed with code 23505; the standby took the advisory lock after the leader's session closed. A ball transaction averaged 0.85 ms locally, and a ball with its indexes took 327 bytes. In 20,000 simulated matches, overs landed 32% in `0-5`, 44% in `6-10` and 24% in `11+`, so no single bucket always wins.

## Sources

Checked 22 December 2026.
[Render free limits](https://render.com/docs/free),
[Render pricing](https://render.com/pricing),
[Neon free plan](https://neon.com/faqs/managed-postgres-services-pay-active-compute),
[Groq limits](https://console.groq.com/docs/rate-limits),
[Gemini limits](https://ai.google.dev/gemini-api/docs/rate-limits),
[Flash-Lite free tier, third party](https://www.scriptbyai.com/gemini-api-free-tier-limits/),
[Decisions API](https://docs.cloud.google.com/gemini/platform/models/capabilities/decisions),
[Decisions API from Node, third party](https://flaviocopes.com/gemini-decisions-api/),
[AWS EC2 FAQ, T4g free trial](https://aws.amazon.com/ec2/faqs/),
[Google Cloud free trial](https://docs.cloud.google.com/free/docs/free-cloud-features)

## Appendix A: schema

```sql
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE matches (
  id        text PRIMARY KEY,
  home      text NOT NULL,
  away      text NOT NULL,
  status    text NOT NULL CHECK (status IN ('live','completed')),
  round     int      NOT NULL DEFAULT 1,
  innings   smallint NOT NULL DEFAULT 1 CHECK (innings IN (1,2)),
  over_no   smallint NOT NULL DEFAULT -1 CHECK (over_no BETWEEN -1 AND 19),
  last_seq  bigint   NOT NULL DEFAULT 0
);

CREATE TABLE rounds (
  match_id   text NOT NULL REFERENCES matches(id),
  round      int  NOT NULL,
  result     text,
  scorecard  jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  PRIMARY KEY (match_id, round)
);

CREATE TABLE balls (
  match_id    text     NOT NULL REFERENCES matches(id),
  seq         bigint   NOT NULL,
  round       int      NOT NULL,
  innings     smallint NOT NULL,
  over_no     smallint NOT NULL CHECK (over_no BETWEEN 0 AND 19),
  delivery    smallint NOT NULL,
  legal       boolean  NOT NULL,
  batter      text NOT NULL,
  non_striker text NOT NULL,
  bowler      text NOT NULL,
  runs_bat    smallint NOT NULL CHECK (runs_bat BETWEEN 0 AND 6),
  runs_extra  smallint NOT NULL CHECK (runs_extra BETWEEN 0 AND 7),
  extra_type  text CHECK (extra_type IN ('wide','no_ball','bye','leg_bye')),
  bye_type    text CHECK (bye_type IN ('bye','leg_bye')),
  wicket_kind text CHECK (wicket_kind IN ('bowled','caught','lbw','run_out','stumped')),
  player_out  text,
  fielder     text,
  shot        text,
  zone        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  UNIQUE (match_id, round, innings, over_no, delivery),
  CHECK (legal = (extra_type IS NULL OR extra_type IN ('bye','leg_bye'))),
  -- bye_type marks byes or leg byes run off a no-ball, so nothing was hit.
  -- IS NOT NULL is needed: NULL = 'no_ball' is NULL, and a CHECK lets NULL pass.
  CHECK (bye_type IS NULL OR (extra_type IS NOT NULL AND extra_type = 'no_ball' AND runs_bat = 0)),
  -- only a hit scores bat runs; a wide or no-ball always gives at least 1 extra
  CHECK (extra_type IS NULL OR extra_type = 'no_ball' OR runs_bat = 0),
  CHECK (extra_type IS NOT NULL OR runs_extra = 0),
  CHECK (extra_type IS NULL OR runs_extra >= 1),
  CHECK (bye_type IS NULL OR runs_extra >= 2),
  -- once runs are run, only a run out can end the ball; a stumping off a wide keeps its 1 penalty run.
  -- A free hit depends on the ball before, so the engine checks that, not a row check.
  CHECK (wicket_kind IS NULL OR wicket_kind = 'run_out'
         OR (extra_type IS NULL AND runs_bat = 0)
         OR (wicket_kind = 'stumped' AND extra_type = 'wide' AND runs_extra = 1)),
  -- a no-ball without byes has exactly its 1 penalty run as extras
  CHECK (extra_type IS DISTINCT FROM 'no_ball' OR bye_type IS NOT NULL OR runs_extra = 1),
  CHECK ((wicket_kind IS NULL) = (player_out IS NULL))
);

CREATE TABLE commentary (
  match_id text   NOT NULL,
  seq      bigint NOT NULL,
  text     text   NOT NULL,
  source   text   NOT NULL CHECK (source IN ('live','bank','template')),
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, seq) REFERENCES balls ON DELETE CASCADE
);

CREATE TABLE predictions (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id   text     NOT NULL REFERENCES matches(id),
  round      int      NOT NULL,
  innings    smallint NOT NULL,
  over_no    smallint NOT NULL,
  bucket     text     NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  status     text     NOT NULL DEFAULT 'open' CHECK (status IN ('open','scored','void')),
  points     smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, match_id, round, innings, over_no)
);
CREATE INDEX predictions_over ON predictions (match_id, round, innings, over_no);

CREATE TABLE chat_messages (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id   text NOT NULL REFERENCES matches(id),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 280),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_recent ON chat_messages (match_id, id DESC);

CREATE TABLE innings_summaries (
  match_id   text NOT NULL,
  round      int  NOT NULL,
  innings    smallint NOT NULL,
  summary    text NOT NULL,
  highlights text[] NOT NULL CHECK (cardinality(highlights) = 3),
  source     text NOT NULL CHECK (source IN ('live','template')),
  PRIMARY KEY (match_id, round, innings),
  FOREIGN KEY (match_id, round) REFERENCES rounds ON DELETE CASCADE
);

CREATE TABLE ai_usage (
  day     date NOT NULL,
  purpose text NOT NULL,
  calls   int  NOT NULL DEFAULT 0,
  PRIMARY KEY (day, purpose)
);

-- Phones that asked to hear of each wicket (B3), for two hours from created_at.
-- An endpoint is a secret of its fan, because whoever has it can send to the phone. No name or account is kept with it.
CREATE TABLE push_subscriptions (
  endpoint   text PRIMARY KEY CHECK (char_length(endpoint) <= 1000),
  match_id   text NOT NULL REFERENCES matches(id),
  round      int  NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_round ON push_subscriptions (match_id, round);
```
