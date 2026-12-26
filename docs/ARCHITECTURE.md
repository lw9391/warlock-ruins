# Architecture

How the game is built and why. What the game is: [DESIGN.md](DESIGN.md). Order of work: [PLAN.md](PLAN.md).

## 1. Stack

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript 6.0.x, strict; Node 22 runs the tools' `.ts` files directly | `typescript-eslint` 8.77 accepts versions below 6.1 only, so 7.x waits |
| Rendering | Three.js (WebGL 2) | Small, well documented, full control of a stylized look; no editor needed, so everything is code and can be reviewed |
| Physics | Rapier (`@dimforge/rapier3d-compat`) | Ray and ball casts; the same build runs in the browser and in Node, so rules are tested without a browser. It answers questions and simulates nothing (section 3), and bodies are moved without it (below) |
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

**Bodies are moved by our own code, `game/walker.ts`.** Task 1.1 first used Rapier's character controller, and the review of M1 found that it does not hold:

- Its climbing stops for a tick now and then and takes off at the top of stairs. Along walls it lets the gap wear away and ends up to 0.11 m inside, from where a body climbs what is too high and crosses pits.
- Its shape casts are better but up to 5 mm off, and miss something once in a while. A slide built on them still climbed steps of 0.385 m.
- The solids of a level are upright boxes and ramps, and the body is an upright cylinder. Between those everything has an exact answer, which takes less code than the workarounds did and is the same on every machine. What this asks of a level is in section 5.
- When the way is blocked, the walker tries again one step higher, and after every move it looks for the floor below. There is no gravity on the ground. A body never ends inside of something: when there is no better answer it stays where it was.
- The body is a **cylinder**, which climbs 0.38 m and nothing higher; a capsule slides over the edges of higher steps. The price: on a ramp it rests on its uphill edge, 0.11 m above the ramp at 20°. So the state has `feetY`, the floor under its middle, to draw the feet at.

Rapier answers what is left: rays for the reticle, spells and floors, and balls for the camera.

Not checked yet: frame rate on a real laptop (PLAN, task 0.8).

## 2. Folders and what may import what

```
game/     Rules: movement, spells, reactions, secrets, traps, monsters, health, saving. No Three.js, no DOM, no clock.
levels/   Level data and the kit's piece definitions. Data and types only.
render/   Turns game state and events into the picture: scene, materials, characters, effects, camera rig.
audio/    Turns game events into sound.
ui/       HUD, menus, journal, settings (Preact).
app/      Entry point: loop, input, wiring the parts together.
tools/    Node scripts: level checks, screenshots, asset processing. The bodies in the folders of tools/assets (heroes, beast, wraith, sentinel, guardian) are built by Python scripts for Blender, run by hand.
public/   Static files; public/assets holds models and sounds, listed in public/assets/CREDITS.md.
tests/    Tests that belong to no single folder: folder boundaries, and the built game in a browser (tests/browser), where `wraith.spec.ts` draws one body by itself.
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
| none | The game: at present the grey room of milestone 1 |
| `?scene=stress` or `room` | The stress scene, or the room. `?perf`, `?zone` and `?hero` open the stress scene by themselves, since they are for measuring and comparing; with `&scene=room` they apply to the room. The rules run in both, but the stress scene is endless flat floor to them, without monsters, and has its own fixed camera |
| `?perf` | Shows frame time, draw calls, triangles and texture memory, and always draws at 1920 × 1080, fitted into the window, so that numbers from different screens can be compared |
| `?perf=compare` | Runs the speed test instead of the game, for about two minutes: the same moment of the stress scene again and again, at 1920 × 1080, each time with one effect off, with a saving that the game does not use, or as it was before the savings of task 0.8 (`render/settings.ts`, `app/compare/cases.ts`). Then it stops drawing and shows one table of what each costs, and how far off that may be by chance (`app/compare/effects.ts`). `?scale` has no effect on it; with `?test` it is a short run at a small size. Needs Chrome or Edge for the time of the graphics card |
| `?zone=plaza`, `jungle`, `cenote`, `pyramid` | Light and fog of that zone |
| `?scale=0.7` to `1` | Resolution scale |
| `?hero=own`, `quaternius`, `pack` | Another body than the game's `makehuman` (tools/assets/heroes/README.md), to compare and to try things on. `npm run strips -- own` saves strips of its movements to `shots/` |
| `?test` | Adds `window.warlockTest`, through which the browser tests and `npm run shots` drive the game (`app/test-hook.ts`), and leaves out the click to start and the pauses. `?test=start` keeps those |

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
- Rules never call the renderer. They emit events (`cast-started`, `spell-cast`, `hit`, `roll-dodged`, `secret-found`), and effects, sounds and the HUD react to them.
- Randomness in the rules comes from a seeded generator, so a test script gives the same result every time on the same version. Identical results across different machines are not promised.
- The camera decides what is under the reticle, so its true position, its collision and the aiming ray are worked out in `game/camera.ts` in every tick, hit-stop included, and are part of the state (`camera`, `aim`). `render/` only adds smoothing and shake, which never affect the rules. The camera hangs on a straight line through a point beside the head, and that line is also the aiming ray: smoothing its **distance** along the line never moves what is under the reticle, smoothing anything else does. Its height follows the feet softly in the rules (`camera.feetY`), because every step of a stair would shake it otherwise.
- The mouse turns the picture in every frame, not in every tick. For that `app/aim.ts` asks the rules for the camera of someone who looks that way, in a step in which the world stands still, so the reticle shows exactly what the next tick finds.
- A key press is kept until exactly one tick has used it, whether a frame runs no tick or five. An `Intent` lists the presses in the order they were made. A roll pressed during hit-stop happens right after it: the rules themselves keep it, so a test script gets the same behaviour as a keyboard.

### State, events and physics

- `game/state.ts` holds everything that can change, as plain data that can be sent as JSON. `game/events.ts` lists what can happen in a tick, for effects, sounds and the HUD. `render/`, `audio/` and `ui/` may load types only, so whatever they need to know, such as the greatest health or the reach of a cone, is in the state, in an event or in the level.
- Whatever takes time has `tick`, 1 in the state of the tick that began it, and `length`, in ticks, or 0 when it lasts until something happens. What ends in `Ticks` counts down to 0.
- **A physics world does not fit states that are never changed, so it holds nothing that matters.** `Physics` builds a world of what never changes once, from the level, and never touches it again. Vines, blocks, water, hidden things and monsters are kept apart from it, are put where a state says before that state is asked about (`arrange`), and are asked one by one: a world in which something has moved answers a little differently from a new one. Everything that moves is moved by the rules and lives in the state. A test plays from the middle of a game in a used world and in a new one and compares every state.
- Order within a tick: time passes for everything that lasts, presses are used, the player moves, the world moves (the ring of Sight, projectiles, monsters, the traps that somebody sets off, and last what can turn solid), the camera looks at the result.
- Two states are blended in `render/blend.ts`. Whatever covers more than 1 m in a tick was put there and does not fly. Of the camera, the point beside the head, the direction and the distance are blended, since a quick turn takes its own place further than that.
- Bodies and effects go by the time that has passed in the game, so they stand still in hit-stop. Flashes, shaking and dark edges are for the player's eyes and go by the clock. The warlock's movement is set from the `tick` of what the state is `doing`, also when it is first drawn late. `render/play.ts` says which time each part is given. It needs no canvas, so `tests/play.test.ts` hands it made-up states and looks at what is shown.
- Effects (`render/effects/`) are made once, when the game loads, and used again and again: one pool of particles in one draw call, and a few bolts, waves, marks and lanes. The number of point lights never changes, because Three would compile every shader again; spells borrow up to two of them from the fires for a moment. A browser test plays every moment of `tools/moments.ts` and checks that nothing is compiled.
- Sounds are made by code when the page opens, not loaded: `audio/sounds.ts` lists each as layers of tones and noise, `audio/synth.ts` works them out and brings each to its loudness. `npm run sounds` saves every one as a WAV to `shots/sounds/`, and all in a row as `all.wav`. Tests measure loudness, peaks, both ends, and that no two are alike.
- `audio/cues.ts` alone decides which sound an event makes and where it comes from. `audio/speaker.ts` plays it through a few voices that are used again and again. What the player does has no place, so that it stays near while the player moves on; the rest stays where it began. The sound of something that lasts, a wind-up, a staff that is raised or a drink, is slowed down with whoever does it and stops when it is broken off. It starts in the first click, since browsers allow no sound before, and stops during a pause. Where there is no sound the game is played in silence. Steps come from the feet of the drawn figure, because only they know when one touches the ground.
- `Game.create(level)` loads Rapier, so it is asynchronous. `Game.step(state, intent)` is not, and takes about 0.05 ms.

## 4. Spells and reactions

This is the central mechanism: one system serves both puzzles and combat.

- A spell hit applies an **element** (`burn`, `reveal`, `push`, `freeze`) with a strength and direction to whatever it touches.
- Everything in the world, monsters and traps included, lists **reactions** as data: `{ on: 'burn', do: 'light', ... }`.
- The rows are in `game/objects.ts`, `game/monsters.ts` and `game/traps.ts`, their types in `game/reactions.ts`: objects, monsters and traps each have their own, so a row that would do nothing does not compile. A row of an object also says when it is solid. `game/touching.ts` is the only place that reads them, and a test refuses the name of a spell, a thing or a monster in the code of the rules.
- An object can be `hidden`: until revealed it reacts only to `reveal` and cannot be targeted.
- No code checks for a particular pair such as "Ember Bolt on this vine". A new object or spell is a new row of data.
- Objects are linked by **signals**: a lit brazier, a block in its place, a pressed plate or a beaten group of monsters turns a signal on, and a door or secret listens for one or several of them. Signals can also be combined as data: `all`, `sequence` (a wrong step resets it) and `pattern` (each block in a given cell). Each puzzle has a reset, used on resting, death and reload until it is solved.

## 5. Levels

Milestone 1 has a smaller form, `game/level.ts`: solid boxes, ramps and a list each of objects, monsters, traps and shrines, filled by `levels/grey-room.ts`. `game/check-level.ts` refuses it when it is loaded if two things share a name or a place, a thing is inside of stone, somebody would begin or come back inside of something, or something hidden can never be revealed. What follows is the format that task 2.1 replaces it with.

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

**Solids are upright boxes and ramps, turned by quarter turns only.** That is what bodies are moved against exactly (section 1). The walls that lean in ART_DIRECTION, section 2, lean in the picture only. If a level needs them, two more shapes are cheap in `game/walker.ts`: a round pillar is a corner with a larger radius, and a box at 45° is a box when the question is turned instead. A ramp at 45°, and anything that leans or hangs over, is not.

## 6. Monsters

State machines (`idle`, `notice`, `approach`, `dodge`, `windup`, `strike`, `recover`, `stagger`, `dead`) with timings as data (`game/monsters.ts`), and a row for each attack. Chance comes from the number of the tick, so the same fight always goes the same way. What a monster dodges is an element that flies, never a spell by name. What the attack hits is a `lane` in the monster's state from the start of the wind-up on, and the red shape on the ground is drawn from it. It holds the floor that it covers (`game/ground.ts`): flat or sloped pieces, cut exactly at the edges of steps, of everything within a step of the lane's middle. Both the picture and the rules use these, so nobody is hit who does not stand on the shape, and no attack begins at somebody who would not. For the first part of the wind-up the lane may turn after the player, so it is drawn from the state of every tick. An attack ends in the tick in which it leaves the ground. A trap's lane is in the level, flat and without pieces. They steer around what is in the way inside their own region, or a little outside of it after somebody who has hurt them (`anger`), looking a short way ahead (`game/prowling.ts`); they jump down from an edge when there is floor not too far below, and go round anything deeper. What a look ahead calls free, the next step must be able to do, or they stand still for ever. Hand-placed waypoints are added when a room needs them. A navigation mesh (`recast-navigation`) is added only if that proves not to be enough.

## 7. Saving

`localStorage`, one slot, written at shrines and whenever a secret is found, a spell learned, a mechanism or puzzle solved, a seal opened or the guardian beaten. It holds the format version, found secrets, known spells, last shrine, solved mechanisms and puzzles, opened seals, and whether the guardian is beaten. Settings have their own key and are written at once. Keys start with `warlock-ruins:`, since all of an owner's GitHub Pages sites share one storage. If storage fails or the data is damaged, the game says so and still plays. It never crashes and never silently deletes a save.

## 8. Tests

| Kind | What it proves |
|---|---|
| Rules, in Node | Roll invulnerability by tick, damage, mana, reactions, signals, monster states, saving |
| Movement, in Node | Stairs, ramps, ledges, no falling through floors, rolling into walls, 1,500 random runs through the grey room |
| Secret scripts, in Node | For every secret, a script of goals (go to this waypoint, beat this group of monsters, aim at that object, cast) opens it from the nearest shrine. Goals survive changes of layout and tuning; recorded key presses would not |
| Bypass attempts, in Node | For every secret, the same script without the needed spell, plus sprinting, rolling, taking the hit and the wrong spells, does not open it. This catches known tricks; it cannot prove there are no others |
| Browser | Fed with `Intent` through a test hook and waiting for ticks, not seconds, since the test browser draws slowly: the built game starts without errors, moves, casts, opens a secret, dies, comes back, and resumes after a reload |
| Screenshots | `npm run shots` saves fixed camera positions, and made-up moments of a fight with the display (`tools/moments.ts`, `npm run shots -- fight`), to `shots/` for a person or reviewer to look at; not compared pixel by pixel |

Every tunable number lives in `game/tuning.ts` or in data, not inline. Automated tests cannot tell whether the game feels good: that is the owner's playtest at the end of each milestone.

## 9. Performance

Target: 60 frames per second at 1920 × 1080 on an ordinary laptop with integrated graphics. Budgets that can be checked anywhere (triangles, draw calls, texture memory, download size) are in [ART_DIRECTION.md](ART_DIRECTION.md) and enforced by tests. The frame rate itself is measured on the owner's machine with a built-in overlay (`?perf`), and the resolution scale can be lowered in settings.
