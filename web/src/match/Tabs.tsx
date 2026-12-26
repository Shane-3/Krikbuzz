import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

export interface Tab {
  name: string;
  panel: ReactNode;
}

/** Every panel stays on the page and the others are hidden, so a half-written message survives a look at another tab. */
export function Tabs({ label, tabs }: { label: string; tabs: readonly Tab[] }) {
  const id = useId();
  const [wanted, setWanted] = useState(tabs[0]?.name);
  // The points table leaves the tabs when the window is wide, so the tab that was open can be gone.
  const open = tabs.find(({ name }) => name === wanted)?.name ?? tabs[0]?.name;

  function move(event: KeyboardEvent<HTMLElement>): void {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const to = (tabs.findIndex(({ name }) => name === open) + step + tabs.length) % tabs.length;
    setWanted(tabs[to]?.name);
    (event.currentTarget.children[to] as HTMLElement).focus();
  }

  return (
    <>
      <div role="tablist" aria-label={label} className="flex gap-4 border-b border-rule min-[360px]:gap-6" onKeyDown={move}>
        {tabs.map(({ name }) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${id}-${name}`}
            aria-controls={`${id}-${name}-panel`}
            aria-selected={name === open}
            tabIndex={name === open ? 0 : -1}
            className={`relative -mb-px h-12 border-b-3 before:absolute before:inset-y-0 before:-inset-x-2 font-[650] ${name === open ? "border-ink" : "border-transparent text-muted hover:text-ink"}`}
            onClick={() => {
              setWanted(name);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {tabs.map(({ name, panel }) => (
        <div key={name} role="tabpanel" id={`${id}-${name}-panel`} aria-labelledby={`${id}-${name}`} hidden={name !== open} className="pt-3">
          {panel}
        </div>
      ))}
    </>
  );
}
