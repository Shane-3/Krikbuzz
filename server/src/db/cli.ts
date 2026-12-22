// npm run db:migrate: applies new migrations to DATABASE_URL and reports what it did.
import pg from "pg";
import { MIGRATIONS_DIR, migrate } from "./migrate.js";

const url = process.env.DATABASE_URL;
if (url === undefined || url === "") {
  console.error("DATABASE_URL is not set: copy .env.example to .env");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: url });
try {
  const applied = await migrate(pool, MIGRATIONS_DIR);
  console.log(applied.length === 0 ? "Database is up to date" : `Applied: ${applied.join(", ")}`);
} finally {
  await pool.end();
}
