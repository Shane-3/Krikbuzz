import type { LiveMatch } from "../live/match.js";
import type { PickRequest } from "../play/game.js";
import { lockWords, nextOver } from "../play/overs.js";

/** The pick that made the sheet open. The match goes on behind it, so this shows how long the over stays open. */
export function WaitingPick({ pick, match }: { pick: PickRequest; match: LiveMatch | null }) {
  const next = match === null ? null : nextOver(match);
  const open = next?.innings === pick.innings && next.over === pick.over;
  const over = `over ${String(pick.over + 1)}`;
  return (
    <p className="mt-4 flex justify-between gap-4 bg-screen px-3 py-2">
      <b className={`font-[650] ${open ? "" : "text-muted line-through"}`}>
        {pick.bucket} in {over}
      </b>
      <span>{open ? lockWords(next) : "This over has started"}</span>
    </p>
  );
}
