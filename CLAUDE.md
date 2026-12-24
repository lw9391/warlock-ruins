# CLAUDE.md

Working rules for agent sessions. The game: [docs/DESIGN.md](docs/DESIGN.md). The look: [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md). The build: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Tasks and progress: [docs/PLAN.md](docs/PLAN.md).

Before a task, read its row in the plan and the sections it names.

## Rules

- **Folder boundaries** (ARCHITECTURE, section 2). `game/` never imports Three.js, the DOM or a clock, and never uses `Math.random`.
- **Spells and objects meet only through elements and reactions.** Never write code for one particular pair of spell and object.
- **Tunable numbers** live in `game/tuning.ts` or in data, never inline.
- **Red** is only for danger, **jade** only for secrets and rewards, complete **carved circles** only for secrets.
- **Every secret** has its three clues and a script that solves it, and no puzzle can be left in a state that cannot be solved.
- **Only assets with a clear free licence**, listed in `public/assets/CREDITS.md` in the same commit.
- TypeScript strict; relative imports carry `.ts`; exact versions of dependencies; install with `npm ci`.

## Done means

1. The task's acceptance criteria are met and shown by a test, output or screenshot.
2. New rules have tests that fail when the rule breaks.
3. `npm run check` passes (from task 0.1 on).
4. For anything visible, you have looked at screenshots yourself.
5. Docs that no longer match are corrected in the same commit.
6. The task is ticked in the plan.

Tasks marked **(owner)** are for the owner. Never tick them. Automated checks cannot judge feel or fun: say so instead of claiming it.

## Review

- At the end of each milestone, a fresh agent that did not write the code reviews the whole milestone's diff, using the plan's focus for that milestone. It reports and does not edit.
- Findings are **must-fix**, **should-fix** or **note**. Must-fix is fixed and checked again before the milestone closes. Should-fix is fixed or listed under "Follow-ups" in the plan. Disagreement is answered with reasons, never dropped silently.
- Extra review for changes to the game loop, saving or the reaction system, or when a diff passes about 1,500 lines.

## Commits

- An imperative summary naming the task: `Add roll with invulnerability (task 1.3)`. The body says why.
- No AI model names in the repository's files.
- Work on a branch, one pull request per milestone. The owner merges; never push game code to `main` or merge yourself. Merging publishes the game.
- Never force-push or rewrite pushed history.
