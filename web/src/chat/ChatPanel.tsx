import type { BallMessage } from "@krikbuzz/shared";
import { Fragment, useState } from "react";
import { TextBox } from "../TextBox.js";
import { whenSent, type ChatState } from "./chat.js";

/** The limit of the API. */
const MAX_CHARACTERS = 280;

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
  const [text, setText] = useState("");

  async function send(): Promise<void> {
    // A refused message stays in the box, to be edited.
    if (await onSend(text)) setText("");
  }

  return (
    <TextBox label="Your message" button="Send" text={text} max={MAX_CHARACTERS} busy={sending || waitS > 0} problem={problem} onText={setText} onSend={() => void send()}>
      An AI checks messages before they are sent.
    </TextBox>
  );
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
