import pg from "pg";
import type { Logger } from "pino";

export function createPool(connectionString: string, logger: Logger): pg.Pool {
  const pool = new pg.Pool({ connectionString });
  // An idle connection that drops emits here. Without a listener that error would end the process;
  // the pool replaces the connection on its own.
  pool.on("error", (error) => {
    logger.error({ err: error }, "idle database connection failed");
  });
  return pool;
}
