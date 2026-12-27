import { useStore } from "../store.js";
import { Switch } from "../Switch.js";
import type { Alerts } from "./alerts.js";

export function WicketSwitch({ alerts, round }: { alerts: Alerts; round: number }) {
  const { round: onFor, busy, problem } = useStore(alerts);
  return (
    <div className="mb-2">
      <Switch label="Notify me of wickets in this match" on={onFor === round} busy={busy} onChange={(on) => void alerts.set(on)} />
      <p role="status" className="text-small text-muted empty:hidden">
        {busy ? "Waiting for your browser." : problem !== null && <span className="text-leather">{problem}</span>}
      </p>
    </div>
  );
}
