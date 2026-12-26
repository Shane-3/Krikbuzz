import { describeBall, surname, type BallMessage } from "@krikbuzz/shared";

/**
 * The lines said about a ball when no AI writes one (M6.1). They were written with an AI before release,
 * for Shane to review. Rules for a new line, most of them checked by the tests:
 * - Only what the ball itself says. The row above it already gives the facts, so a line adds the feeling.
 * - No numbers and no names but the slots {batter}, {bowler}, {out}, {fielder} and {zone}.
 * - No contractions, no he or she, and short enough for two lines on a phone.
 */
export const BANK = {
  defend: [
    "Solid in defence.",
    "{bowler} gives nothing away.",
    "Dead bat from {batter}.",
    "Straight back down the pitch.",
    "Watched all the way onto the bat.",
    "{batter} is happy to wait.",
    "Nothing there to hit.",
    "Good ball, good answer.",
    "Killed at the feet.",
    "{bowler} wins that small battle.",
    "Patience from {batter}.",
    "Tight from {bowler}.",
    "No room to swing the arms.",
    "Smothered.",
    "{batter} gets well forward to that.",
    "Another quiet ball from {bowler}.",
    "That deserved respect, and got it.",
    "Soft hands, and it drops down dead.",
    "The bowler looks pleased with that.",
    "{batter} cannot get it away.",
    "Pressure builds, ball by ball.",
    "Right under the eyes.",
    "Blocked, and on we go.",
  ],
  leave: [
    "{batter} wants no part of that.",
    "Good judgement outside off stump.",
    "Through to the keeper.",
    "Bat out of the way in time.",
    "{bowler} was asking the question there.",
    "Let go, with a long look at it.",
    "Not worth the risk.",
    "{batter} lifts the bat and lets it pass.",
    "Tempting, but no.",
    "The keeper gathers, chest high.",
    "{bowler} would have liked a shot at that.",
    "Seen early and left alone.",
    "Close enough to make you think.",
  ],
  single: [
    "Strike rotated.",
    "Easy running for {batter}.",
    "Tapped away and they jog through.",
    "Good call, good run.",
    "Into the gap at {zone}.",
    "That keeps the board moving.",
    "{batter} takes what is on offer.",
    "Played with soft hands.",
    "Quick between the wickets.",
    "Nicely placed by {batter}.",
    "Sensible cricket.",
    "{bowler} will not mind that too much.",
    "Worked away without any fuss.",
    "Just wide enough of the fielder.",
    "No risk in that at all.",
    "They were off as soon as it was hit.",
    "{batter} gets to the other end.",
    "The gap at {zone} was there all along.",
    "Off the face of the bat, and away.",
    "Busy cricket from {batter}.",
    "A push and a run.",
  ],
  two: [
    "Hard running, and they are back in time.",
    "{batter} always wanted to come back.",
    "Good legs on this pair.",
    "Placed well enough at {zone} to turn around.",
    "They push the fielder at {zone} and win.",
    "Sharp turn, and home.",
    "Well run by both of them.",
    "The throw comes in, but they are safe.",
    "{bowler} watches them come back again.",
    "Into the open space at {zone}.",
    "Never in doubt after it beat the infield.",
  ],
  three: [
    "Hauled in just short of the rope.",
    "They run and run, and get back.",
    "Brilliant running, legs burning.",
    "So close to the rope at {zone}.",
    "The chase saves a run, but only just.",
    "{batter} has earned a breather.",
  ],
  four_drive: [
    "What a way to use a full ball.",
    "Leaned into, and gone.",
    "Straight out of the coaching book.",
    "{batter} holds the pose, and why not.",
    "Timed, not hit.",
    "{bowler} went too full and paid for it.",
    "Along the ground all the way to the rope.",
    "Lovely sound off the bat.",
    "No need to run for those.",
    "High elbow, clean hit, no chance to stop it.",
    "The fielder can only fetch it.",
  ],
  four_pull: [
    "Short, and {batter} was waiting for it.",
    "Swivelled and swatted away.",
    "Up on the toes and dismissed to the rope.",
    "{bowler} dropped it short. Not a good idea.",
    "That was hit with real anger.",
    "Picked up early and put away.",
    "{batter} was in position before it arrived.",
    "The rope never looked far away.",
    "Rolled the wrists and kept it down.",
  ],
  four_cut: [
    "Too much width, and it is punished.",
    "{batter} threw the hands at that.",
    "Crashed away off the back foot.",
    "Give {batter} room and this is what happens.",
    "That raced away.",
    "Hit late, hit hard.",
    "{bowler} knew it as soon as it left the hand.",
  ],
  four_sweep: [
    "Down on a knee and beautifully done.",
    "{batter} picked the length in a flash.",
    "Swept hard and swept fine.",
    "That spoils a good plan from {bowler}.",
    "Cheeky, and it worked.",
  ],
  four_loft: [
    "Up and over the infield.",
    "Brave, and safe.",
    "{batter} backed the shot all the way.",
    "In the air for a while, but nobody near it.",
    "Lands inside the rope and skips over it.",
    "{bowler} looked up and saw it drop safely.",
    "Chipped with just enough on it.",
  ],
  six: [
    "That is a very big hit.",
    "{batter} got all of that.",
    "Up, up and out of here.",
    "Clean as a whistle.",
    "{bowler} can only turn and watch.",
    "Into the stands beyond {zone}.",
    "The fielder at {zone} did not bother to move.",
    "Hit with a full swing and no regret.",
    "Somebody in the crowd has a souvenir.",
    "{batter} knew it straight off the bat.",
    "Miles over the rope.",
    "That will hurt {bowler}.",
    "Pure timing from {batter}.",
    "High into the night sky, and gone.",
    "Right out of the middle.",
    "No holding back from {batter}.",
    "It just kept going.",
  ],
  bowled: [
    "Timber! {bowler} is thrilled.",
    "Through the gate and into the stumps.",
    "{out} hears the sound nobody wants to hear.",
    "Beaten, and the stumps are a mess.",
    "What a ball from {bowler}.",
    "{out} looks back, and has to go.",
    "Straight through the defence.",
    "That will be on the highlights for {bowler}.",
    "Missed it, and paid the full price.",
  ],
  caught_slip: [
    "Thin edge, safe hands.",
    "{bowler} found the edge at last.",
    "Sharp work from {fielder}.",
    "{out} had to play, and nicked it.",
    "Just enough on it to take the edge.",
    "{fielder} never looked like dropping it.",
  ],
  caught_deep: [
    "High in the air, and {fielder} waits under it.",
    "{out} went for glory and found {fielder}.",
    "Not enough on it to clear the rope.",
    "{fielder} judges it perfectly at {zone}.",
    "{bowler} set the trap at {zone} and it worked.",
    "All the hard work by {bowler} pays off.",
    "{out} hangs the head. That was there to be hit.",
    "Held at {zone}, and the bowler roars.",
  ],
  caught_point: [
    "Hit hard, straight to {fielder}.",
    "Not kept down, and {fielder} holds on.",
    "{out} picked out the only fielder there.",
    "Snapped up by {fielder}.",
    "Width on offer, but {out} could not cash in.",
  ],
  caught_bowled: [
    "{bowler} does it all alone.",
    "Straight back, and {bowler} clings on.",
    "What reflexes from {bowler}.",
    "{out} hit it back too early.",
  ],
  lbw: [
    "Up goes the finger.",
    "Dead in front.",
    "{out} knew it. Trapped on the crease.",
    "Loud appeal, quick decision.",
    "Missed it, and it was hitting the stumps.",
    "{bowler} was celebrating before the finger went up.",
    "Plumb, as they say.",
  ],
  run_out: [
    "A mix-up, and {out} pays for it.",
    "Brilliant work from {fielder}.",
    "{out} is short of the crease.",
    "There was never a run there.",
    "{fielder} was quick, and {out} was not.",
    "Yes, no, sorry. And {out} has to go.",
    "A gift for the fielding side.",
    "{out} dives, but it is too late.",
  ],
  stumped: [
    "Lightning hands from {fielder}.",
    "{out} came down the pitch and missed.",
    "Down the track, and nobody home.",
    "{bowler} saw {out} coming.",
    "{fielder} had the bails off in a flash.",
  ],
  wide: [
    "{bowler} loses the line.",
    "The arms go out from the umpire.",
    "Too far for {batter} to reach.",
    "A free run, and another ball to come.",
    "{bowler} shakes the head at that.",
    "Radar off for a moment.",
    "Down the wrong line.",
    "{batter} just lets it go by.",
    "Trying too hard, perhaps.",
  ],
  wide_run: [
    "The keeper fumbles, and they steal a bonus.",
    "Wide, and untidy behind the stumps.",
    "They sneak an extra run on top.",
  ],
  wide_four: [
    "Past everybody and away to the rope.",
    "The keeper had no hope of stopping that.",
    "An expensive mistake from {bowler}.",
  ],
  no_ball: [
    "{bowler} oversteps.",
    "Over the line, and the siren goes.",
    "Costly from {bowler}.",
    "A big foot over the line.",
  ],
  no_ball_hit: [
    "Over the line, and hit as well.",
    "{bowler} pays for it in more ways than expected.",
    "{batter} makes the mistake hurt.",
    "Overstepped, and {batter} cashes in.",
  ],
  no_ball_byes: [
    "Overstepped, and they run as well.",
    "Untidy all round.",
    "No bat on it, but they run anyway.",
  ],
  bye: [
    "Past the bat and past the keeper.",
    "They sneak through while the keeper chases.",
    "Nobody got a hand on it.",
    "Alert running behind the stumps.",
  ],
  bye_four: [
    "Beats everyone, all the way to the rope.",
    "The keeper dives, and it is gone.",
    "Nothing {bowler} could do about that.",
  ],
  leg_bye: [
    "Off the pad and they are away.",
    "Deflected towards {zone}.",
    "No bat on that, but they will take it.",
    "Runs without the bat.",
    "{bowler} wanted more from that.",
    "It rolls off the pad into space.",
  ],
} as const satisfies Record<string, readonly string[]>;
export type Kind = keyof typeof BANK;

export interface Line {
  text: string;
  source: "bank" | "template";
}

/** The ball itself picks its line, so both instances would say the same, and a line returns only after a full turn of its list. */
export function bankLine(ball: BallMessage): Line {
  const lines: readonly string[] = BANK[kindOf(ball)];
  const text = fill(lines[ball.seq % lines.length] ?? "", ball);
  return text === null ? { text: describeBall(ball), source: "template" } : { text, source: "bank" };
}

export function kindOf({ wicket, extraType, byeType, runs, bowler, shot, zone }: BallMessage): Kind {
  if (wicket?.kind === "caught") {
    if (wicket.fielder === bowler) return "caught_bowled";
    return zone === "slip" ? "caught_slip" : zone === "point" ? "caught_point" : "caught_deep";
  }
  if (wicket !== null) return wicket.kind;
  if (extraType === "wide") return runs.extras === 1 ? "wide" : runs.extras < 5 ? "wide_run" : "wide_four";
  if (extraType === "no_ball") return byeType !== null ? "no_ball_byes" : runs.bat > 0 ? "no_ball_hit" : "no_ball";
  if (extraType === "bye") return runs.extras < 4 ? "bye" : "bye_four";
  if (extraType === "leg_bye") return "leg_bye";
  if (runs.bat === 6) return "six";
  if (runs.bat >= 4) return shot === "pull" || shot === "cut" || shot === "sweep" || shot === "loft" ? `four_${shot}` : "four_drive";
  if (runs.bat === 0) return shot === "leave" ? "leave" : "defend";
  return runs.bat === 1 ? "single" : runs.bat === 2 ? "two" : "three";
}

/** Null if the ball has nothing for one of the slots. */
function fill(line: string, { batter, bowler, zone, wicket }: BallMessage): string | null {
  const slots: Record<string, string | null> = {
    batter: surname(batter),
    bowler: surname(bowler),
    zone,
    out: wicket === null ? null : surname(wicket.playerOut),
    fielder: wicket?.fielder == null ? null : surname(wicket.fielder),
  };
  const names = [...line.matchAll(/\{(\w+)\}/g)].map(([, name = ""]) => name);
  if (names.some((name) => slots[name] == null)) return null;
  return names.reduce((text, name) => text.replace(`{${name}}`, slots[name] ?? ""), line);
}
