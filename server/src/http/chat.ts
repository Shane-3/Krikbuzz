import type { MatchEvent } from "@krikbuzz/shared";
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import type { Tokens } from "../auth/token.js";
import { recentMessages, storeMessage } from "../chat/chat.js";
import type { Moderate } from "../chat/moderation.js";
import type { Limit, Limiter } from "../redis/rateLimit.js";
import { requireUser } from "./auth.js";
import { HttpError, tooMany } from "./errors.js";
import { MatchId } from "./params.js";

const CHAT: Limit = { name: "chat", max: 5, windowMs: 10_000 };
const MAX_CHARACTERS = 280;

const ChatBody = z.object({
  text: z
    .string("Write a message.")
    // One row for each message, so new lines become spaces.
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        // A letter, number, sign or emoji. Without one, the row would look empty.
        .regex(/[\p{L}\p{N}\p{P}\p{S}]/u, "Write a message.")
        // Code points, as PostgreSQL counts them. `length` would count one emoji as two.
        .refine((text) => Array.from(text).length <= MAX_CHARACTERS, `A message can have at most ${String(MAX_CHARACTERS)} characters.`)
        .regex(/^\P{Cc}*$/u, "The message has a character that cannot be used."),
    ),
});

export interface ChatOptions {
  pool: pg.Pool;
  tokens: Tokens;
  limiter: Limiter;
  moderate: Moderate;
  /** Sends the message to the fans of every instance. */
  tell: (event: MatchEvent) => Promise<void>;
  onError: (error: unknown) => void;
  /** Called with the id of a stored message that the AI has not checked. */
  onUnchecked: (messageId: number) => void;
}

export function chatRouter({ pool, tokens, limiter, moderate, tell, onError, onUnchecked }: ChatOptions): Router {
  const router = Router();

  // The order is that of ARCHITECTURE.md: signed in, valid, under the limit, checked, stored, sent.
  router.post("/:id/chat", async (req, res) => {
    const user = await requireUser(req, pool, tokens);
    const body = ChatBody.safeParse(req.body);
    if (!body.success) throw new HttpError(400, "invalid", body.error.issues[0]?.message ?? "Write a message.");
    // By fan and not by address, because many fans can share one.
    const taken = await limiter.take(CHAT, user.id);
    if (!taken.allowed) throw tooMany("messages", taken.retryAfterS);
    // Before the database, so that no transaction or lock waits for the AI.
    const verdict = await moderate(body.data.text);
    if (verdict === "abuse") throw new HttpError(422, "blocked", "This was not sent because it reads as abuse. Edit it and try again.");
    const matchId = MatchId.safeParse(req.params.id);
    const message = matchId.success ? await storeMessage(pool, matchId.data, user, body.data.text) : null;
    if (message === null) throw noMatch();
    if (verdict === "unchecked") onUnchecked(message.id);
    // Stored, so the answer is 201 even if this fails: the others see it when their page next loads.
    tell(message).catch(onError);
    res.status(201).json({ message });
  });

  router.get("/:id/chat", async (req, res) => {
    const matchId = MatchId.safeParse(req.params.id);
    const messages = matchId.success ? await recentMessages(pool, matchId.data) : null;
    if (messages === null) throw noMatch();
    res.json({ messages });
  });

  return router;
}

const noMatch = () => new HttpError(404, "not_found", "There is no match with this id.");
