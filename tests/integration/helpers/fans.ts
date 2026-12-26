import type pg from "pg";
import { createTokens } from "../../../server/src/auth/token.js";
import { createUser } from "../../../server/src/auth/users.js";
import { TEST_JWT_SECRET } from "./app.js";

export interface TestFan {
  id: string;
  token: string;
}

/** A signed-in fan. No password is hashed, because these tests do not log in. */
export async function newFan(pool: pg.Pool, name: string, email = `${name}@example.com`): Promise<TestFan> {
  const user = await createUser(pool, email, name, "no password");
  if (user === null) throw new Error(`${email} is taken`);
  return { id: user.id, token: await createTokens(TEST_JWT_SECRET).sign(user.id) };
}

/** No route can make an admin (M1.4), so tests do it as the seed script does: in the database. */
export async function newAdmin(pool: pg.Pool, name: string): Promise<TestFan> {
  const admin = await newFan(pool, name);
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
  return admin;
}
