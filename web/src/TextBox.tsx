import { useId, type ReactNode } from "react";

const WARN_FROM = 40;

interface TextBoxProps {
  label: string;
  button: string;
  text: string;
  /** Counted as the server counts: one emoji is one character. */
  max: number;
  /** True while nothing can be sent. */
  busy: boolean;
  problem: string | null;
  /** Shown while there is nothing else to say. */
  children: ReactNode;
  /** Another way to fill the box, such as the microphone. */
  extra?: ReactNode;
  onText: (text: string) => void;
  onSend: () => void;
}

/** One line of text and its button, for the chat and for Ask. */
export function TextBox({ label, button, text, max, busy, problem, children, extra, onText, onSend }: TextBoxProps) {
  const id = useId();
  const left = max - Array.from(text.trim()).length;
  const off = busy || left < 0 || text.trim() === "";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!off) onSend();
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          aria-describedby={`${id}-help`}
          autoComplete="off"
          enterKeyHint="send"
          className="h-12 min-w-0 flex-1 rounded-control border border-rule bg-screen px-3"
          value={text}
          onChange={(event) => {
            onText(event.target.value);
          }}
          onKeyDown={(event) => {
            // On an Indian language keyboard, Enter can also end the word that is being composed.
            if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
          }}
        />
        {extra}
        <button type="submit" aria-disabled={off} className="h-12 shrink-0 rounded-control bg-ink px-5 text-ground aria-disabled:cursor-default aria-disabled:bg-muted">
          {button}
        </button>
      </div>
      <p id={`${id}-help`} role="status" className="text-small mt-1 min-h-5 text-muted">
        {problem !== null ? <span className="text-leather">{problem}</span> : left < WARN_FROM ? room(left) : children}
      </p>
    </form>
  );
}

function room(left: number): string {
  const count = Math.abs(left);
  return `${String(count)} character${count === 1 ? "" : "s"} ${left < 0 ? "too many" : "left"}`;
}
