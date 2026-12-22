import { randomUUID } from "node:crypto";
import pg from "pg";
import { testDatabaseUrl } from "../global-setup.js";

export interface TestDb {
  /** Connections whose search_path is this test's own schema. */
  pool: pg.Pool;
  schema: string;
  close(): Promise<void>;
}

/**
 * A fresh, empty schema for one test. Unqualified table names land in it, so test files can run
 * in parallel without seeing each other's tables, and closing drops everything.
 */
export async function createTestDb(): Promise<TestDb> {
  const url = testDatabaseUrl();
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${admin.escapeIdentifier(schema)}`);

  const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
  return {
    pool,
    schema,
    async close() {
      await pool.end();
      await admin.query(`DROP SCHEMA ${admin.escapeIdentifier(schema)} CASCADE`);
      await admin.end();
    },
  };
}
