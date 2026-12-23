import type pg from "pg";

/** What a client may see. The password hash is deliberately not part of it. */
export interface User {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
}

const USER_COLUMNS = "id, email, name, role";

/** Null if the email is in use. The unique index decides, so two signups at once cannot both succeed. */
export async function createUser(pool: pg.Pool, email: string, name: string, passwordHash: string): Promise<User | null> {
  const result = await pool.query<User>(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (lower(email)) DO NOTHING
     RETURNING ${USER_COLUMNS}`,
    [email, name, passwordHash],
  );
  return result.rows[0] ?? null;
}

export async function findUserById(pool: pg.Pool, id: string): Promise<User | null> {
  const result = await pool.query<User>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

/** Only login needs the hash, so only this query reads it, apart from the user. */
export async function findLogin(pool: pg.Pool, email: string): Promise<{ user: User; passwordHash: string } | null> {
  const result = await pool.query<User & { password_hash: string }>(
    `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE lower(email) = lower($1)`,
    [email],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  const { password_hash: passwordHash, ...user } = row;
  return { user, passwordHash };
}
