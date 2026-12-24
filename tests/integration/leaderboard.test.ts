import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { newFan } from "./helpers/fans.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

interface Entry {
  rank: number;
  name: string;
  points: number;
  predictions: number;
}

// Every test here only reads.
let db: TestDb;
let app: TestApp;

beforeAll(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  app = await startTestApp(db.pool);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

/** Each pick is [round, points]; points of null is a pick not scored yet, "void" one for an over never bowled. */
async function fan(name: string, picks: [number, number | null | "void"][], role = "fan", email?: string): Promise<void> {
  const { id } = await newFan(db.pool, name, email);
  await db.pool.query("UPDATE users SET role = $2 WHERE id = $1", [id, role]);
  for (const [over, [round, points]] of picks.entries()) {
    const status = points === null ? "open" : points === "void" ? "void" : "scored";
    await db.pool.query(
      "INSERT INTO predictions (user_id, match_id, round, innings, over_no, bucket, status, points) VALUES ($1, 'demo', $2, 1, $3, '0-5', $4, $5)",
      [id, round, over, status, typeof points === "number" ? points : 0],
    );
  }
}

async function board(query = "", matchId = "demo"): Promise<{ status: number; body: { leaderboard?: Entry[]; error?: { code: string } } }> {
  const response = await fetch(`${app.url}/api/matches/${matchId}/leaderboard${query}`);
  return { status: response.status, body: (await response.json()) as { leaderboard?: Entry[]; error?: { code: string } } };
}

describe("GET /api/matches/:id/leaderboard", () => {
  it("is empty before anyone has been scored", async () => {
    expect(await board()).toEqual({ status: 200, body: { leaderboard: [] } });
  });

  describe("with fans", () => {
    beforeAll(async () => {
      await db.pool.query("INSERT INTO rounds (match_id, round) VALUES ('demo', 2)");
      await db.pool.query("UPDATE matches SET round = 2 WHERE id = 'demo'");
      await fan("Zoya", [[1, 10], [2, 10]]);
      await fan("Asha", [[1, 10], [1, 3], [2, null]]);
      await fan("Ravi", [[2, 10], [2, 3], [2, "void"]]);
      await fan("Kabir", [[1, 0]]);
      await fan("Waiting", [[2, null]]);
      await fan("Not bowled", [[2, "void"]]);
      await fan("Boss", [[1, 10], [1, 10], [2, 10]], "admin");
    });

    it("ranks by points over all rounds; a tie shares a rank and the next rank is skipped (M4.5)", async () => {
      const id = expect.any(String) as string;
      expect(await board()).toEqual({
        status: 200,
        body: {
          leaderboard: [
            { rank: 1, userId: id, name: "Zoya", points: 20, predictions: 2 },
            { rank: 2, userId: id, name: "Asha", points: 13, predictions: 2 },
            { rank: 2, userId: id, name: "Ravi", points: 13, predictions: 2 },
            { rank: 4, userId: id, name: "Kabir", points: 0, predictions: 1 },
          ],
        },
      });
    });

    it("counts only this match with round=current", async () => {
      const { body } = await board("?round=current");
      expect(body.leaderboard?.map((e) => [e.rank, e.name, e.points])).toEqual([[1, "Ravi", 13], [2, "Zoya", 10]]);
    });

    it("never shows an email", async () => {
      expect(JSON.stringify((await board()).body)).not.toContain("@");
    });

    it("keeps two fans with the same name apart", async () => {
      await fan("Kabir", [[1, 3]], "fan", "other-kabir@example.com");
      const { body } = await board();
      expect(body.leaderboard?.filter((e) => e.name === "Kabir").map((e) => [e.rank, e.points])).toEqual([[4, 3], [5, 0]]);
    });
  });

  it("refuses any other round with 400, and an unknown match with 404", async () => {
    const bad = await board("?round=1");
    expect([bad.status, bad.body.error?.code]).toEqual([400, "invalid"]);
    const unknown = await board("", "no-such-match");
    expect([unknown.status, unknown.body.error?.code]).toEqual([404, "not_found"]);
  });
});
