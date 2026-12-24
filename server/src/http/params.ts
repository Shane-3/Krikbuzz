import { z } from "zod";

export const MatchId = z.string().min(1).max(64);

/** Digits only: Number() alone would also accept "1e3", " 5" and "0x10". Fifteen digits stay a safe integer. */
export const Since = z
  .string()
  .regex(/^\d{1,15}$/)
  .transform(Number);
