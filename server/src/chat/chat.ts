import type { ChatMessage } from "@krikbuzz/shared";
import type pg from "pg";

/** Enough to fill a screen when a page opens. Older messages stay stored but are not offered. */
const RECENT = 50;

interface ChatRow {
  id: string;
  user_id: string;
  name: string;
  text: string;
  created_at: Date;
}

/** Null if there is no such match. */
export async function storeMessage(pool: pg.Pool, matchId: string, user: { id: string; name: string }, text: string): Promise<ChatMessage | null> {
  const result = await pool.query<Omit<ChatRow, "name">>(
    `INSERT INTO chat_messages (match_id, user_id, text) SELECT id, $2, $3 FROM matches WHERE id = $1
     RETURNING id, user_id, text, created_at`,
    [matchId, user.id, text],
  );
  const row = result.rows[0];
  return row === undefined ? null : toMessage(matchId, { ...row, name: user.name });
}

/** The latest messages, oldest first, or null if there is no such match. */
export async function recentMessages(pool: pg.Pool, matchId: string): Promise<ChatMessage[] | null> {
  const known = await pool.query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
  if (known.rowCount === 0) return null;
  const result = await pool.query<ChatRow>(
    `SELECT c.id, c.user_id, u.name, c.text, c.created_at
     FROM chat_messages c JOIN users u ON u.id = c.user_id
     WHERE c.match_id = $1 ORDER BY c.id DESC LIMIT ${String(RECENT)}`,
    [matchId],
  );
  return result.rows.reverse().map((row) => toMessage(matchId, row));
}

function toMessage(matchId: string, row: ChatRow): ChatMessage {
  return { type: "chat", id: Number(row.id), matchId, userId: row.user_id, name: row.name, text: row.text, ts: row.created_at.toISOString() };
}
