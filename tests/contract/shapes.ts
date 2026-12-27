/**
 * The contract of docs/REQUIREMENTS.md section 1, written out by hand. It does not use the types of the app,
 * because a renamed field would then be renamed here too. strictObject also refuses a field that is not in the document.
 */
import { z } from "zod";

const Count = z.int().min(0);
const Innings = z.union([z.literal(1), z.literal(2)]);
const Over = z.int().min(0).max(19);
const Bucket = z.enum(["0-5", "6-10", "11+"]);
const Time = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
const text = z.string().min(1);

export const Failure = z.strictObject({ error: z.strictObject({ code: text, message: text }) });

export const Ball = z
  .strictObject({
    type: z.literal("ball"), seq: z.int().min(1), matchId: text, round: z.int().min(1),
    innings: Innings, over: Over, ball: z.int().min(1), legal: z.boolean(),
    batter: text, nonStriker: text, bowler: text,
    runs: z.strictObject({ bat: Count.max(6), extras: Count, total: Count }),
    extraType: z.enum(["wide", "no_ball", "bye", "leg_bye"]).nullable(),
    byeType: z.enum(["bye", "leg_bye"]).nullable(),
    wicket: z.strictObject({ kind: z.enum(["bowled", "caught", "lbw", "run_out", "stumped"]), playerOut: text, fielder: text.nullable() }).nullable(),
    shot: text.nullable(), zone: text.nullable(),
    score: z.strictObject({ runs: Count, wickets: Count.max(10), overs: z.string().regex(/^\d{1,2}\.[0-5]$/), runRate: z.number().min(0), target: z.int().min(1).nullable() }),
    ts: Time,
  })
  .refine(({ runs }) => runs.total === runs.bat + runs.extras, "total is not bat + extras")
  .refine(({ legal, extraType }) => legal === (extraType !== "wide" && extraType !== "no_ball"), "legal does not fit extraType")
  .refine(({ innings, score }) => (innings === 2) === (score.target !== null), "only the second innings has a target");

export const Match = z.strictObject({ id: text, home: text, away: text, status: text, round: z.int().min(1), lastSeq: Count });
export const Matches = z.strictObject({ matches: z.array(Match) });
export const Snapshot = z.strictObject({ match: Match, lastResult: text.nullable(), balls: z.array(Ball) });
export const Balls = z.strictObject({ balls: z.array(Ball), truncated: z.literal(true).optional() });
export const BowledBalls = z.strictObject({ balls: z.array(Ball) });

const Overs = z.string().regex(/^\d{1,2}\.[0-5]$/);
const Dismissal = z.strictObject({ kind: z.enum(["bowled", "caught", "lbw", "run_out", "stumped"]), bowler: text.nullable(), fielder: text.nullable() });
const InningsCard = z
  .strictObject({
    team: text, runs: Count, wickets: Count.max(10), overs: Overs, runRate: z.number().min(0), target: z.int().min(1).nullable(),
    batters: z.array(z.strictObject({ name: text, runs: Count, balls: Count, fours: Count, sixes: Count, out: Dismissal.nullable() })).max(11),
    extras: z.strictObject({ total: Count, wides: Count, noBalls: Count, byes: Count, legByes: Count }),
    fallOfWickets: z.array(z.strictObject({ batter: text, runs: Count, wickets: z.int().min(1), overs: Overs })),
    bowlers: z.array(z.strictObject({ name: text, overs: Overs, runs: Count, wickets: Count, economy: z.number().min(0) })),
  })
  .refine(({ runs, batters, extras }) => runs === batters.reduce((sum, batter) => sum + batter.runs, extras.total), "the batters and the extras do not add up to the score")
  .refine(({ wickets, fallOfWickets }) => wickets === fallOfWickets.length, "not every wicket is in fallOfWickets");
const Scorecard = z.strictObject({ round: z.int().min(1), innings: z.array(InningsCard).min(1).max(2), result: text.nullable() });
export const Scorecards = z.strictObject({ scorecard: Scorecard, last: Scorecard.nullable() });

const User = z.strictObject({ id: z.uuid(), email: z.email(), name: text, role: z.enum(["fan", "admin"]) });
export const SignedIn = z.strictObject({ token: z.jwt(), user: User });
export const Me = z.strictObject({ user: User });

const Prediction = z.strictObject({ id: z.int(), matchId: text, round: z.int(), innings: Innings, over: Over, bucket: Bucket, status: z.enum(["open", "scored", "void"]), points: z.union([z.literal(0), z.literal(3), z.literal(10)]) });
export const Predicted = z.strictObject({ prediction: Prediction });
export const Predictions = z.strictObject({ predictions: z.array(Prediction) });

const Entry = z.strictObject({ rank: z.int().min(1), userId: z.uuid(), name: text, points: Count, predictions: z.int().min(1) });
export const Leaderboard = z.strictObject({ leaderboard: z.array(Entry).max(100) });

const ChatMessage = z.strictObject({ type: z.literal("chat"), id: z.int(), matchId: text, userId: z.uuid(), name: text, text, ts: Time });
export const Said = z.strictObject({ message: ChatMessage });
export const Chat = z.strictObject({ messages: z.array(ChatMessage).max(50) });

const Commentary = z.strictObject({ type: z.literal("commentary"), matchId: text, ballSeq: z.int(), text, source: z.enum(["live", "bank", "template"]) });
export const CommentaryList = z.strictObject({ commentary: z.array(Commentary) });
const Summary = z.strictObject({ type: z.literal("summary"), matchId: text, ballSeq: z.int().min(1), round: z.int().min(1), innings: Innings, summary: text, highlights: z.tuple([text, text, text]), source: z.enum(["live", "template"]) });
export const Summaries = z.strictObject({ summaries: z.array(Summary).max(4) });
export const PushKey = z.strictObject({ key: z.string().regex(/^[\w-]{87}$/) });
export const Pushed = z.strictObject({ round: z.int().min(1).nullable(), seconds: z.int().min(0) });
export const Wicket = z.strictObject({ wicket: z.strictObject({ text, score: text }).nullable() });
export const Answer = z.strictObject({ answer: text, from: text.nullable() });

/** Everything the WebSocket may send. Only a ball has `seq`, which strictObject makes sure of. */
export const Message = z.discriminatedUnion("type", [
  Ball,
  ChatMessage,
  Commentary,
  Summary,
  z.strictObject({ type: z.literal("hello"), matchId: text, ballSeq: Count }),
  z.strictObject({ type: z.literal("reset"), matchId: text }),
  z.strictObject({ type: z.literal("leaderboard"), matchId: text, ballSeq: z.int(), leaderboard: z.array(Entry) }),
  z.strictObject({ type: z.literal("prediction_result"), matchId: text, ballSeq: z.int(), round: z.int(), innings: Innings, over: Over, runs: Count, bucket: Bucket }),
  z.strictObject({ type: z.literal("round_end"), matchId: text, ballSeq: z.int(), round: z.int().min(1), result: text }),
]);
