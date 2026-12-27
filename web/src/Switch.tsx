interface SwitchProps {
  label: string;
  on: boolean;
  busy?: boolean;
  onChange: (on: boolean) => void;
}

/** A setting that is on or off. The whole row can be tapped, because the box alone is too small for a thumb. */
export function Switch({ label, on, busy = false, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-disabled={busy}
      className="flex min-h-11 w-full items-center gap-3 text-left"
      onClick={() => {
        if (!busy) onChange(!on);
      }}
    >
      <span className={`grid size-5 shrink-0 place-items-center border-[1.5px] border-ink ${on ? "bg-ink text-ground" : ""}`}>
        {on && (
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M3 8.5 6.5 12 13 4.5" />
          </svg>
        )}
      </span>
      {label}
    </button>
  );
}
