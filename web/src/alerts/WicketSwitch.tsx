import { useStore } from "../store.js";
import { Switch } from "../Switch.js";
import type { Alerts } from "./alerts.js";

export function WicketSwitch({ alerts }: { alerts: Alerts }) {
  const { on, busy, problem, note } = useStore(alerts);
  return (
    <div className="mb-2">
      <Switch label="Notify me of wickets for 2 hours" on={on} busy={busy} onChange={(next) => void alerts.set(next)} />
      <p role="status" className="text-small text-muted empty:hidden">
        {busy ? "Waiting for your browser." : problem !== null ? <span className="text-leather">{problem}</span> : note}
      </p>
    </div>
  );
}
