# Warlock Ruins

*Working title.* A third-person 3D browser game. You are a warlock in a mysterious ancient ruin. Use magic to find and open every secret, while traps and monsters try to stop you.

**Status:** milestone 1, a grey room to try out how the game feels. So far one can walk around in it. The stress scene of milestone 0, which measures how fast a view as heavy as the budgets allow is drawn, is still there. Progress: [docs/PLAN.md](docs/PLAN.md).

## Running it

Needs Node 22.18 or later.

```
npm ci
npm run dev       # then open the address it prints; add ?perf to measure in the stress scene
npm run check     # everything GitHub checks (once before: npx playwright install chromium)
npm run shots     # screenshots in shots/
```

WASD and Shift move the warlock, and Space, the mouse buttons and R play its movements. All options in the address: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), section 2.

## Documents

| Document | What it holds |
|---|---|
| [docs/DESIGN.md](docs/DESIGN.md) | The game: spells, secrets, monsters, traps, the first area, controls, screens |
| [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md) | How it looks: palette, light, characters, effects, budgets |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it is built: stack, folders, game loop, tests |
| [docs/PLAN.md](docs/PLAN.md) | Milestones, tasks, acceptance criteria, progress, open questions |
| [CLAUDE.md](CLAUDE.md) | Working rules for coding agents |
