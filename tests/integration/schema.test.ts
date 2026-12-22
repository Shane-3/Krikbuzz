import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

// The checks on the balls table were first tried by hand on PostgreSQL 19. These make them repeatable.
const CHECK_VIOLATION = "23514";

let db: TestDb;
let seq = 0;

beforeAll(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  await db.pool.query("INSERT INTO matches (id, home, away, status) VALUES ('demo', 'Mariners', 'Falcons', 'live')");
});
afterAll(async () => {
  await db.close();
});

interface Row {
  legal: boolean;
  runsBat: number;
  runsExtra: number;
  extraType: string | null;
  byeType: string | null;
  wicketKind?: string | null;
}

/** Each insert gets its own seq and delivery slot, so only the checks under test can fail. */
function insertBall(row: Row): Promise<unknown> {
  seq++;
  return db.pool.query(
    `INSERT INTO balls (match_id, seq, round, innings, over_no, delivery, legal, batter, non_striker, bowler,
                        runs_bat, runs_extra, extra_type, bye_type, wicket_kind, player_out)
     VALUES ('demo', $1, 1, 1, 0, $2, $3, 'Vettath', 'Pereira', 'Kolhe', $4, $5, $6, $7, $8, $9)`,
    [
      seq,
      seq, // the delivery slot: a separate parameter, because seq is bigint and delivery is smallint
      row.legal,
      row.runsBat,
      row.runsExtra,
      row.extraType,
      row.byeType,
      row.wicketKind ?? null,
      row.wicketKind ? "Vettath" : null,
    ],
  );
}

describe("balls table checks", () => {
  it.each([
    { name: "a four", row: { legal: true, runsBat: 4, runsExtra: 0, extraType: null, byeType: null } },
    { name: "a no-ball with 2 byes", row: { legal: false, runsBat: 0, runsExtra: 3, extraType: "no_ball", byeType: "bye" } },
    {
      name: "stumped off a wide",
      row: { legal: false, runsBat: 0, runsExtra: 1, extraType: "wide", byeType: null, wicketKind: "stumped" },
    },
  ])("accepts $name", async ({ row }) => {
    await expect(insertBall(row)).resolves.toBeDefined();
  });

  it.each([
    // The NULL gap found on 23 December: NULL = 'no_ball' is NULL, and a CHECK lets NULL pass.
    { name: "byeType on a normal ball", row: { legal: true, runsBat: 0, runsExtra: 0, extraType: null, byeType: "bye" } },
    { name: "a no-ball with 3 extras and no byeType", row: { legal: false, runsBat: 0, runsExtra: 3, extraType: "no_ball", byeType: null } },
    {
      name: "caught off a no-ball",
      row: { legal: false, runsBat: 0, runsExtra: 1, extraType: "no_ball", byeType: null, wicketKind: "caught" },
    },
    { name: "a wide marked legal", row: { legal: true, runsBat: 0, runsExtra: 1, extraType: "wide", byeType: null } },
  ])("rejects $name", async ({ row }) => {
    await expect(insertBall(row)).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});
