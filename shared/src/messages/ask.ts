/** A question of the same match that was answered before, so that the next one can add to it. */
export interface Exchange {
  question: string;
  answer: string;
}

/** How many of them a request can carry, newest first, and how many characters of each answer. */
export const EARLIER = { max: 5, answer: 500 } as const;

/** POST /api/matches/:id/ask. */
export interface Answer {
  answer: string;
  /** The balls it was worked out from, to be read after "From", or null if the question was refused. */
  from: string | null;
}

/** Questions that a page can offer. The server knows each of them without an AI. */
export const OFFERED = {
  topScorer: "Who has the most runs?",
  topBowler: "Who has the most wickets?",
  needed: "How many runs are needed to win?",
  partnership: "What is the partnership now?",
  lastOver: "What happened in the last over?",
  batter: (name: string) => `How is ${name} doing?`,
} as const;
