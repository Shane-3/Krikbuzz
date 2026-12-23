import { Router, type Request } from "express";
import type pg from "pg";
import { z } from "zod";
import { hashPassword, passwordMatches } from "../auth/password.js";
import type { Tokens } from "../auth/token.js";
import { createUser, findLogin, findUserById, type User } from "../auth/users.js";
import { HttpError } from "./errors.js";

// strictObject refuses unknown fields, so a `role` is an error and not quietly ignored (M1.4).
const Signup = z.strictObject({
  email: z.string("Enter an email address.").trim().max(254, "Enter a shorter email address.").pipe(z.email("Enter a valid email address.")),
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

const Login = z.object({ email: z.string().trim().max(254), password: z.string().max(128) });

export function authRouter(pool: pg.Pool, tokens: Tokens): Router {
  const router = Router();

  router.post("/auth/signup", async (req, res) => {
    const input = Signup.safeParse(req.body);
    if (!input.success) throw new HttpError(400, "invalid", input.error.issues[0]?.message ?? "Check the details and try again.");
    const { email, name, password } = input.data;
    const user = await createUser(pool, email, name, await hashPassword(password));
    if (user === null) throw new HttpError(409, "email_taken", "This email already has an account. Log in instead.");
    res.status(201).json({ token: await tokens.sign(user.id), user });
  });

  router.post("/auth/login", async (req, res) => {
    const input = Login.safeParse(req.body);
    const found = input.success ? await findLogin(pool, input.data.email) : null;
    const matches = input.success && (await passwordMatches(found?.passwordHash, input.data.password));
    // One answer for every failure, so it does not reveal whether the email exists (M1.5).
    if (found === null || !matches) throw new HttpError(401, "invalid_credentials", "The email or password is not right.");
    res.json({ token: await tokens.sign(found.user.id), user: found.user });
  });

  router.get("/me", async (req, res) => {
    res.json({ user: await requireUser(req, pool, tokens) });
  });

  return router;
}

/**
 * The signed-in user, or a 401. The user is read from the database on every call, so a changed
 * role or a deleted account takes effect at once, not when a 7 day token expires (M1.3).
 */
export async function requireUser(req: Request, pool: pg.Pool, tokens: Tokens): Promise<User> {
  const token = /^Bearer (\S+)$/i.exec(req.get("authorization") ?? "")?.[1];
  const id = token === undefined ? null : await tokens.read(token);
  const user = id === null ? null : await findUserById(pool, id);
  if (user === null) throw new HttpError(401, "unauthorized", "Log in to continue.");
  return user;
}
