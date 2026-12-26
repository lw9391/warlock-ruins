# Plan: the MVP

Order: prove the risky parts, make it feel good in grey boxes, build the whole area in grey, then make it beautiful. Art for the full area comes after its layout is fun, because layouts change.

Owner tasks marked as a gate come after that milestone's review and merge, because merging to `main` is what publishes the build to play. Tick tasks here. **(owner)** marks what only the owner can do. A **gate** must pass before the next milestone starts.

## M0 Foundations and risk checks

| Done | Task | Accepted when |
|---|---|---|
| [x] | 0.1 Project set-up: folders, strict TypeScript, lint with folder boundaries, formatting, Vitest, Vite, `npm run check`, GitHub Actions running it on every push | A forbidden import fails lint, proven by a test; the pipeline is green |
| [x] | 0.2 Loop: fixed ticks, `Intent`, state and events, blending between ticks | The same intents give the same state at any frame rate (test) |
| [x] | 0.3 Browser test and `npm run shots` | The built page starts without errors; a screenshot is saved |
| [ ] | 0.4 (owner) Turn on GitHub Pages: Settings, Pages, source: GitHub Actions | Can be done at any time before 0.5 |
| [x] | 0.5 Stress scene at the limits of ART_DIRECTION, section 8, with all the light, shadow, fog and after-effects of section 3 and a `?perf` overlay; publishing to GitHub Pages from `main` under `/warlock-ruins/` | The build works when served from that path locally, and shows frame time, draw calls and triangles. It goes live with the merge after 0.7 |
| [x] | 0.6 Asset check: find a rigged mage and a rigged big cat with free licences; look inside the files for idle, run, roll, cast, hit, death | A written decision per character: pack, or rigid parts. Licence recorded. One of them moves in the scene |
| [x] | 0.7 Milestone review | Must-fix list empty. Focus: the loop, key presses never lost or doubled, folder boundaries |
| [ ] | 0.8 (owner) Open the stress scene on your computer and report the numbers | **Gate:** 60 fps at 1080p, or the budgets are lowered |

## Trial: three warlocks

The first warlock looks like a puppet, and the owner wants people. Before M1 goes further, three bodies are compared in the same scene, with the same movement. The rules they share are in [tools/assets/heroes/README.md](../tools/assets/heroes/README.md).

| Done | Task | Accepted when |
|---|---|---|
| [x] | T.1 Shared skeleton, limits, export and checks | A body bends on the skeleton without breaking; a body over the limits is refused |
| [x] | T.2 Movement on the shared skeleton: idle, walk, run, sprint, roll, cast while running, swinging robe; `?hero=` | Feet do not slide in screenshots at each speed; casting does not stop the legs (test) |
| [x] | T.3 `own`: body, face and robe sculpted by code | Meets the shared rules; looked at in the scene |
| [x] | T.4 `makehuman`: MakeHuman's body, our robe | As above |
| [x] | T.5 `quaternius`: ready-made body and clothes. Needs the packs from the owner | As above, and the licence read from the files |
| [x] | T.6 Review of the whole trial | Must-fix list empty |
| [ ] | T.7 (owner) Play all three | **Gate:** one is chosen, the others are deleted, and ART_DIRECTION is changed to match |

The owner chose `makehuman` on 2026-12-26. The others are not deleted for now: they stay behind `?hero=`, for experiments.

## M1 Feel, in one grey room

| Done | Task | Accepted when |
|---|---|---|
| [x] | 1.1 Moving on flat ground, stairs, ramps and ledges, falling and safe ground | Movement tests pass, including steps of 0.2 to 0.38 m and a taller step that blocks |
| [x] | 1.2 Camera with collision; aiming with the reticle; click to start, mouse capture, pause, sensitivity | Losing the mouse pauses and a click resumes; the camera never shows the inside of a wall along a scripted path |
| [x] | 1.3 Roll | A hit on ticks 3 to 20 misses; a hit on tick 2 or 21 lands |
| [x] | 1.4 Reactions; Ember, Force, Frost, Spirit Sight; mana | Each spell affects a test object and a test enemy through data only |
| [x] | 1.5 Health, hits, hit-stop, healing, death, shrine; a plain display of health, mana and spell | Death returns to the shrine within 2 s with progress kept |
| [x] | 1.6 Jaguar Husk and dart wall with their warnings | The hit area equals the red shape (test) |
| [x] | 1.7 First pass of hit effects and sounds | Hits, dodges and warnings can be told apart in screenshots; each has its own sound, judged in 1.9 |
| [x] | 1.8 Milestone review | Must-fix list empty. Focus: tick order, invulnerability edges, reactions really are data |
| [x] | 1.10 The jaguar after the owner's first fights: it rushes, dodges what flies and burns, circles and pounces faster | Both attacks can be rolled through in every direction; it dodges more often from afar, and never while it attacks or recovers (tests) |
| [x] | 1.11 The chosen warlock in the game, and heavier movements: a wind-up and a movement of its own for each spell, a slower drink with a flask, a staff that swings on the run | Clips are exactly as long as the rules say and spells leave at the right moment of them; a roll breaks off a wind-up and saves its mana; nothing jumps between two pictures, whichever way the caster walks (tests); looked at in strips and in the room |
| [ ] | 1.9 (owner) Play the room for 15 minutes | **Gate:** moving, rolling, casting and the sounds feel good. If not, stay in M1 |

The room is `levels/grey-room.ts`. `npm run shots -- fight` draws every moment of a fight from made-up states (`tools/moments.ts`), and `npm run sounds` saves every sound. What only a person can judge is left to 1.9: whether the mouse, the pictures and the sounds feel right.

## M2 Systems, and proof of the look

| Done | Task | Accepted when |
|---|---|---|
| [ ] | 2.1 Level format, first kit pieces, colliders and meshes from one definition | A small room built only from data can be walked |
| [ ] | 2.2 Signals, including beaten monsters, with `all`, `sequence`, `pattern` and reset; hidden objects; ground that does not last; blocks, braziers, vines, water, false walls, hidden steps | Each works in a test room and in a Node test |
| [ ] | 2.3 Secrets: clues, hum, discovery, shards, upgrades | Secrets 1 and 3 work from clue to reward |
| [ ] | 2.4 `npm run level:check` and the level map picture | Each kind of broken level in ARCHITECTURE, section 5, fails it |
| [ ] | 2.5 Sentinel, wraith, spike floor, collapsing floor, seals that open when monsters are beaten | Each has tests for its warning, its hit and its weakness; an opened seal stays open after death and reload |
| [ ] | 2.6 Saving | Survives a reload; damaged or missing storage does not stop the game |
| [ ] | 2.7 HUD, journal, pause | Usable by keyboard; readable at 150% text |
| [ ] | 2.8 **Look test:** one corner of the Plaza, finished, with the warlock in it | Screenshots meet ART_DIRECTION, sections 1 to 4, and the budgets |
| [ ] | 2.9 Milestone review | Must-fix list empty. Focus: saving, signals, level checks that can be fooled |
| [ ] | 2.10 (owner) Look at the corner | **Gate:** this is the look you want |

## M3 The whole area in grey

| Done | Task | Accepted when |
|---|---|---|
| [ ] | 3.1 Approach and Plaza. For the playtest only, Force and Frost can be picked up in the Plaza and the clue for secret 4 is carved there | Both zones play through; all four secrets have scripts; reviewed and merged |
| [ ] | 3.2 (owner) Play these two zones | **Gate:** hunting for secrets is fun and the balance with fighting is right |
| [ ] | 3.3 Jungle Court; the temporary pick-ups and carving are removed | As above; its exit needs Force |
| [ ] | 3.4 Cenote | As above; its exit needs Frost |
| [ ] | 3.5 Pyramid and the Guardian | As above; the Guardian can be beaten by a script without being hit |
| [ ] | 3.6 Sun Door, ending, Listen; the carvings that give clues for secrets 4 and 10 | All ten scripts pass and all bypass attempts fail; the door stays shut with nine |
| [ ] | 3.7 Milestone review | Must-fix list empty. Focus: ways to get stuck, ways around a secret, going back |
| [ ] | 3.8 (owner) Play it all without reading the list of secrets again; note time, deaths, secrets missed | **Gate:** fun, guardian in about 25 minutes, all ten in 30 to 45, no secret that feels unfair |

## M4 Look and sound

| Done | Task | Accepted when |
|---|---|---|
| [ ] | 4.1 Full kit and stone material | Every piece within budget |
| [ ] | 4.2 Characters and their movement | All five are recognisable as black outlines |
| [ ] | 4.3 The five zones, one at a time | Each passes the screenshot review in ART_DIRECTION, section 9 |
| [ ] | 4.4 Spell, danger and discovery effects; the ten mural pieces | Danger reads clearly in the busiest fight |
| [ ] | 4.5 Sound: steps, spells, warnings, hums, ambience per zone | Every gameplay sound has a caption |
| [ ] | 4.6 Milestone review | Must-fix list empty. Focus: budgets, memory that is never freed, colours used against the rules |
| [ ] | 4.7 (owner) Sign off the zones | **Gate** |

## M5 Finish and release

| Done | Task | Accepted when |
|---|---|---|
| [ ] | 5.1 Title, settings, changeable keys, area complete | Every item in DESIGN, section 10, is there |
| [ ] | 5.2 Tuning from the playtests | Changes and reasons recorded |
| [ ] | 5.3 Full review of the code, security review, dependency check, licences | Must-fix list empty |
| [ ] | 5.4 (owner) Someone who has not seen the game plays the first five minutes | They reach the Plaza without help |
| [ ] | 5.5 (owner) Performance in the busiest view of each zone | **Gate:** 60 fps at 1080p |
| [ ] | 5.6 (owner) Release 0.1.0 | Published on GitHub Pages |

### Measured for 0.8

The owner's laptop: Intel UHD 620, Edge, the stress scene in the light of the plaza at 1920 × 1080.

| When | Graphics card | Frames per second |
|---|---|---|
| 2026-12-24, `?perf` | 20 to 24 ms | 44 to 50 |
| 2026-12-26, `?perf=compare` | 19.3 ms | 49 |
| The same run, all savings but the depth pass | 13.5 ms | 60, the most that the screen shows |

What costs the most: sun shadows 3.7 ms, bloom 3.0, stone grain 1.6, point lights 1.3, edge smoothing and colour 1.3 (each ± 1.1). A frame has 16.7 ms.

The savings are switched on since then (`CURRENT_SETTINGS` in `render/settings.ts`) but for the shadow map without colours, which gained nothing for certain. Before and after look the same but for slightly harder edges of shadows and a slightly tighter glow around fires. The gate stays open until the owner has measured the game as it is now, with the laptop plugged in: its speed changed a lot during that run.

## Biggest risks

| Risk | Answer |
|---|---|
| It feels floaty, which screenshots cannot show | The M1 gate: nothing is built until the owner likes the grey room |
| It looks like grey boxes | The look test in M2, before the area is built; the checklist in ART_DIRECTION, section 4 |
| Secrets are invisible or obvious | Three clues for each, scripts that prove they can be solved, playtests in 3.2 and 3.8 |
| No fitting free characters | Decided in 0.6: the warlock comes from a pack, the other four are our own bodies, built by code |
| Too slow on ordinary laptops | Measured in 0.8, before any content exists, and savings switched on from its results |

## Decided by the owner (2026-12-24)

| Question | Decision |
|---|---|
| How finished work reaches `main` | One pull request per milestone, reviewed, then merged by the owner. The merge publishes it, the owner plays it, and the gate decides whether the next milestone starts. M3 has two, one before 3.2. Only the planning documents went straight to `main` |
| Licence for the code | None for now |
| Order of M0 and M1 | The rules of M1 may be built before gate 0.8 is settled |
| Mood | Eerie, no blood |
| Name | *Warlock Ruins* is temporary. Keep the title shown to players in one place, so it is easy to change |

## Follow-ups from reviews

| From | Follow-up | For task |
|---|---|---|
| 0.7 | If the `check` job is made a required status, confirm that a failing push run blocks the merge: its copy for pull requests from this repository is skipped, which GitHub counts as passed | 1.8 |
| 0.7, T.6 | Lights, stress scene and the robe (`render/heroes/robe.ts`, about 30 KB) make small objects per frame, and so do the warlock's movements (`render/heroes/hero.ts`, `acts.ts`) and the sparks at the raised staff. Avoid them in the real renderer if garbage collection shows up as stutter | 2.8 |
| T.6 | In the middle of a roll the skirt still opens like a fan, and after one backwards its front hangs down only from 0.8 s on. The skirt of `makehuman` has a slit at the back left that shows its dark inside, and at walking speed a leg shows through its front now and then | 2.8 |
| T.6 | The roll backwards is now our own (`tools/assets/heroes/motion/roll_back.py`). The head skims the ground after the shoulder, and on `own` the left sleeve sinks up to 9 cm into it. How it feels to play is for the owner to judge | 1.9 (owner) |
| T.6 | The addresses of the packs in `CREDITS.md` could not be opened from the cloud session. The licences were read from the packs themselves | T.7 (owner) |
| 1.6 | Jaguars keep apart while they circle, but one that pounces passes through another and may end inside of it. The two part again as soon as they walk. With one in the grey room this does not happen; decide on it before a room has a group | The first room with a group |
| 1.2 | The mouse was tested in a test browser only. Try Esc, switching windows and raw mouse movement in Chrome, Firefox and Safari | 1.9 (owner) |
| 1.6 | If the jaguar dies too easily or, now that spells take twice as long, too slowly, change its health (90 instead of 70 takes nine Ember Bolts, more than a full bar of mana) | 1.9 (owner) |
| 1.11 | `warlock.glb`, the pack's body that the game began with, is only there for `?hero=pack`. Decide whether it goes, with `render/characters/warlock.ts` and `tools/assets/build-warlock.ts` | T.7 (owner) |
| 1.11 | While walking, Frost's staff stops about 0.15 m above the ground, since only the part above the waist casts then. The robe hides most of it | 4.2 |
| 1.6 | On open floor the jaguar hits somebody who always runs round it the same way in 29 of 71 attacks, and somebody who changes direction every two seconds in 4 of 67. The rush hits hardly anybody who keeps moving aside. If that is too safe, aim the lane 28 ticks ahead of a runner and turn it by 3 rad/s: before task 1.10 that hit 38 of 39 times. Rolls still always work, but it then misses whoever stops at the last moment | 1.9 (owner) |
| 1.10 | Once in 974 wind-ups a slowed jaguar beside the ramp slid 0.13 m less than its lane expects and made up for it in the first tick of the leap. Nobody was hit outside of the red shape | 2.4 |
| 1.6 | There are places in the grey room from which the jaguar can be shot without reaching the player: the upper terrace around z -5 to -7, the far side of the pit, the alcove and the ledges. And once it has followed somebody into the corridor of the darts, it does not find the way home, since it looks only a short way ahead. Rooms need waypoints, or a jaguar that retreats out of sight | 2.4 |
| 1.6 | More such places, on the outer rim of the stairs and the terrace: whoever stands still there with their middle 0.06 to 0.3 m over the side is often never attacked, for example at (9, 0.8, 5.72), since the lane follows the floor under its middle line only. Aim it at the nearest point of the floor they stand on, or keep the floor of its whole width. And in the strip south of the terrace (z 9 to 12) the jaguar circles for up to 55 s while the player is above it | 2.4 |
| 1.7 | Shaking, flashes and dark edges have no sliders yet, and sounds no captions (DESIGN, section 10) | 4.5, 5.1 |
| 1.7 | Force should ripple the air (ART_DIRECTION, section 1). It has rings and dust instead, since bending the picture needs a pass of its own | 4.4 |
| 1.7 | An event `spell-landed` does not say which way the surface faces, so sparks fly in all directions from a wall | 2.8 |
| 4.2 | The bodies of the sentinel, the wraith and the guardian are ready ahead of their rules, and the game does not show them yet. What they need from the rules is in the rows below | 2.5, 3.5 |
| 4.2 | Sentinel: its fist lands at the very end of `strike`, 3 m ahead. It turns by at most about 1.5 rad/s by itself. Force swings it half a turn round in about 0.45 s, during `stagger`, but must not shove it (`pushOn`), or its feet slide. `exposed` says that its core can be hurt, and `blocked` counts the seconds since a spell hit its shield | 2.5 |
| 4.2 | Wraith: `revealed` has to rise and fall over about 0.3 s when Spirit Sight begins and ends, and its bolt starts at `BOLT_FROM`. `whole` already hides rime, flash and health while it cannot be seen, but not the dust and the rings of `Effects` at its feet, which would give it away | 2.5 |
| 4.2 | Guardian: `state.ts` says what it needs to be told, `blows.ts` where its blows land. `game/` may not load `render/`, nor the other way round but for types: the rules get their own copy of such numbers, and a test compares the two, as for `TICK_SECONDS`. The same goes for the wraith's `BOLT_FROM`. Its fire (`glows`) has to be handed through `Monsters`, `RoomScene` and `Play` to `Lighting.update`, and takes one of the four point lights | 3.5 |
| 4.2 | `blendMonster` copies a fixed list of fields. `revealed`, `exposed`, `blocked`, `hands`, `looksAt`, `hurt` and `worn` have to be added there. All are optional, so nothing warns of one that is missing: without `revealed`, a wraith can always be seen | 2.5, 3.5 |
| 4.2 | The Feathered Serpent and the Faceless Priest (DESIGN, section 6) get bodies and movement only. Their rules, the serpent in water that can freeze and the priest who raises the beaten, need tasks of their own, and rooms made for them | Before 3.4 and 3.5 |
| 4.2 | What `render/room/monsters.ts` and `Effects` do around a monster is measured for the jaguar: the bar of health 1.35 m above the ground, how far a dead one sinks and how large its dust is, and dust at the start of `strike`, while the sentinel's fist lands at its end and the wraith floats. Every body has to say how large it is and when it hits the ground | 2.5 |
| 4.2 | A point light that changes hands jumps to its new place at full strength within one picture: seen when the fire of the dead guardian goes out, and it can happen after any spell. Fade it (`Lighting.update`) | 2.8 |
| 4.2 | The tests of the four monsters read their files with four copies of nearly the same code (`tests/real-*.ts`, `tools/assets/sentinel/file.ts`), the tools that draw their strips are alike too, and the unit tests now take twice as long (about 85 s instead of 40). Share and shorten them before the next monster | 2.5 |
| 4.2 | The warning of an unseen wraith and the flares of the guardian were counted by our own measure of flashes only, for one monster at a time. Check fights with a real tool for photosensitivity | 5.3 |
