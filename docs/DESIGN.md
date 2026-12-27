---
version: alpha
name: Krikbuzz Live
description: A live cricket match centre for fans on phones. Clear at arm's length, playful once an over, and calm the rest of the time.
colors:
  primary: "#1A2238"
  ground: "#FFFFFF"
  screen: "#E6EBEA"
  ink: "#1A2238"
  muted: "#55607A"
  rule: "#7C869B"
  marigold: "#F2A516"
  peacock: "#00707A"
  leather: "#B3202C"
typography:
  score:
    fontFamily: Anek Latin Variable
    fontSize: 72px
    fontWeight: 700
    lineHeight: 0.9
  figure:
    fontFamily: Anek Latin Variable
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.1
  heading:
    fontFamily: Anek Latin Variable
    fontSize: 20px
    fontWeight: 650
    lineHeight: 1.25
  body:
    fontFamily: Anek Latin Variable
    fontSize: 16px
    fontWeight: 420
    lineHeight: 1.5
  small:
    fontFamily: Anek Latin Variable
    fontSize: 14px
    fontWeight: 480
    lineHeight: 1.4
rounded:
  none: 0px
  control: 6px
  ball: 999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: 12px
    height: 48px
  bar-home:
    backgroundColor: "{colors.marigold}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  bar-away:
    backgroundColor: "{colors.peacock}"
    textColor: "{colors.ground}"
    rounded: "{rounded.none}"
  ball-wicket:
    backgroundColor: "{colors.leather}"
    textColor: "{colors.ground}"
    rounded: "{rounded.ball}"
    size: 36px
  predict-band:
    backgroundColor: "{colors.screen}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  chat-meta:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.muted}"
    typography: "{typography.small}"
  chart-axis:
    backgroundColor: "{colors.rule}"
    height: 1px
---

# Design

## Overview

The audience is an Indian cricket fan holding a phone in one hand, often outdoors, often on a weak network. The screen has one job every 2.5 seconds: say what just happened.

The look comes from the scorer's table, not from other apps. A scorer works on white paper in blue-black ink, uses a different colour for each side, and marks a wicket in red. Cricket already has its own chart too: runs per over, drawn as bars.

**The signature is the over wall.** That chart is the centre of the screen and the prediction game at once. All the boldness goes here and into the score numerals. Everything else stays quiet.

## Colors

Each colour has one job. If it is not doing that job, it is not on the screen.

| Name | Job | Contrast |
|---|---|---|
| Ground | Page | |
| Screen | Sight-screen grey-green: prediction bands, selected rows, inputs | |
| Ink | Text, primary buttons, keylines around bars | 15.8:1 on ground |
| Muted | Secondary text | 6.3:1 on ground, 5.2:1 on screen |
| Rule | Axis lines and input borders | 3.7:1 on ground |
| Marigold | The home side batting | Ink on it: 7.6:1 |
| Peacock | The away side batting | Ground on it: 5.8:1 |
| Leather | A wicket. Also a failed action. Nothing else | 6.6:1 on ground |

- The side that is batting owns the colour, so the page changes at the innings break. That change means something.
- Marigold on white is only 2.1:1. Marigold is never used for text or thin lines, and every bar has a 1.5 px ink outline.
- Wicket marks sit above a bar on white, never on the bar, because leather on peacock is unreadable.
- Colour is never the only signal: a wicket also says W, and a pick also has an outline and a label.

## Typography

One family: **Anek Latin**, from the Indian foundry Ek Type, under the open font licence. It varies in width (75 to 125) as well as weight, so one file gives a tall narrow score and comfortable reading text. It belongs to a multi-script family, which leaves room for Hindi and Tamil later. Install `@fontsource-variable/anek-latin` and import its width axis file; the Latin file is about 104 KB.

| Role | Size | Weight | Width |
|---|---|---|---|
| Score | 72 px phone, 112 px desktop | 700 | 75 |
| Figure (target, overs, points) | 28 px | 600 | 85 |
| Name of the app | 28 px | 700 | 75 |
| Heading | 20 px | 650 | 100 |
| Body, commentary, chat | 16 px | 420 | 100 |
| Small (times, axis) | 14 px | 480 | 100 |

The name of the app is set in the same tall letters as the score, so the page has one voice at its top and no logo is needed.

All numbers use `font-variant-numeric: tabular-nums`. The default figures have different widths, and a score that shifts sideways every 2.5 seconds is hard to read. Nothing is smaller than 14 px. Labels are in sentence case.

## Layout

Left aligned. No cards: panels are separated by space and, where needed, a change to Screen.

Phone, 390 px:

```
 Krikbuzz Live                     Sign in
 Last match: Falcons won by 3 wickets
 Mariners batting, second innings

 96/3            12.3 overs
                 Need 71 from 45 balls

 R. Vettath   41 (28)      S. Kolhe  2/19 (2.3)
 A. Pereira   12 (9)

 This over   (1) (0) (4) ( ) ( ) ( )

 |            W                  |  11+   |
 |   _     _      _              |--------|
 |  | |   | | _  | |  _          |  6-10  |  <- tap
 | _| | _ | || | | | | | _       |--------|
 || | || || || | | | | || |      |  0-5   |
  1        5         10          Over 14
                        Locks in 3 balls
 Over 13 gave 8. You picked 6-10: 10 points.

 [ Balls ] [ Scorecard ] [ Chat ] [ Points ] [ Ask ]
 12.3  Vettath drives through cover. Four.
 12.2  ...
```

- **The score stays.** On scroll it shrinks to one 56 px line: `MAL 96/3  12.3`.
- **The over wall** has 20 columns on a straight 0 to 20 run scale, 200 px high. The three bands are then about 55, 50 and 95 px tall, so all are easy to tap. An over above 20 runs is cut at the top with its number printed.
- **The next over** is a wide column of about 96 px; other overs share the rest. When the over starts, its own column opens beside the bands, and the pick stays there as an outlined band that the bar grows into. In the last over of the first innings the bands stand after over 20, for over 1 of the other side.
- **One sentence below the wall** gives the last result, or else asks about the next over and gives the rules.
- **Desktop, from 1024 px:** score and wall on the left (7 columns, fixed), with the first five of the points table below them; the tabs on the right (5 columns). From 640 to 1023 px, use the phone order with wider columns.

## Elevation and Depth

Flat. The one shadow belongs to the sheet that opens over the page for sign in, because it really is on top: `0 0 48px` of Ink at 28%. The sheet comes from the bottom edge on a phone and stands in the middle from 640 px.

## Shapes

Bars and bands have square corners. Balls are circles, because they are balls. Buttons and inputs have 6 px corners.

## Motion & Micro-interaction

| Event | Movement |
|---|---|
| Ball arrives | Its circle fills in the over strip, 160 ms. The bar grows by that amount, 200 ms |
| Wicket | The over strip holds a leather outline for 1 second. No shake, no confetti |
| Prediction scored | The points rise from the bar, 300 ms |

Score digits change at once; rolling digits would be out of date before they stopped. Nothing moves on scroll or on page load. With reduced motion, everything changes instantly.

When several balls arrive together after a reconnect, draw the final state once.

## Voice & Content Strategy

Name things as a fan would. Buttons say what happens: "Predict 6-10", "Send", "Ask". Errors say what happened and what to do next. Teams and players are fictional and must not match a real cricketer or franchise.

## Components

**Ball mark**, 36 px in the current over and 28 px in the feed. The content is scorer's notation:

| Delivery | Mark |
|---|---|
| Dot | Outline, `0` |
| 1, 2, 3 | Outline, number |
| 4 | Batting colour fill, `4` |
| 6 | Batting colour fill, heavier ring, `6` |
| Wicket | Leather fill, `W` |
| Wide, no-ball, bye, leg bye | Dashed outline, `wd`, `nb`, `b`, `lb` with runs |
| Byes or leg byes off a no-ball | Dashed outline, `nb`, with `2b` or `2lb` beneath |

**Prediction column** states: open (three bands, "Locks in 3 balls"), picked (chosen band outlined 3 px, "Your pick: 6-10"), locked (narrow, bar growing), scored (`+10`, `+3` or `0` under the bar; on a phone only the latest, because two would touch), not bowled. Signed out, tapping a band opens sign in and then keeps the pick if the over is still open. The sheet shows that pick and how many balls are left before it locks.

**Points table** is the leaderboard, under the name fans know from every tournament. It shows place, fan, overs predicted and points. The row of the fan is in Screen, and is there from any place, however far down.

**Scorecard** comes from the balls on the page, so it moves with the score. The innings in play comes first and the one before it below, then the last match, folded behind its result. How a batter was out stands under the name in plain words, "caught by Pereira off Kamat", because "c Pereira b Kamat" is not read out well. Only runs and wickets are heavy; the other figures are Muted. A square in the colour of the side joins each innings to its wall.

**Commentary** appears under its ball when ready. The row reserves one line from the start, and two on the newest ball, because an AI may write it, so nothing jumps. The facts of the ball come first in Screen ink; the commentary is the quieter second line. A line written by an AI for that ball is followed by a small "AI", and the end of the list says what that means.

**End of an innings** is ruled off between the balls by two lines, as a scorer rules off a page. It has the square of the side that batted, the score with what is needed or who won, and three highlights. It moves down with the balls, and that of the last match stands below the first ball of this one. The highlights alone stay in the scorecard, because its heading has the score already. If an AI worded the highlights, a small line below them says so, and that the numbers are counted from the balls. If it does not load, nothing is missing: the scorecard has the same figures.

**Notify me of wickets for 2 hours** is a switch above the balls: a square box with a tick and one line of text, as high as a thumb needs. It is off until a fan taps it, goes off by itself after that time, and is not there if the browser has no notifications. Turning it on shows a first notification at once, so a fan knows that it works. A line below says when the browser is asked, what to expect, and in Leather why it did not work, such as a device that hides the notifications. "Screen reader says every ball" is the same kind of switch, below the balls.

**Chat** is plain rows: name, then text. No bubbles. A refused message stays in the box with the reason beneath it. The newest message comes first, like the balls, so a message appears right under the box it was written in. In the margin stands the ball it was sent after, such as 12.3: a fan can see what a shout was about. A line marks the first innings and what was said before this match. The box says that an AI checks messages.

**Ask** offers three real questions to tap, in bands of Screen like those of the prediction game. The first is about the over that has just ended, such as "How did Hingne get out?"; the second is about the match, and the third about a player who matters now. They change when an over ends and not with every ball, so none changes under a finger at each ball, and what a fan has asked gives way to something new. An answer stands under its question, newest first, with a "From" line saying which overs it was computed from; a refusal has none. A question can add to the one before it, such as "and Falcons?"; its answer names the player or the side, so a fan sees how it was read. The answers of a match go when the next one starts. The box says that an AI reads the question. Signed out, asking opens sign in, and the question is sent after it. The microphone stands between the box and its button, where the browser can listen. While it listens it is Leather, the words appear in the box as they are heard, and the line below says who hears them. The answer to a spoken question is also read aloud.

**Icons**: only where a word does not fit (send, microphone, close), each with an accessible name.

### States

| State | What the fan sees |
|---|---|
| Loading | The layout with empty ball outlines and axis. No shimmer |
| Reconnecting | Score stays, in Muted, with "Reconnecting. Score as of 12.3" |
| Caught up | "Caught up: 7 balls", shown for 4 seconds |
| Offline | "You are offline. Score from 9:42 PM", with the date if it is from another day. The page also opens like this with no network |
| No scorecard yet | "The first ball is on its way." |
| No chat yet | "No messages in this match yet. Say who you are backing." |
| No predictions yet | "Nobody has scored yet. Pick a band for over 14." |
| Ask refused | "I can only answer from this match: scores, batters, bowlers, partnerships and overs." |
| Ask without the AI | "I can only understand short questions at the moment, such as ..." with two examples |
| Chat blocked | "This was not sent because it reads as abuse. Edit it and try again." |
| Too fast | "You can send again in 6 seconds." |

### Accessibility

- Touch targets are at least 44 px. Focus is a 3 px ink outline with a 2 px gap.
- The prediction bands are one radio group: arrow keys move, Enter confirms.
- One polite status region announces wickets, fours, sixes and over ends in full sentences: "Wicket. Vettath caught for 41. Mariners 96 for 4." A setting below the balls, "Screen reader says every ball", turns on the rest.
- The over wall has a table alternative with over, runs and wickets.
- In chat, Enter does not send while a word is being composed on an Indian language keyboard.

## Do's and Don'ts

- Do let the wall and the score be the only loud things on the page.
- Do test every screen with a real 20-over innings in it, not with three sample balls.
- Do not use a landing page hero. The match is the first screen.
- Do not use gradients, glass, glow, grain or decorative icons.
- Do not put content in matching rounded cards.
- Do not use uppercase labels, labels above headings, or middle dots between facts.
- Do not add a pulsing "live" dot. The match moving every 2.5 seconds is the proof.
- Do not copy the colours, logo or layout of any existing cricket app.
- Do not use cream with terracotta, black with neon, or dark blue pages.

**Checked against the usual defaults.** The first idea was a full block of the batting side's colour behind the score. It was dropped, because a flat coloured opening panel has become a default of its own, and it would compete with the wall. White paper with two working colours is quieter and more specific to scoring.
