import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

const ALL_TABLES = [
  "ai_usage",
  "balls",
  "chat_messages",
  "commentary",
  "innings_summaries",
  "matches",
  "predictions",
  "push_subscriptions",
  "rounds",
  "schema_migrations",
  "users",
];

async function tablesIn(db: TestDb): Promise<string[]> {
  const result = await db.pool.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name",
    [db.schema],
  );
  return result.rows.map((row) => row.table_name);
}

describe("migrate", () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
  });
  afterEach(async () => {
    await db.close();
  });

  it("creates every table in an empty database", async () => {
    expect(await migrate(db.pool, MIGRATIONS_DIR)).toEqual(["001_init.sql", "002_demo_match.sql", "003_push.sql"]);
    expect(await tablesIn(db)).toEqual(ALL_TABLES);
  });

  it("applies nothing the second time", async () => {
    await migrate(db.pool, MIGRATIONS_DIR);
    expect(await migrate(db.pool, MIGRATIONS_DIR)).toEqual([]);
  });

  it("two app instances starting together apply each migration exactly once", async () => {
    const [first, second] = await Promise.all([migrate(db.pool, MIGRATIONS_DIR), migrate(db.pool, MIGRATIONS_DIR)]);
    expect([...first, ...second]).toEqual(["001_init.sql", "002_demo_match.sql", "003_push.sql"]);
  });

  describe("a migration that fails", () => {
    let dir: string;
    beforeEach(async () => {
      dir = await mkdtemp(path.join(tmpdir(), "krikbuzz-migrations-"));
      await writeFile(path.join(dir, "001_ok.sql"), "CREATE TABLE first_table (id int);");
      await writeFile(path.join(dir, "002_bad.sql"), "CREATE TABLE half_done (id int); SELECT * FROM no_such_table;");
    });
    afterEach(async () => {
      await rm(dir, { recursive: true });
    });

    it("is rolled back completely and not recorded, and names the file", async () => {
      await expect(migrate(db.pool, dir)).rejects.toThrow(/002_bad\.sql/);
      expect(await tablesIn(db)).toEqual(["first_table", "schema_migrations"]);
      const recorded = await db.pool.query<{ name: string }>("SELECT name FROM schema_migrations");
      expect(recorded.rows.map((row) => row.name)).toEqual(["001_ok.sql"]);
    });
  });
});
