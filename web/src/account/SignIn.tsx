import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../api.js";
import type { Session } from "./session.js";

type How = "login" | "signup";

const WORDS = {
  login: { title: "Sign in", send: "Sign in", sending: "Signing in", other: "New here? Create an account" },
  signup: { title: "Create an account", send: "Create account", sending: "Creating account", other: "I have an account" },
} as const;

interface SignInProps {
  start: How;
  session: Session;
  /** What the fan was doing, such as the pick that waits. */
  children?: ReactNode;
  onDone: () => void;
  onClose: () => void;
}

/** The one sheet of the app. The browser's own <dialog> keeps the focus inside, closes on Escape and gives the focus back. */
export function SignIn({ start, session, children, onDone, onClose }: SignInProps) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [how, setHow] = useState<How>(start);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const words = WORDS[how];

  // A layout effect, because it is undone while the sheet is still on the page. Only then does close() give the focus back.
  useLayoutEffect(() => {
    const dialog = sheet.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  async function send(form: FormData): Promise<void> {
    const read = (field: string) => {
      const value = form.get(field);
      return typeof value === "string" ? value : "";
    };
    const [email, password] = [read("email"), read("password")];
    setSending(true);
    setProblem(null);
    try {
      await session.enter(how, how === "login" ? { email, password } : { email, password, name: read("name") });
      onDone();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "This did not work. Try again.");
      setSending(false);
    }
  }

  return (
    <dialog
      ref={sheet}
      aria-labelledby="sheet-title"
      className="mt-auto max-h-dvh w-full max-w-none overflow-y-auto bg-ground text-ink shadow-sheet backdrop:bg-ink/40 sm:m-auto sm:w-[26rem] sm:rounded-control"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // The content fills the sheet, so a press on the dialog itself is a press beside it.
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="px-4 pt-4 pb-6 sm:px-6"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!sending) void send(new FormData(event.currentTarget));
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="sheet-title" className="text-figure pt-2 font-stretch-[85%]">
            {words.title}
          </h2>
          <button type="button" className="-mr-3 h-12 px-3" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
        {how === "signup" && <Field name="name" label="Name in chat and on the points table" autoComplete="nickname" />}
        <Field name="email" label="Email" type="email" autoComplete="username" />
        <Password isNew={how === "signup"} />
        {/* Always here, because a region added together with its text is often not read out. */}
        <p role="alert" className="mt-3 min-h-6 text-leather">
          {problem}
        </p>
        <button type="submit" aria-disabled={sending} className="mt-1 h-12 w-full rounded-control bg-ink text-ground aria-disabled:bg-muted">
          {sending ? words.sending : words.send}
        </button>
        <button
          type="button"
          className="mt-2 h-12 w-full underline underline-offset-4"
          onClick={() => {
            setHow(how === "login" ? "signup" : "login");
            setProblem(null);
          }}
        >
          {words.other}
        </button>
      </form>
    </dialog>
  );
}

const INPUT = "h-12 w-full rounded-control border border-rule bg-screen px-3";

function Field({ name, label, ...input }: { name: string; label: string; type?: string; autoComplete: string }) {
  return (
    <label className="mt-4 block">
      {label}
      <input name={name} className={`mt-1 ${INPUT}`} {...input} />
    </label>
  );
}

function Password({ isNew }: { isNew: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="mt-4">
      <div className="flex justify-between">
        <label htmlFor="password">Password{isNew ? ", at least 8 characters" : ""}</label>
        <button
          type="button"
          className="-my-3 -mr-3 h-12 px-3"
          onClick={() => {
            setShown(!shown);
          }}
        >
          {shown ? "Hide" : "Show"}
          <span className="sr-only"> password</span>
        </button>
      </div>
      <input id="password" name="password" type={shown ? "text" : "password"} autoComplete={isNew ? "new-password" : "current-password"} className={`mt-1 ${INPUT}`} />
    </div>
  );
}
