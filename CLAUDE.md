# CLAUDE.md

Krikbuzz Live is a real-time cricket match centre, built by Shane for a hiring challenge. Deadline: Sunday 27 December 2026, 11:59 PM IST.

## Read before working

| Working on | Read |
|---|---|
| Anything | docs/REQUIREMENTS.md: the IDs and the API contract |
| Server, database, WebSocket, AI | docs/ARCHITECTURE.md |
| Anything a fan sees | docs/DESIGN.md |
| Choosing a skill or MCP | docs/SKILLS.md |
| Why the product exists | docs/PRD.md |

If code and a document disagree, stop and ask. Do not quietly change either one.

## How we work

Shane must be able to explain every line in an interview. That matters more than speed.

1. Name the requirement ID. Propose a short plan and wait for a yes.
2. Write the failing test first for the engine, replay, locking, scoring, rate limit and grounding.
3. Build the smallest piece that passes. Keep a change under about 200 lines where possible.
4. Explain it: what it does, why this way, what would break it. Then ask Shane one question about it. Move on when he can answer.
5. Add a line to the AI usage log in README.md: date, part, what AI did, what Shane changed or decided.
6. At every commit point, run `npm run check`, then commit in the format under Commits and push. Never add a co-author line. Never rewrite history or change a commit date.

Say plainly when something is untested or uncertain. Never report a check as passed without running it.

## Commits

Commit each time one small thing works and `npm run check` passes. Expect several commits on every working day, pushed the same day. Do not save work up for one large commit.

Format: `type(scope): what changed`, with the requirement ID in the body.

| Type | Use for |
|---|---|
| `feat` | Something new that works |
| `fix` | A bug corrected. There is no `bug` type |
| `test` | Tests only |
| `refactor` | Same behaviour, better code |
| `perf` | Faster or smaller |
| `style` | Code formatting only. A visual change is `feat` or `fix` |
| `docs` | Documents only |
| `chore` | Setup, dependencies, tooling |
| `ci` | GitHub Actions and deployment |

Scopes: `auth`, `engine`, `feed`, `ws`, `predict`, `chat`, `ai`, `ui`, `db`, `deploy`.

- Start with a verb in the present tense, in lower case, with no full stop. Keep the first line under 72 characters.
- One purpose per commit. If the message needs "and", split it.
- For a fix, the body says what was wrong and why.
- Never use "update", "changes", "final" or "wip" as the whole message.

```
feat(engine): count overs from legal balls only

M2.3, M2.4. Wides and no-balls add runs but do not advance the over.
```

```
fix(ws): queue live balls while replay is running

M3.3. A ball bowled during replay was lost because the client
joined the hub only after the database read finished.
```

## Commands

Create these scripts on day one and keep the names.

```bash
npm run dev            # web and server, watching
npm run db:up          # local PostgreSQL and Redis
npm run db:migrate
npm test               # unit and integration
npm run test:contract  # BASE_URL=... to run against the live link
npm run test:live-ws   # 50 clients, delivery time and gaps
npm run test:e2e
npm run eval           # moderation and Ask sets
npm run check          # types, lint, tests; must pass before a commit
```

## Rules that must hold

**The ball**
- Commit the ball to PostgreSQL before publishing it. Nothing slow goes between the two.
- `seq` rises by exactly 1 and never resets, even when the demo loops.
- Only `shared/src/engine` computes a score. Never compute runs, overs or rates anywhere else.
- The gap between demo balls must stay under 3 s, with no pause at an innings break.

**Realtime**
- Join order: queue live balls, replay, send the queue, go live. Never read first and subscribe second.
- Only `ball` messages have a `seq` field.

**Predictions**
- The database decides the lock and uniqueness. A check in the interface is a courtesy.
- Never compare clocks to decide a lock.

**AI**
- No AI call inside the ball path or inside a database transaction.
- Every AI call has a timeout, a daily cap and a fallback.
- Ask: the model chooses an intent; code computes and writes the answer. The model never writes a number.
- Generated text passes `ai/grounding.ts` or is discarded.
- Label a line's source honestly. A template line is not AI commentary.

**Contract**
- Do not rename paths, fields or status codes in REQUIREMENTS.md section 1.

**Security**
- No secret in code, tests, logs or commits. A new variable goes in `.env.example` with a fake value.
- Parameters in every SQL query. Zod on every input.
- Never log passwords, tokens or chat text.

**Interface**
- Use only tokens from DESIGN.md. No raw hex values or new fonts in components.
- Restyle anything from shadcn/ui before it is used.
- Each panel ships with its loading, empty, error and offline states.

## Style

- TypeScript strict; no `any`. Plain SQL; no ORM.
- Small named functions. A comment explains why, not what.
- Ask before adding a dependency, and say what it replaces.
- Text in documents and in the interface uses no contractions.

## Not now

No dark theme, microservices, GraphQL, Kubernetes, second animation library or real match feed. Bonus work starts only after M1 to M7 pass on the live link.
