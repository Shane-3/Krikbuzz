import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";

export const MIGRATIONS_DIR = fileURLToPath(new URL("./migrations/", import.meta.url));

// Any fixed number works. Both app instances use the same one, so only one of them migrates at a time.
const MIGRATION_LOCK = 4_242_001;

/**
 * Applies each .sql file in `dir` not yet recorded in schema_migrations, in name order
 * (001_, 002_, ...). Each file runs in its own transaction with its record, so a file is
 * either fully applied and recorded, or not at all. Returns the files applied.
 */
export async function migrate(pool: pg.Pool, dir: string): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK]);
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const done = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const applied = new Set(done.rows.map((row) => row.name));
    const files = (await readdir(dir)).filter((file) => file.endsWith(".sql")).sort();

    const newlyApplied: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      await applyOne(client, file, await readFile(path.join(dir, file), "utf8"));
      newlyApplied.push(file);
    }
    return newlyApplied;
  } finally {
    // Ending the session frees the advisory lock, so the connection is closed rather than reused.
    client.release(true);
  }
}

async function applyOne(client: pg.PoolClient, file: string, sql: string): Promise<void> {
  try {
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw new Error(`migration ${file} failed`, { cause: error });
  }
}
