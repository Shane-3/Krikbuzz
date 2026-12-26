import type { LeaderboardEntry } from "@krikbuzz/shared";
import type { GameState } from "./game.js";

interface PointsTableProps {
  game: Pick<GameState, "table" | "tableFailed">;
  userId: string | null;
  /** Such as "over 14", or null when no over is open. */
  nextOver: string | null;
  rows: number;
  onReload: () => void;
}

export function PointsTable({ game: { table, tableFailed }, userId, nextOver, rows, onReload }: PointsTableProps) {
  if (table === null) {
    return tableFailed ? (
      <p>
        The points table did not load.{" "}
        <button type="button" className="h-11 underline underline-offset-4" onClick={onReload}>
          Try again
        </button>
      </p>
    ) : (
      <p className="text-muted">Loading the points table.</p>
    );
  }
  if (table.length === 0) return <p className="text-muted">Nobody has scored yet.{nextOver === null ? "" : ` Pick a band for ${nextOver}.`}</p>;
  // A fan far below still wants to know the place, so that row is always there.
  const shown = table.filter((entry, i) => i < rows || entry.userId === userId);
  return (
    <table className="w-full">
      <thead className="text-small text-muted">
        <tr>
          <th scope="col" className="w-12 text-left font-[480]">
            <span className="sr-only">Place</span>
          </th>
          <th scope="col" className="text-left font-[480]">
            Fan
          </th>
          <th scope="col" className="w-16 text-right font-[480]">
            Overs
          </th>
          <th scope="col" className="w-20 pr-2 text-right font-[480]">
            Points
          </th>
        </tr>
      </thead>
      <tbody>
        {shown.map((entry) => (
          <Row key={entry.userId} entry={entry} isMe={entry.userId === userId} />
        ))}
      </tbody>
    </table>
  );
}

function Row({ entry: { rank, name, points, predictions }, isMe }: { entry: LeaderboardEntry; isMe: boolean }) {
  return (
    <tr className={`h-11 ${isMe ? "bg-screen font-[650]" : ""}`}>
      <td className="text-small pl-2 text-muted">{rank}</td>
      <td className="max-w-0 truncate">
        <bdi>{name}</bdi>
        {isMe && " (you)"}
      </td>
      <td className={`text-right ${isMe ? "" : "text-muted"}`}>{predictions}</td>
      <td className="text-heading pr-2 text-right font-stretch-[85%]">{points}</td>
    </tr>
  );
}
