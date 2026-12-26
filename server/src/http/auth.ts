import { Router, type Request } from "express";
import type pg from "pg";
import { z } from "zod";
import { hashPassword, passwordMatches } from "../auth/password.js";
import type { Tokens } from "../auth/token.js";
import { createUser, findLogin, findUserById, type User } from "../auth/users.js";
import type { Limit, Limiter } from "../redis/rateLimit.js";
import { HttpError, tooMany } from "./errors.js";

const FAILED_LOGINS: Limit = { name: "failed-login", max: 10, windowMs: 15 * 60 * 1000 };
// High, because many fans can share one address, and 50 test users must be able to register (M1.6).
const SIGNUPS: Limit = { name: "signup", max: 200, windowMs: 60 * 60 * 1000 };

const Email = z
  .string("Enter an email address.")
  .trim()
  .max(254, "Enter a shorter email address.")
  .pipe(z.email("Enter a valid email address."));

// strictObject refuses unknown fields, so a `role` is an error and not quietly ignored (M1.4).
const Signup = z.strictObject({
  email: Email,
  // The upper limit keeps the cost of one hash fixed.
  password: z
    .string("Enter a password.")
    .min(8, "The password needs at least 8 characters.")
    .max(128, "The password can have at most 128 characters."),
  name: z
    .string("Enter a name.")
    .trim()
    .min(1, "Enter a name.")
    .max(40, "The name can have at most 40 characters.")
    // Control characters are never part of a name, and PostgreSQL cannot store the null character.
    .regex(/^\P{Cc}*$/u, "The name has a character that cannot be used."),
});

const Login = z.object({ email: Email, password: z.string().max(128) });

export function authRouter(pool: pg.Pool, tokens: Tokens, limiter: Limiter): Router {
  const router = Router();

  router.post("/auth/signup", async (req, res) => {
    const input = Signup.safeParse(req.body);
    if (!input.success) throw new HttpError(400, "invalid", input.error.issues[0]?.message ?? "Check the details and try again.");
    const { email, name, password } = input.data;
    // Before the hash, which is the costly part.
    const taken = await limiter.take(SIGNUPS, req.ip ?? "");
    if (!taken.allowed) throw tooMany("signups from this address", taken.retryAfterS);
    const user = await createUser(pool, email, name, await hashPassword(password));
    if (user === null) throw new HttpError(409, "email_taken", "This email already has an account. Sign in instead.");
    res.status(201).json({ token: await tokens.sign(user.id), user });
  });

  router.post("/auth/login", async (req, res) => {
    const input = Login.safeParse(req.body);
    // One answer for every failure, so it does not reveal whether the email exists (M1.5).
    const wrong = new HttpError(401, "invalid_credentials", "The email or password is not right.");
    if (!input.success) throw wrong;
    const { email, password } = input.data;

    // Counted before the password is checked, and given back unless it was wrong. Counting afterwards
    // would let a hundred guesses sent at once all pass while the count was still 0.
    const taken = await limiter.take(FAILED_LOGINS, `${req.ip ?? ""} ${email.toLowerCase()}`);
    if (!taken.allowed) throw tooMany("failed logins", taken.retryAfterS);
    let user: User | null;
    try {
      user = await checkLogin(pool, email, password);
    } catch (error) {
      // A fault of ours is not a failed login.
      await taken.giveBack();
      throw error;
    }
    if (user === null) throw wrong;
    await taken.giveBack();
    res.json({ token: await tokens.sign(user.id), user });
  });

  router.get("/me", async (req, res) => {
    res.json({ user: await requireUser(req, pool, tokens) });
  });

  return router;
}

async function checkLogin(pool: pg.Pool, email: string, password: string): Promise<User | null> {
  const found = await findLogin(pool, email);
  return (await passwordMatches(found?.passwordHash, password)) ? (found?.user ?? null) : null;
}

/**
 * The signed-in user, or a 401. The user is read from the database on every call, so a changed
 * role or a deleted account takes effect at once, not when a 7 day token expires (M1.3).
 */
export async function requireUser(req: Request, pool: pg.Pool, tokens: Tokens): Promise<User> {
  const token = /^Bearer (\S+)$/i.exec(req.get("authorization") ?? "")?.[1];
  const id = token === undefined ? null : await tokens.read(token);
  const user = id === null ? null : await findUserById(pool, id);
  if (user === null) throw new HttpError(401, "unauthorized", "Sign in to continue.");
  return user;
}
