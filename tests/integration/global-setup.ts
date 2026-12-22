import pg from "pg";

/** Runs once before all tests: makes sure the test database exists. */
export default async function setup(): Promise<void> {
  const url = testDatabaseUrl();
  const dbName = new URL(url).pathname.slice(1);

  // CREATE DATABASE cannot run inside the database being created, so connect to the default one.
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    // A database name cannot be a query parameter, so it is escaped as an identifier instead.
    if (found.rowCount === 0) await client.query(`CREATE DATABASE ${client.escapeIdentifier(dbName)}`);
  } finally {
    await client.end();
  }
}

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (url === undefined || url === "") {
    throw new Error("TEST_DATABASE_URL is not set: copy .env.example to .env and run npm run db:up");
  }
  return url;
}
