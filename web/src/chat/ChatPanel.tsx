import type { BallMessage } from "@krikbuzz/shared";
import { Fragment, useId, useState } from "react";
import { whenSent, type ChatState } from "./chat.js";

/** The limit of the API, counted as the server counts it: one emoji is one character. */
const MAX_CHARACTERS = 280;
const WARN_FROM = 40;

interface ChatPanelProps {
  chat: ChatState;
  /** The balls of the round in play, for the number beside each message. */
  balls: readonly BallMessage[];
  onSend: (text: string) => Promise<boolean>;
  onReload: () => void;
}

export function ChatPanel({ chat, balls, onSend, onReload }: ChatPanelProps) {
  return (
    <>
      <Composer chat={chat} onSend={onSend} />
      <Messages chat={chat} balls={balls} onReload={onReload} />
    </>
  );
}

function Composer({ chat: { problem, waitS, sending }, onSend }: Pick<ChatPanelProps, "chat" | "onSend">) {
  const id = useId();
  const [text, setText] = useState("");
  const left = MAX_CHARACTERS - Array.from(text.trim()).length;
  const off = sending || waitS > 0 || left < 0 || text.trim() === "";

  async function send(): Promise<void> {
    if (off) return;
    // A refused message stays in the box, to be edited.
    if (await onSend(text)) setText("");
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <label htmlFor={id}>Your message</label>
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          aria-describedby={`${id}-help`}
          autoComplete="off"
          enterKeyHint="send"
          className="h-12 min-w-0 flex-1 rounded-control border border-rule bg-screen px-3"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            // On an Indian language keyboard, Enter can also end the word that is being composed.
            if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
          }}
        />
        <button type="submit" aria-disabled={off} className="h-12 shrink-0 rounded-control bg-ink px-5 text-ground aria-disabled:cursor-default aria-disabled:bg-muted">
          Send
        </button>
      </div>
      <p id={`${id}-help`} role="status" className="text-small mt-1 min-h-5 text-muted">
        {problem !== null ? <span className="text-leather">{problem}</span> : left < WARN_FROM ? room(left) : "An AI checks messages before they are sent."}
      </p>
    </form>
  );
}

function room(left: number): string {
  const count = Math.abs(left);
  return `${String(count)} character${count === 1 ? "" : "s"} ${left < 0 ? "too many" : "left"}`;
}

function Messages({ chat: { messages, status }, balls, onReload }: Pick<ChatPanelProps, "chat" | "balls" | "onReload">) {
  if (messages.length === 0 && status !== "ready") {
    return status === "loading" ? (
      <p className="mt-4 text-muted">Loading the chat.</p>
    ) : (
      <p className="mt-4">
        The chat did not load.{" "}
        <button type="button" className="h-11 underline underline-offset-4" onClick={onReload}>
          Try again
        </button>
      </p>
    );
  }
  if (messages.length === 0) return <p className="mt-4 text-muted">No messages in this match yet. Say who you are backing.</p>;
  const rows = messages.map((message) => ({ message, when: whenSent(message, balls) }));
  return (
    <ol className="mt-3">
      {rows.map(({ message: { id, name, text }, when }, i) => (
        <Fragment key={id}>
          {when.part !== "now" && when.part !== rows[i - 1]?.when.part && <li className="text-small mt-4 border-t border-rule pt-3 text-muted">{when.part}</li>}
          <li className="flex gap-3 py-1.5">
            {/* The same margin as in the balls, so a message can be matched with what the fan had just seen. */}
            <span className="text-small w-9 shrink-0 pt-0.5 text-muted">{when.ball}</span>
            <p className="min-w-0 text-pretty wrap-anywhere">
              <bdi className="font-[650]">{name}</bdi> <bdi>{text}</bdi>
            </p>
          </li>
        </Fragment>
      ))}
    </ol>
  );
}
