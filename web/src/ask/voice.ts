import { createStore, type Store } from "../store.js";

/** The limit of the API. */
export const MAX_CHARACTERS = 200;

/** What this page uses of the SpeechRecognition of a browser. TypeScript has no type for it, because it is not yet a standard. */
export interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type RecognitionMaker = new () => Recognition;

/** Null where the browser cannot turn speech into text. The button is then not there (B2). */
export function recognitionOf(browser: object): RecognitionMaker | null {
  const { SpeechRecognition, webkitSpeechRecognition } = browser as Partial<Record<"SpeechRecognition" | "webkitSpeechRecognition", RecognitionMaker>>;
  return SpeechRecognition ?? webkitSpeechRecognition ?? null;
}

export interface VoiceState {
  listening: boolean;
  /** What went wrong, in words for the fan. */
  problem: string | null;
}

export interface Voice extends Store<VoiceState> {
  /** Starts listening, or stops and takes what was heard. */
  toggle: () => void;
  close: () => void;
}

const BROKEN = "Voice does not work at the moment. Type the question.";
const PROBLEMS: Record<string, string | null> = {
  aborted: null,
  "not-allowed": "The microphone is off for this page. Allow it in your browser, or type the question.",
  "service-not-allowed": "The microphone is off for this page. Allow it in your browser, or type the question.",
  "no-speech": "Nothing was heard. Try again, or type the question.",
};

interface VoiceOptions {
  /** With every word that is heard. */
  onText: (text: string) => void;
  /** Once, with the whole question. */
  onQuestion: (question: string) => void;
}

export function createVoice(Maker: RecognitionMaker, { onText, onQuestion }: VoiceOptions): Voice {
  const store = createStore<VoiceState>({ listening: false, problem: null });
  let current: Recognition | null = null;

  function start(): void {
    const recognition = new Maker();
    let question = "";
    // Indian English knows the names, and the way most of these fans speak.
    recognition.lang = "en-IN";
    recognition.interimResults = true;
    recognition.onresult = ({ results }) => {
      const parts = Array.from(results);
      const text = parts.map((part) => part[0]?.transcript ?? "").join("").replace(/\s+/g, " ").trim().slice(0, MAX_CHARACTERS);
      onText(text);
      if (parts.every(({ isFinal }) => isFinal)) question = text;
    };
    recognition.onerror = ({ error }) => {
      store.set({ listening: true, problem: error in PROBLEMS ? (PROBLEMS[error] ?? null) : BROKEN });
    };
    // It comes last in every case, after an error too.
    recognition.onend = () => {
      if (current !== recognition) return;
      current = null;
      store.set({ ...store.get(), listening: false });
      if (question !== "") onQuestion(question);
    };
    try {
      recognition.start();
    } catch {
      store.set({ listening: false, problem: BROKEN });
      return;
    }
    current = recognition;
    store.set({ listening: true, problem: null });
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    toggle() {
      if (current === null) start();
      else current.stop();
    },
    close() {
      const open = current;
      current = null;
      open?.abort();
    },
  };
}
