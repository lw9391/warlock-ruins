# Architecture

How the game is built and why. What the game is: [DESIGN.md](DESIGN.md). Order of work: [PLAN.md](PLAN.md).

## 1. Stack

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript 6.0.x, strict; Node 22 runs the tools' `.ts` files directly | `typescript-eslint` 8.77 accepts versions below 6.1 only, so 7.x waits |
| Rendering | Three.js (WebGL 2) | Small, well documented, full control of a stylized look; no editor needed, so everything is code and can be reviewed |
| Physics | Rapier (`@dimforge/rapier3d-compat`) | Character controller, ray and shape casts, moving bodies; the same build runs in the browser and in Node, so rules are tested without a browser |
| HUD and menus | Preact over the canvas | Text, focus, scaling and accessibility come from HTML; nothing is drawn by hand |
| Sound | Web Audio through Three's positional audio | No extra library |
| Build | Vite | |
| Tests | Vitest (rules, levels), Playwright (the built game in Chromium) | |
| Hosting | GitHub Pages, published by a GitHub Actions workflow | Both are free for public repositories |

Considered and not chosen: **Babylon.js** (more built in, but larger, and most of the extras are not needed for one area); **Godot** (stronger for a native release, but the owner chose the browser, and its web export and scene editor are harder to test and review here).

### Checked before planning (2026-12-24)

A throwaway scene with Three 0.188.0, Rapier 0.21.0 and Vite 8.4.6 showed:

- WebGL 2 with shadows renders in the cloud session's headless Chromium, so agents can check their work from screenshots. That browser draws in software: its frame times say nothing about a real machine.
- Rapier runs in Node unchanged.
- **Stairs:** the character controller climbs steps of 0.2 to 0.38 m only if the downward speed is small while the character stands on the ground (0.5 m/s worked). With 6 m/s it jams at the first step and does not move. Ramps work either way, but the higher speed slows the climb. Rule: full gravity in the air only.

Not checked yet: frame rate on a real laptop (PLAN, task 0.8).

## 2. Folders and what may import what

```
game/     Rules: movement, spells, reactions, secrets, traps, monsters, health, saving. No Three.js, no DOM, no clock.
levels/   Level data and the kit's piece definitions. Data and types only.
render/   Turns game state and events into the picture: scene, materials, characters, effects, camera rig.
audio/    Turns game events into sound.
ui/       HUD, menus, journal, settings (Preact).
app/      Entry point: loop, input, wiring the parts together.
tools/    Node scripts: level checks, screenshots, asset processing. The bodies in tools/assets/heroes and tools/assets/beast are built by Python scripts for Blender, run by hand.
public/   Static files; public/assets holds models and sounds, listed in public/assets/CREDITS.md.
tests/    Tests that belong to no single folder: folder boundaries, and the built game in a browser (tests/browser).
docs/
```

Other tests sit next to the file they test, as `name.test.ts`.

| Folder | May import |
|---|---|
| `levels/` | types from `game/` |
| `game/` | Rapier only. It receives a level as data and defines the types a level must have |
| `render/`, `audio/`, `ui/` | types from `game/`, `levels/`; their own library |
| `app/` | everything above |
| `tools/` | `game/`, `levels/`; types from `app/` |

Lint enforces the table for the game's folders (`tools/lint/boundaries.ts`); `tools/` and `tests/` run in Node, never reach the player and are not restricted. The type checker hides the DOM and timers from `game/` and `levels/`, and lint refuses `Date`, `Math.random`, `/// <reference>` and `eslint-disable` there. Types come in with `import type`, never `import { type A }`, which still loads the file.

### Options in the address

| Option | What it does |
|---|---|
| `?perf` | Shows frame time, draw calls, triangles and texture memory, and always draws at 1920 × 1080, fitted into the window, so that numbers from different screens can be compared |
| `?perf=compare` | Runs the speed test instead of the game, for two to three minutes: the same moment of the stress scene again and again, at 1920 × 1080, each time with one effect off or one saving on (`render/settings.ts`, `app/compare/cases.ts`). Then it stops drawing and shows one table of what each costs, and how far off that may be by chance (`app/compare/effects.ts`). `?scale` has no effect on it; with `?test` it is a short run at a small size. Needs Chrome or Edge for the time of the graphics card |
| `?zone=plaza`, `jungle`, `cenote`, `pyramid` | Light and fog of that zone in the stress scene |
| `?scale=0.7` to `1` | Resolution scale |
| `?hero=own`, `makehuman`, `quaternius` | One of the three bodies being compared instead of the present warlock (tools/assets/heroes/README.md). `npm run strips -- own` saves strips of its movements to `shots/` |
| `?test` | Adds `window.warlockTest`, through which the browser tests and `npm run shots` drive the game (`app/test-hook.ts`) |

## 3. The loop

```
input -> Intent -> game.step(intent) at a fixed 60 Hz -> GameState + GameEvent[]
                                                          |-> render (blends the last two states)
                                                          |-> audio
                                                          |-> ui
```

- The rules advance in fixed ticks of 1/60 s, so jump lengths and roll invulnerability do not depend on the frame rate. At most 5 ticks run per frame; beyond that the game slows down instead of jumping ahead.
- All timings in the rules are in ticks. Pausing stops the ticks, and so does hit-stop, for a few ticks after a hit.
- `Intent` is what the player wants (move direction, aim direction, cast, roll, use), not keys. Keyboard, gamepad and test scripts all produce the same thing.
- Rules never call the renderer. They emit events (`spell-cast`, `hit`, `roll-dodged`, `secret-found`), and effects, sounds and the HUD react to them.
- Randomness in the rules comes from a seeded generator, so a test script gives the same result every time on the same version. Identical results across different machines are not promised.
- The camera decides what is under the reticle, so its true position, its collision and the aiming ray are worked out in `game/`. `render/` only adds smoothing and shake, which never affect the rules.
- A key press is kept until exactly one tick has used it, whether a frame runs no tick or five. An `Intent` lists the presses in the order they were made. A roll pressed during hit-stop happens right after it: the rules themselves keep it, so a test script gets the same behaviour as a keyboard.

## 4. Spells and reactions

This is the central mechanism: one system serves both puzzles and combat.

- A spell hit applies an **element** (`burn`, `reveal`, `push`, `freeze`) with a strength and direction to whatever it touches.
- Everything in the world, monsters and traps included, lists **reactions** as data: `{ on: 'burn', do: 'light', ... }`.
- An object can be `hidden`: until revealed it reacts only to `reveal` and cannot be targeted.
- No code checks for a particular pair such as "Ember Bolt on this vine". A new object or spell is a new row of data.
- Objects are linked by **signals**: a lit brazier, a block in its place, a pressed plate or a beaten group of monsters turns a signal on, and a door or secret listens for one or several of them. Signals can also be combined as data: `all`, `sequence` (a wrong step resets it) and `pattern` (each block in a given cell). Each puzzle has a reset, used on resting, death and reload until it is solved.

## 5. Levels

- A level is typed data: kit pieces on a 1 m grid with quarter turns, plus objects, monsters, traps, secrets, shrines and lights. Colliders and meshes are both built from the same piece definition, so they cannot drift apart.
- Repeated pieces are drawn as instanced meshes, grouped by region so that regions out of view are skipped.
- A level also names its regions, the openings between them with the spell or signal each one needs, waypoints and safe ground.
- `npm run level:check` (part of `npm run check`) uses that to fail when:
  - a secret has no path to it using the spells available by then, or depends on itself;
  - a secret lacks one of its three required clues (DESIGN, section 5);
  - a signal has no source or no listener;
  - a groove in a `pattern` puzzle cannot be reached from both ends, or a gap that needs a spell is under 3 m.
- Budgets for triangles and draw calls are checked in the browser test, from the review cameras, because the meshes are built in `render/`.
- It also saves a top-down map picture of the level, so that layout can be reviewed without playing.

## 6. Monsters

State machines (`idle`, `notice`, `approach`, `windup`, `strike`, `recover`, `stagger`, `dead`) with timings as data. They move by steering between hand-placed waypoints inside their own region. A navigation mesh (`recast-navigation`) is added only if that proves not to be enough.

## 7. Saving

`localStorage`, one slot, written at shrines and whenever a secret is found, a spell learned, a mechanism or puzzle solved, a seal opened or the guardian beaten. It holds the format version, found secrets, known spells, last shrine, solved mechanisms and puzzles, opened seals, and whether the guardian is beaten. Settings have their own key and are written at once. Keys start with `warlock-ruins:`, since all of an owner's GitHub Pages sites share one storage. If storage fails or the data is damaged, the game says so and still plays. It never crashes and never silently deletes a save.

## 8. Tests

| Kind | What it proves |
|---|---|
| Rules, in Node | Roll invulnerability by tick, damage, mana, reactions, signals, monster states, saving |
| Movement, in Node with Rapier | Stairs, ramps, ledges, no falling through floors, rolling into walls |
| Secret scripts, in Node | For every secret, a script of goals (go to this waypoint, beat this group of monsters, aim at that object, cast) opens it from the nearest shrine. Goals survive changes of layout and tuning; recorded key presses would not |
| Bypass attempts, in Node | For every secret, the same script without the needed spell, plus sprinting, rolling, taking the hit and the wrong spells, does not open it. This catches known tricks; it cannot prove there are no others |
| Browser | Fed with `Intent` through a test hook and waiting for ticks, not seconds, since the test browser draws slowly: the built game starts without errors, moves, casts, opens a secret, dies, comes back, and resumes after a reload |
| Screenshots | `npm run shots` saves fixed camera positions to `shots/` for a person or reviewer to look at; not compared pixel by pixel |

Every tunable number lives in `game/tuning.ts` or in data, not inline. Automated tests cannot tell whether the game feels good: that is the owner's playtest at the end of each milestone.

## 9. Performance

Target: 60 frames per second at 1920 × 1080 on an ordinary laptop with integrated graphics. Budgets that can be checked anywhere (triangles, draw calls, texture memory, download size) are in [ART_DIRECTION.md](ART_DIRECTION.md) and enforced by tests. The frame rate itself is measured on the owner's machine with a built-in overlay (`?perf`), and the resolution scale can be lowered in settings.
