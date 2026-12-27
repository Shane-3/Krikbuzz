# Requirements

Each requirement has an ID, a check that proves it, and the marks it feeds. A requirement is done when its check passes on the **live link**.

Marks: Auth 10, Feed 12, Realtime 20, Predictions 15, Chat 10, AI 18, Engineering 15, Bonus +30.

## 1. API contract

Paths, field names and tool names are fixed. Do not rename them.

| Method and path | Access | Success | Failure |
|---|---|---|---|
| `GET /api/health` | open | 200 `{"status":"ok"}` | |
| `POST /api/auth/signup` `{email,password,name}` | open | 201 `{token,user}` | 400 invalid, 409 email in use |
| `POST /api/auth/login` `{email,password}` | open | 200 `{token,user}` | 401 |
| `GET /api/matches` | open | 200 `{matches:[...]}`, always includes id `demo` | |
| `GET /api/matches/:id/balls?since=<seq>` | open | 200 `{balls:[...]}`, `seq` ascending | 400, 404 |
| `POST /api/matches/:id/predictions` `{innings,over,bucket}` | fan | 201 `{prediction}` | 400, 401, 409 `locked` or `already_predicted` |
| `GET /api/matches/:id/leaderboard` | open | 200 `{leaderboard:[{rank,name,points,...}]}` | 404 |
| `POST /api/matches/:id/chat` `{text}` | fan | 201 `{message}` | 400, 401, 422 `blocked`, 429 `rate_limited` |
| `POST /api/matches/:id/ask` `{question,earlier?}` | fan | 200 `{answer}` | 400, 401, 429 |
| `POST /api/matches/:id/simulate` `{count?,outcome?}` | admin | 200 `{balls:[...]}` | 400, 401 no token, 403 fan, 404, 429 |
| `WS /ws?matchId=<id>&since=<seq>` | open | messages below | close code 4404 for an unknown match |

Added for our own client: `GET /api/me`, `GET /api/matches/:id` (snapshot), `GET /api/matches/:id/scorecard`, `GET /api/matches/:id/summaries`, `GET /api/matches/:id/chat`, `GET /api/matches/:id/predictions/me`, `GET /api/push/key`, `POST /api/matches/:id/push`, `GET /api/matches/:id/wicket`.

Every error is `{"error":{"code":"locked","message":"Over 13 has started. Predict over 14."}}`.

### Ball message

```json
{
  "type": "ball", "seq": 1482, "matchId": "demo", "round": 7,
  "innings": 2, "over": 12, "ball": 3, "legal": true,
  "batter": "...", "nonStriker": "...", "bowler": "...",
  "runs": { "bat": 4, "extras": 0, "total": 4 }, "extraType": null, "byeType": null,
  "wicket": null, "shot": "drive", "zone": "cover",
  "score": { "runs": 96, "wickets": 3, "overs": "12.3", "runRate": 7.68, "target": 167 },
  "ts": "2026-12-24T14:02:11.482Z"
}
```

- `GET .../balls` returns the same objects.
- `extraType` is `wide`, `no_ball`, `bye`, `leg_bye` or `null`. `byeType` is `bye` or `leg_bye` only on a no-ball whose runs were not hit, and `null` on every other ball.
- Only `ball` messages carry `seq`. Other messages that point at a ball use `ballSeq`, so no client can mistake them for a delivery.
- Other types: `hello`, `reset`, `commentary`, `chat`, `leaderboard`, `prediction_result`, `summary`, `round_end`.

### Decisions where the brief is open

| Question | Decision |
|---|---|
| Is `over` counted from 0 or 1? | From 0, matching the notation 12.3. The interface says "over 13" |
| What does `ball` count? | Every delivery in the over, from 1, wides and no-balls included, so no two balls of an over share a number. `score.overs` counts legal balls only |
| Which overs can be predicted? | The API accepts any over of the current match that has not started. The interface offers only the next one |
| A prediction for an unknown match | 404, as for its balls and leaderboard |
| "3 for the next one" | 3 points for a bucket directly beside the right one: `0-5` against `6-10`, or `6-10` against `11+` |
| Runs in an over | All runs, extras included |
| An innings ends during an over | The over is scored on the runs made |
| An innings ends before a predicted over starts | The prediction is void: 0 points, shown as "not bowled" |
| `demo` loops, but predictions are "one per over" | Each loop is a `round`. Uniqueness includes the round |
| Who is on the leaderboard? | The first 100 fans with at least one scored prediction, 0 points included. Admins are left out, because they can bowl |
| What does `prediction_result` carry? | What the over gave, for everyone: `round`, `innings`, `over`, `runs`, `bucket`. Each browser compares it with its own picks, so the WebSocket needs no login |
| What is in the match snapshot? | `{match, lastResult, balls}`: every ball of the round in play and no score, because the page runs the balls through the shared engine |
| Which picks does `predictions/me` give? | Those of the round in play |
| What is in a chat message? | `id`, `matchId`, `userId`, `name`, `text`, `ts`, the same on REST and WebSocket. New lines become spaces |
| Who can read chat? | Everyone. `GET .../chat` gives `{messages:[...]}`, the last 50, oldest first |
| Leaderboard period | All rounds by default; `?round=current` for this match |
| Byes or leg byes off a no-ball | `extraType` is `no_ball`, `byeType` says which. The bowler is charged the 1 no-ball run only |
| Who takes strike after a catch | The new batter, as Law 18.11 says, unless the over has just ended |
| Which end is empty after a run out | The end of the batter run out, after strike changes for the runs completed. The delivery does not record where the run out happened |
| What does `hello` carry? | `matchId` and `ballSeq`, the latest ball, so a client knows when it has caught up |
| `since` is missing | It counts as 0, on REST and on WebSocket |
| `since` is ahead of the match | WebSocket sends `reset`, then every ball. It means the database was started again |
| `since` is not a whole number | REST answers 400. WebSocket closes with 4400 |
| What is in a commentary message? | `matchId`, `ballSeq`, `text` and `source`: `live` (an AI wrote it for this ball), `bank` (a line written before) or `template` (the bare facts) |
| Where are the lines of earlier balls? | `GET /api/matches/:id/commentary`, open to everyone, gives `{commentary:[...]}`: the lines of the round in play, in the order of their balls. 404 for an unknown match |
| What is in the answer to a question? | `answer`, one or more sentences, and `from`, the balls it was worked out from, such as "the first innings, up to 12.3 overs". `from` is `null` if the question was refused |
| What status does a refused question get? | 200, with an `answer` that says what can be asked: the request was good, and sending it again would change nothing. 404 for an unknown match |
| How many questions can a fan ask? | 10 a minute, then 429 with `Retry-After`. A question has 1 to 200 characters |
| What is `earlier` in a question? | Optional: up to 5 questions of this match that were answered before, newest first, each `{question, answer}`, with at most 500 characters of the answer. With it, "and Falcons?" or "is he out?" is understood. The server stores none of it |
| What is in the scorecard? | `{scorecard, last}`: the match in play and the one before it, or `null` if there is none. Each has `round`, `innings` and `result`, which is `null` until the match ends. The chase is there as soon as the first innings has ended |
| What is in an innings of the scorecard? | `team`, `runs`, `wickets`, `overs`, `runRate`, `target`, `batters` in the order they came in, each with `out` (`kind`, `bowler`, `fielder`) or `null`, `extras` with their `total`, `fallOfWickets` with the score just after each, and `bowlers` with `economy`. 404 for an unknown match |
| What does `round_end` carry? | `matchId`, `ballSeq` of the last ball, `round` and `result`, such as "Falcons won by 3 wickets". It is sent once the next match is open, so the scorecard then has this one as `last`. A lost one is not sent again; the balls tell the same |
| What does `summary` carry? | `matchId`, `ballSeq` of the ball that ended the innings, `round`, `innings`, `summary`, `highlights` (always 3 texts) and `source`: `live` (an AI worded the highlights) or `template` (code did). Code chooses the highlights and writes the summary and every number and name, for both |
| Where is the summary of an earlier innings? | `GET /api/matches/:id/summaries`, open to everyone, gives `{summaries:[...]}`: those of the match in play and the one before it, oldest first. 404 for an unknown match |
| How are notifications turned on? | `POST /api/matches/:id/push` with `{endpoint, on}`, where `endpoint` is the address that the browser got from its push service, gives `{round, seconds}`: the match in play and how long they stay on, 7200, or `null` and 0 when off. They go on through the matches that follow. No account is needed. 400 for any address but those of Google, Mozilla, Apple and Microsoft, and 429 after 10 changes a minute from one address. `GET /api/push/key` gives `{key}` for the browser |
| What does a notification carry? | Nothing. It wakes the page, which asks `GET /api/matches/:id/wicket` for `{wicket: {text, score}}`, or `null` before the first wicket |
| What does `simulate` take? | `count`: 1 to 6 balls, 1 if left out. `outcome`: `0`, `1`, `2`, `3`, `4`, `6`, `wicket`, `wide` or `no_ball`, the same for every ball of the call; random if left out. A run count may also be a number. On a free hit, a `wicket` is a run out |
| How much can an admin bowl? | 30 balls a minute, then 429 with `Retry-After`. The live match goes on beside it |
| A wicket on the ball that wins the match | Not simulated: the winning run ends the match, as Law 16 says. The engine still accepts one, because it must read older balls |
| Penalty runs for fielding offences (5) | Not simulated: the simulator has no fielding offences |
| `since` older than retained balls | REST returns all retained balls plus `"truncated": true`; WebSocket sends `reset` first |

## 2. Mandatory

### M1 Auth and roles (10)

| ID | Requirement | Check |
|---|---|---|
| M1.1 | Passwords hashed with argon2id; never logged or returned | unit; inspect a row |
| M1.2 | Token is a signed JWT with a 7 day life, sent as `Authorization: Bearer` | contract |
| M1.3 | Role is read from the database on admin calls, not trusted from the token | integration: demote an admin, old token gets 403 |
| M1.4 | Signup cannot set a role; a `role` field is rejected | integration |
| M1.5 | Login failure does not reveal whether the email exists | integration |
| M1.6 | 10 failed logins per email and IP in 15 minutes gives 429. Signup allows 200 an hour per IP, so 50 test users can register | integration |

### M2 Live feed (12)

| ID | Requirement | Check |
|---|---|---|
| M2.1 | Every ball is committed to PostgreSQL before anyone receives it | integration |
| M2.2 | `seq` rises by exactly 1 and never resets, including across loops and restarts | property test; restart test |
| M2.3 | Wides and no-balls add runs but are not legal balls | unit |
| M2.4 | Overs count legal balls only: 87 legal balls is 14.3 | unit |
| M2.5 | Run rate is runs x 6 / legal balls; 0 before the first legal ball | unit |
| M2.6 | Batting and bowling figures add up to the team total on every ball | property test over 1,000 simulated innings |
| M2.7 | `demo` is always live, with no gap over 3 s, including the innings break and restart | 15 minute soak |

Cricket rules the engine must get right: byes and leg byes are not charged to the bowler; run outs are not credited to the bowler; a no-ball counts as faced and a wide does not; strike changes on odd runs and at the end of an over; no bowler bowls consecutive overs or more than 4; only a run out is possible on a free hit; an innings ends at 10 wickets, 20 overs or when the target is passed.

### M3 Realtime (20)

| ID | Requirement | Check |
|---|---|---|
| M3.1 | 50 clients each receive every ball within 1 s of `ts` | `npm run test:live-ws` against the live link |
| M3.2 | A client returning with `since=N` receives N+1, N+2 ... in order, then live balls | integration, with balls bowled during replay |
| M3.3 | No ball is missing or repeated at the join between replay and live | same test, 200 random reconnects |
| M3.4 | One slow client cannot delay the others | integration: a client that stops reading is dropped |
| M3.5 | Dead connections are found within 60 s | integration |
| M3.6 | A lost Redis message is repaired without the client noticing | integration: drop one publish |

### M4 Predictions (15)

| ID | Requirement | Check |
|---|---|---|
| M4.1 | The lock is decided in the database, in the same row lock the ball uses | race test |
| M4.2 | One prediction per fan, over and round, by unique constraint | 20 parallel requests give one 201 and nineteen 409 |
| M4.3 | 10 for the right bucket, 3 for a neighbour, 0 otherwise | unit table: all 9 cases |
| M4.4 | Points are written in the transaction that ends the over | integration |
| M4.5 | The leaderboard is sent to all clients after each over; ties share a rank | integration |

### M5 Chat (10)

| ID | Requirement | Check |
|---|---|---|
| M5.1 | A message reaches every client of the match, on both instances | integration |
| M5.2 | A sixth attempt within any 10 s returns 429 with `Retry-After`. Blocked messages count too | integration |
| M5.3 | Abuse returns 422 and is neither stored nor broadcast | contract |
| M5.4 | English and romanised Hindi and Tamil abuse is covered; "killed that ball" is allowed | evaluation set of at least 100 lines |
| M5.5 | If the AI is down, the local filter still blocks and chat still works | integration with the provider mocked to fail |
| M5.6 | Text is shown as text, never as HTML | component test |

### M6 AI (18)

| ID | Requirement | Check |
|---|---|---|
| M6.1 | Every ball has one commentary line, sent within 5 s | soak |
| M6.2 | The feed continues at normal speed with the AI provider unreachable | integration |
| M6.3 | A line with a name or number that is not in its ball is thrown away | unit; 500 line check |
| M6.4 | Ask computes every number in code from stored balls. No model writes a number | code review; unit test for each intent |
| M6.5 | Questions outside the data are refused, naming what can be asked | evaluation set of at least 60 questions |
| M6.6 | Instructions hidden inside a question have no effect | evaluation set |
| M6.7 | AI calls stop at a daily cap, and the caps survive a restart | integration |

### M7 Product quality (shared with Engineering, 15)

| ID | Requirement | Check |
|---|---|---|
| M7.1 | Works from 320 px to 1440 px with no sideways scroll | Playwright at 320, 390, 768, 1440 |
| M7.2 | Loading, empty, error and offline states exist for each panel | component tests |
| M7.3 | Everything works by keyboard with visible focus | Playwright |
| M7.4 | Screen reader hears wickets, boundaries and over ends, not every ball | manual with NVDA or TalkBack |
| M7.5 | WCAG AA contrast; no meaning carried by colour alone | axe; DESIGN.md lint |
| M7.6 | Reduced motion is respected | Playwright |

## 3. Good to have and bonus

| ID | Requirement | Check |
|---|---|---|
| G1 | Two instances share balls and chat through Redis | clients on different instances see the same `seq` stream; stop the leader and the other takes over |
| G2 | Summary with exactly 3 highlights when an innings ends, checked like commentary | unit; soak |
| B1 | PWA opens the last scorecard with no network, showing how old it is. The network is always tried first, so nobody stays on an old version | Playwright offline |
| B2 | Ask by voice, with the answer read aloud; the button is hidden where the browser has no support | Playwright with a stand-in for the speech service; manual on Chrome for Android |
| B3 | Push for wickets, only after the fan asks for it, and for two hours | integration with a stand-in for the push service; run with those of Google and Microsoft on the live link; manual on Android |

## 4. Quality limits

| Area | Limit |
|---|---|
| API | p95 under 200 ms, without calls that wait on AI |
| Moderation | Gives up on the AI after 1.5 s and uses the local result |
| Web | JavaScript for the match screen at most 170 KB compressed |
| Input | Body at most 10 KB; chat 280 characters; question 200 characters |
| Privacy | Only message or question text goes to the AI provider: no name, email or ID |
| Recovery | Every container restarts by itself; nightly database dump, 7 kept |

## 5. Submission checklist

- [x] Repo public and created after 21 December, with real commits on each day
- [x] `git log -p | grep` finds no keys; secret scanning is on; only `.env.example` is committed
- [x] Live link works in an incognito window
- [ ] Live link works on mobile data
- [x] README.md: setup, `.env.example`, test logins, feature status, AI usage log
- [x] ARCHITECTURE.md: diagram, data model, trade-offs
- [x] Contract tests pass against the live link
- [ ] Uptime monitor on `/api/health`, with alerts to Shane
- [ ] Billing alert set; server credit checked to last past 31 January
- [x] Three-line summary, at most 600 characters
- [ ] Shane can explain every module without notes
