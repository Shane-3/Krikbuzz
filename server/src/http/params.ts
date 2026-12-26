import { z } from "zod";

/** What a fan types into a box: one line of 1 to `max` characters. `what` completes "Write ...", such as "a message". */
export const fanText = (what: string, max: number) =>
  z
    .string(`Write ${what}.`)
    // New lines become spaces, because it is shown on one row.
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        // A letter, number, sign or emoji. Without one, the row would look empty.
        .regex(/[\p{L}\p{N}\p{P}\p{S}]/u, `Write ${what}.`)
        // Code points, as PostgreSQL counts them. `length` would count one emoji as two.
        .refine((text) => Array.from(text).length <= max, `Write at most ${String(max)} characters.`)
        .regex(/^\P{Cc}*$/u, "The text has a character that cannot be used."),
    );

export const MatchId = z.string().min(1).max(64);

/** Digits only: Number() alone would also accept "1e3", " 5" and "0x10". Fifteen digits stay a safe integer. */
export const Since = z
  .string()
  .regex(/^\d{1,15}$/)
  .transform(Number);
