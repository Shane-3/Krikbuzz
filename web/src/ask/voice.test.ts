import { beforeEach, describe, expect, it, vi } from "vitest";
import { createVoice, type Recognition } from "./voice.js";

/** Stands in for the speech service of the browser. */
class FakeRecognition implements Recognition {
  lang = "";
  interimResults = false;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
  hears(isFinal: boolean, ...texts: string[]) {
    this.onresult?.({ results: texts.map((transcript) => Object.assign([{ transcript }], { isFinal })) });
  }
}

let made: FakeRecognition[];
const onText = vi.fn();
const onQuestion = vi.fn();
const Made = function () {
  const one = new FakeRecognition();
  made.push(one);
  return one;
} as unknown as new () => Recognition;
const latest = () => made.at(-1) ?? new FakeRecognition();

beforeEach(() => {
  made = [];
  vi.clearAllMocks();
});

describe("asking by voice (B2)", () => {
  it("writes the words into the box while they are spoken, and asks once at the end", () => {
    const voice = createVoice(Made, { onText, onQuestion });
    voice.toggle();
    expect([voice.get().listening, latest().lang, latest().interimResults]).toEqual([true, "en-IN", true]);
    latest().hears(false, "who has");
    latest().hears(true, "who has", " the most runs ");
    expect(onText.mock.calls).toEqual([["who has"], ["who has the most runs"]]);
    expect(onQuestion).not.toHaveBeenCalled();
    latest().onend?.();
    expect(onQuestion.mock.calls).toEqual([["who has the most runs"]]);
    expect(voice.get()).toEqual({ listening: false, problem: null });
  });

  it("stops at a second tap, and keeps what was heard so far", () => {
    const voice = createVoice(Made, { onText, onQuestion });
    voice.toggle();
    voice.toggle();
    expect([made.length, latest().stop.mock.calls.length]).toEqual([1, 1]);
    latest().hears(true, "last over");
    latest().onend?.();
    expect(onQuestion).toHaveBeenCalledWith("last over");
  });

  it("does not ask half a question", () => {
    const voice = createVoice(Made, { onText, onQuestion });
    voice.toggle();
    latest().hears(false, "who has");
    latest().onend?.();
    expect([onQuestion.mock.calls.length, voice.get().listening]).toEqual([0, false]);
  });

  it.each([
    ["not-allowed", "The microphone is off for this page. Allow it in your browser, or type the question."],
    ["no-speech", "Nothing was heard. Try again, or type the question."],
    ["network", "Voice does not work at the moment. Type the question."],
    ["aborted", null],
  ])("says what to do after %s", (error, problem) => {
    const voice = createVoice(Made, { onText, onQuestion });
    voice.toggle();
    latest().onerror?.({ error });
    latest().onend?.();
    expect(voice.get()).toEqual({ listening: false, problem });
    voice.toggle();
    expect(voice.get()).toEqual({ listening: true, problem: null });
  });

  it("cuts a question at the 200 characters the API takes", () => {
    const voice = createVoice(Made, { onText, onQuestion });
    voice.toggle();
    latest().hears(true, "a".repeat(250));
    latest().onend?.();
    expect(onQuestion).toHaveBeenCalledWith("a".repeat(200));
  });

  it("lets go of the microphone when the panel closes, and asks nothing then", () => {
    const voice = createVoice(Made, { onText, onQuestion });
    voice.toggle();
    latest().hears(true, "last over");
    voice.close();
    expect(latest().abort).toHaveBeenCalled();
    latest().onend?.();
    expect(onQuestion).not.toHaveBeenCalled();
  });

  it("says so if the browser refuses to start", () => {
    const Refuses = function () {
      return Object.assign(new FakeRecognition(), {
        start: () => {
          throw new Error("InvalidStateError");
        },
      });
    } as unknown as new () => Recognition;
    const voice = createVoice(Refuses, { onText, onQuestion });
    voice.toggle();
    expect(voice.get()).toEqual({ listening: false, problem: "Voice does not work at the moment. Type the question." });
  });
});
