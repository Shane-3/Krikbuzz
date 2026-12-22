# Skills and tools

Which skill to use, when, and which ones to leave out. A skill gives advice; this project makes the decisions.

**If two disagree:** REQUIREMENTS.md, then DESIGN.md or ARCHITECTURE.md, then CLAUDE.md, then the skill.

Loading several design skills together pulls the page in different directions, so each one below has a single job.

## Use

| Skill | Its one job here | When |
|---|---|---|
| **superpowers** | Test-driven development, systematic debugging, and checking before claiming something is done | All week, mainly the engine, replay and locking |
| **frontend-design** | Direction and quality of new interface work. It shaped DESIGN.md | Building each panel |
| **shadcn MCP** | Accessible behaviour for tabs, sheet, dialog and radio group | When a panel needs one; always restyle |
| **vercel-react-best-practices** | Fewer re-renders and a smaller bundle. Use the `rerender-`, `rendering-`, `bundle-` and `client-` rules; skip the Next.js ones | After the live screen works |
| **avoid-ai-design** | A scan for generic patterns. Use detect mode, so it reports and does not rewrite | End of Friday and Saturday |
| **ui-ux-pro-max** | Looking up accessibility and interaction rules with `--domain ux` only | When a specific question comes up |
| **webapp-testing** | Playwright checks on real screens | Saturday |

## Added to your list

`webapp-testing`, from the same Anthropic repository as `frontend-design`. Nothing on the list covered checking the finished screens.

## Leave out

| Skill | Why |
|---|---|
| **Taste Skill** | Good, but it overlaps with `frontend-design` and `avoid-ai-design`, and much of it is about landing pages. It also installs a hook that runs a script whenever Claude stops |
| **GSAP** | Strong for timelines and scroll effects. This product has three small movements |
| **motion-framer** | The `motion` library is used for feed insertion only; its own documentation is enough |
| **21st dev magic MCP** | Produces ready-made components, which is the look we are avoiding |
| **convex-create components** | For the Convex backend. We use PostgreSQL |
| **vercel-react-native-skills** | For native apps. This is a web app |

About `ui-ux-pro-max`: asked for a full design system for a live sports dashboard, it proposed a full-width hero with a call to action, in red on pink. That is a marketing page, so its design system output is not used. Its answers on specific rules were useful, and two are in DESIGN.md: whole-sentence announcements for screen readers, and Enter during word composition.

## Install

Run from the project folder. Names were checked against the repositories on 22 December 2026.

```bash
npx skills add anthropics/skills --skill frontend-design
npx skills add anthropics/skills --skill webapp-testing
npx skills add vercel-labs/agent-skills --skill vercel-react-best-practices
npx skills add funboy322/avoid-ai-design --skill avoid-ai-design
npx skills add nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max
npx shadcn@latest mcp init --client claude
```

Inside Claude Code:

```
/plugin install superpowers@claude-plugins-official
```

Skills and plugins can run scripts on your computer. `superpowers` adds a hook at the start of each session. Read a skill before installing it, and do not let one update itself during the final weekend.

## Checks to run

```bash
# design tokens, broken references and contrast
npx @google/design.md lint docs/DESIGN.md

# generic design patterns; use the folder where the skill was installed
node .claude/skills/avoid-ai-design/scripts/detect.mjs web/src
```

A clean scan is not proof of a good design. Look at the real screen on a real phone.

## By day

| Day | Skills |
|---|---|
| Wed, Thu | superpowers |
| Fri | frontend-design, shadcn MCP, superpowers; then avoid-ai-design |
| Sat | vercel-react-best-practices, ui-ux-pro-max, webapp-testing, avoid-ai-design |
| Sun | superpowers: verification before completion |
