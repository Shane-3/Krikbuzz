import type pg from "pg";

/**
 * Counts one AI call, unless `cap` calls were already made today: true if the call may be made (M6.7).
 * In the database, so that the count is shared by both instances and survives a restart. One statement,
 * so calls at the same moment cannot both take the last place. The day is Google's, which starts at
 * midnight in California, because its own daily limit starts again then.
 */
export async function takeCall(pool: pg.Pool, purpose: string, cap: number): Promise<boolean> {
  if (cap < 1) return false;
  const result = await pool.query(
    `INSERT INTO ai_usage (day, purpose, calls) VALUES ((now() AT TIME ZONE 'America/Los_Angeles')::date, $1, 1)
     ON CONFLICT (day, purpose) DO UPDATE SET calls = ai_usage.calls + 1 WHERE ai_usage.calls < $2`,
    [purpose, cap],
  );
  return result.rowCount === 1;
}
