# PRD: Krikbuzz Live

A live cricket match centre that a fan keeps open through a whole match.

| | |
|---|---|
| Owner | Shane |
| Deadline | Sunday 27 December 2026, 11:59 PM IST. Links lock on submission. |
| Must stay live | Until 31 January 2027, unattended |
| Read next | [REQUIREMENTS.md](REQUIREMENTS.md), [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md) |

## The problem

A fan follows a match on a phone, on a patchy network, with one thumb. Three things ruin that:

1. The score is late, or jumps because balls were missed.
2. Between balls there is nothing to do, so the fan leaves.
3. The AI on the page says something false, and the fan stops trusting the score beside it.

## The product idea

Most score apps show a chart of runs per over and hide it in a tab. Here that chart is the centre of the screen, and it is also the game. Every finished over is a bar. The next over is an empty column split into three bands: 0-5, 6-10 and 11+. The fan taps a band to predict, and then watches the bar grow into it, ball by ball.

One picture answers "how is the innings going?", takes the prediction and shows whether it was right.

## Who it is for

| Person | Situation | Needs |
|---|---|---|
| Fan on the move | Phone, one hand, network drops | Correct score at a glance; catches up without a gap |
| Fan on the sofa | Match on TV, phone in hand | Something to do each over; chat; a leaderboard |
| Curious fan | Joined late | "Who is the top scorer?" answered from real data |
| Admin | Runs a demo | Bowl a delivery on demand |
| Evaluator | 50 scripted clients, then a walkthrough | Exact contract, clear documents, honest limits |

## What a fan can do

| Moment | What happens |
|---|---|
| Opens the link | Sees the live score without signing in |
| A ball is bowled | Score, over strip and bar update in under one second. A line of commentary follows |
| Before an over | Taps one of three bands. Sees how many balls are left before it locks |
| An over ends | Gets 10, 3 or 0 points; the leaderboard moves |
| Loses network | Keeps the last score, marked as old. On return, receives every missed ball in order |
| Chats | Message appears for everyone. Abuse is refused with a reason |
| Asks the match | Gets an answer computed from stored balls, or a plain refusal |
| An innings ends | Reads a short summary with three highlights |

Reading is open to everyone. Predicting, chatting and asking need an account.

## Scope

**Must ship:** M1 to M7 in REQUIREMENTS.md.

**Should ship:** G1 (two WebSocket instances with Redis) and G2 (innings summary). G1 is in the deployment from the start because the server chosen in ARCHITECTURE.md makes it cheap.

**Bonus, in this order:**
1. PWA with an offline scorecard: lowest risk, and it helps the main persona.
2. Voice "Ask the match": small once Ask works, but browser support varies.
3. Push notifications for wickets: last, because it is the hardest to prove on every phone.

A bonus starts only when every mandatory requirement passes on the live link.

**Not in this version:** real match feeds, native apps, more than one live match, dark theme, payments, password reset by email, super overs. A tied match is recorded as tied.

## How we know it works

| Measure | Target |
|---|---|
| Ball delivery, 50 clients on the live link | Every client gets every ball; slowest under 1 s |
| Balls lost or repeated after a reconnect | 0 |
| Longest gap between demo balls in normal running | 3 s |
| Scorecard against an independent recount | Identical |
| Numbers in AI text that are not in the source data | 0 |
| Abuse test set blocked / clean cricket talk wrongly blocked | At least 95% / at most 5% |
| Lighthouse accessibility on the match screen | At least 95 |

## Plan

| Day | Outcome at the end of the day |
|---|---|
| Tue 22 | Public repo; these documents committed |
| Wed 23 | Auth, schema, cricket engine with unit tests, simulator, **first deployment** |
| Thu 24 | WebSocket hub, replay, Redis across two instances, 50-client test passing on the live link |
| Fri 25 | Predictions, leaderboard, chat, rate limit, moderation; match screen usable on a phone |
| Sat 26 | Commentary, Ask, innings summary; design polish and accessibility; PWA |
| Sun 27 | Final contract run, README, incognito check. Submit by 8 PM, not at 11:59 PM |

If time runs short, cut in this order: push, voice, PWA, live-written commentary (the prepared bank remains), innings summary. Never cut replay, locking, grounding or tests.

## Risks

| Risk | Answer |
|---|---|
| A free host sleeps or a quota ends before 31 January | A server that is free on AWS until the end of 2027, with a budget alert; usage counted against caps in the database |
| Free AI limits change without notice | Every AI feature has a non-AI fallback; the feed never waits for AI |
| Too much code to explain in the interview | Small modules, plain SQL, and an explain-back step for each feature (see CLAUDE.md) |
| The brand resembles an existing product | Own wordmark, colours and layout; fictional teams and players |
