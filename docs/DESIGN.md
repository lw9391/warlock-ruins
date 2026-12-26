# Game design: the MVP

Numbers marked * are starting values, to be tuned by playing. Look: [ART_DIRECTION.md](ART_DIRECTION.md). Technology: [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. The game in short

A warlock enters the Quiet City, a ruin that is abandoned but still switched on. Ten secrets are hidden in it. Magic finds them and magic opens them. The door at the top of the pyramid opens only when all ten are found, and opening it ends the MVP.

Decided by the owner (2026-12-24): desktop browser, third person, secrets and combat in equal parts, stylized low-poly, dash or roll with invulnerability, first area inspired by the Aztecs.

- **Length:** about 25 minutes to beat the guardian and 30 to 45 minutes to find all ten secrets, on a first run*.
- **Rule for every feature:** a spell must be useful both in a fight and on a secret, or it is not in the MVP.
- **Mood:** eerie, no blood.
- **Setting:** an invented civilisation that borrows from Mesoamerican architecture. No real gods, sacred figures or real glyph texts.

### The loop

Notice something odd → pulse Spirit Sight → work out which spell it needs → open it, usually with a trap or monster in the way → get a jade shard → go further, or return to an earlier place with a new spell.

### In and out

| In the MVP | Later (section 11) |
|---|---|
| One area of five zones, ten secrets | More areas |
| Three attack spells and Spirit Sight | Storm and other spells |
| Three monsters and one guardian | More monsters, loot, levels, equipment |
| Three kinds of trap | Rolling stone |
| Keyboard and mouse | Gamepad, touch |

## 2. Moving

| | Value |
|---|---|
| Run / sprint | 5 / 7 m/s* |
| Walking while casting / drinking | 2.5 / 2 m/s*. Until a spell leaves, the warlock turns with the aim, whichever way they walk; drinking, they face the way they walk |
| Roll | 0.6 s (36 ticks), about 4.5 m*, in the direction of movement, or backwards when standing still |
| Roll invulnerability | From 0.05 to 0.35 s (ticks 3 to 20 inclusive, 18 ticks) |
| After a roll | 0.2 s* before the next. No stamina bar |
| Steps | Climbs up to 0.38 m by walking. Taller edges block |
| Falling | No jump button. Falling into a pit or deep water costs 1 health and returns the player to safe ground, where they stand for 0.5 s* without control, so that a held key does not lead back in |
| Edges | A roll stops at an edge that leads to a pit. Gaps that need a spell are at least 3 m wide |
| Rolling and monsters | A roll passes through monsters' bodies. If it ends inside one, the player is pushed out |

A roll, which needs ground under the feet, breaks off a cast at any time, and so does falling into a pit; if the spell has not left the staff yet, there is none, and it costs no mana. The next cast or drink has to wait until a cast is nearly over; pressed a little too early, it is remembered. A hit does not break off a cast. Roll invulnerability covers attacks and traps, not falling.

### Ground that does not last

Ice, revealed steps, false walls and cracked tiles all end or give way, so:

- **Safe ground** is only permanent floor without traps, joined to the route. Never ice, a revealed step or a cracked tile.
- Nothing turns solid on top of the player. It waits until the space is clear.
- When ice or steps end under the player, they fall, as into a pit.
- Collapsed tiles return after 6 s*.
- Ice lies within 0.38 m of the height of both banks.

## 3. Health, mana, death

- **Health:** 5 segments*. Most hits cost 1; the guardian's big attacks and spikes cost 2. After a hit the player is invulnerable for 0.8 s*.
- **Healing:** 2 heal charges*, each restoring 2 segments, refilled at shrines. The drink takes 1.6 s*: reach to the belt, sip, put away. The health comes with the sip, after 1.1 s*. A hit or a roll before it wastes the time but not the charge; a hit after it changes nothing.
- **Mana:** 100*, refilling at 20 per second* starting 0.8 s after the last cast. No pickups. It limits bursts, never exploration.
- **Death:** back to the last shrine within 2 seconds, which counts as resting there. Found secrets, spells and opened mechanisms are kept. Monsters return, except the guardian once beaten. Unsolved puzzles go back to their start. The start of the game counts as a shrine.
- **Resting at a shrine** refills everything, saves, and brings monsters back.

## 4. Spells

| Spell | Button | Cost* | Leaves the staff after* | Time between casts* | In a fight | In the world | Shape |
|---|---|---|---|---|---|---|---|
| **Ember Bolt** | Cast | 12 | 0.35 s | 0.9 s | Projectile, 28 m/s, 30 m range, 10 damage | Lights braziers, burns dry vines | Triangle |
| **Force** | Cast | 25 | 0.45 s | 1.1 s | 8 m cone, 5 damage, staggers and pushes; turns the sentinel round for 3 s | Slides the one block under the reticle by one cell along its groove | Broken ring |
| **Frost** | Cast | 30 | 0.6 s | 1.4 s | 6 m cone, slows by half for 4 s | Freezes water for 12 s, freezes traps for 8 s | Hexagon |
| **Spirit Sight** | Own button | None | At once | 6 s | Shows wraiths, which cannot be hurt while unseen | 14 m pulse; hidden things show for 5 s | Eye |

- The warlock starts with Ember Bolt and Spirit Sight. Force and Frost are found, each in a room whose only exit needs the new spell. The way in closes behind the player and opens again only after they leave by using the spell, die, or reload, so nobody is locked out.
- Spirit Sight has its own button so the player never gives up the attack spell in a fight to see. It is a pulse, not a mode, so the game is not played through a purple filter.
- Every spell is a movement that can be told from afar: Ember a thrust of the staff from beside the shoulder, Force a wide swing from the right to the left, Frost a blow of the staff on the ground. Light gathers at the orb until the spell leaves, and it goes where the reticle is at that moment.
- A cone affects every monster in it, but of the things that stand still only the one under the reticle, so nobody changes a puzzle by accident in a fight.
- Aiming is free, with a centre reticle. Projectiles bend by up to 4°* towards an enemy near the reticle. No lock-on with a mouse.

### Teaching without text

- Everything a spell affects has that spell's shape carved on it, plus a material cue: soot and dry vines (Ember), floor grooves (Force), drips and still water (Frost), a closed eye (Sight).
- The reticle takes the selected spell's shape when it is over something that spell affects.
- The wrong spell gives a dull fizzle, never silence.
- **Hidden things are the exception.** Until Sight reveals them they have no carving, no reticle change, no reaction and no fizzle, but soot, as on any wall. Hidden false walls are solid and hidden steps are not. Otherwise sweeping the reticle along a wall would find them.

## 5. Secrets

Every secret has a clue that can be noticed **without** guessing. Requirements for each one:

1. A clue in the world: a circle, jade flecks in the mortar, a broken symmetry, or a draught moving dust and leaves.
2. A hum within 8 m*, higher in pitch as the player gets closer, with a caption for those who play without sound.
3. A reaction to Spirit Sight.

| Tier | What it takes |
|---|---|
| Seen | The clue shows in normal view; one spell opens it |
| Sensed | A hum or draught leads to it; Sight shows what it is |
| Deduced | A clue in one place solves something in another |

### The ten

| # | Zone | Secret | Tier | Needs | Idea |
|---|---|---|---|---|---|
| 1 | Approach | The Thin Wall | Sensed | Sight | A dead end that hums. Sight dissolves the wall for a while. Teaches Sight, so it alone has a closed-eye carving |
| 2 | Approach | The Still Pool | Seen | Frost | An alcove across water beside the first shrine. Return with Frost |
| 3 | Plaza | The Twin Bowls | Seen | Ember | Two unlit braziers on either side of a carved circle |
| 4 | Plaza | The Crooked Calendar | Deduced | Force | Four stones in straight grooves make a picture that is wrong. The right one is on a mural in the Cenote |
| 5 | Jungle Court | The Leaning Stone | Sensed | Sight, Force | Leaves drift out of a solid wall. Sight shows a block in a groove under the moss |
| 6 | Jungle Court | The Hollow Tree | Seen | Ember | One dry vine among the living ones |
| 7 | Cenote | Behind the Falling Water | Sensed | Frost | A hum from the waterfall. Sight shows the opening behind it; Frost holds the water still |
| 8 | Cenote | The Unseen Steps | Sensed | Sight | A gap with a hum on the far side. Sight shows the steps for as long as it lasts |
| 9 | Pyramid | The Quiet Spikes | Seen | Frost | A circle in a sunken floor with stairs, behind a bed of raised spikes too dense to enter. Frost drives them down for 8 s |
| 10 | Pyramid | The Dark Row | Deduced | Ember | Five braziers to light in order. The order is carved in the Jungle Court. A wrong one puts them all out |

### Puzzles cannot be spoiled

- In a puzzle where blocks make a pattern, every groove can be reached from both ends, so a block can always be pushed back. A block that opens a passage locks in place once pushed.
- A hidden block stays revealed once it has been moved.
- Unsolved puzzles go back to their start on resting, death and reload. Solved ones stay solved, and an opened secret stays open.
- If the spikes of secret 9 rise again too early, they give their usual warning, cost 2 health and return the player to the stairs.

### Finding one

- A rising 1.2 s chord, a burst of jade, and the counter goes up. The game does not stop.
- Each gives one **jade shard** and one piece of the mural on the Plaza wall, which tells the story without words.
- At 3, 6 and 9 shards the warlock grows stronger: +1 health, +25 mana*, +1 health. Shards are counted, not spent. The tenth opens the Sun Door.

### Progress and hints

- Shrines and the journal show how many secrets a zone has and how many are found. Never where.
- When the guardian is beaten, every shrine offers **Listen**: a wisp flies to the room of one unfound secret in that zone. It never shows the solution. Since the ending needs all ten, no player should be stuck without help. Settings can turn Listen on from the start, or off.

## 6. Monsters

All have dark stone bodies and bone-white masks. Eyes turn red only while an attack is winding up.

| Monster | Health* | Speed* | Attack | Wind-up* | Answer |
|---|---|---|---|---|---|
| **Jaguar Husk** | 70 | 6.5 m/s, rushing 8.5 | **Pounce** out of its circle, along a lane 5 m long* and 1.4 m wide*, 1 damage. **Rush** from afar: it runs straight at the player and leaps out of the run, along a lane of 7 m*. In both the lane turns after the player during the first half of the wind-up, slowly; then it stays | 0.4 s | Roll through when the wind-up is nearly over, or run aside in time; Force interrupts it. Shoot it from near, or while it recovers: it dodges Ember |
| **Obsidian Sentinel** | 80 | 1.5 m/s | Slam in a 3 m cone, 1 damage. Its front blocks damage | 0.9 s | Turn it with Force, or roll behind it; hit the core on its back |
| **Mask Wraith** | 20 | 3 m/s | Bolt at 14 m/s, 1 damage | 0.7 s | Sight makes it vulnerable. It shimmers while charging, so it is fair without Sight |
| **The Guardian** | 180 | Stays in place | A stone head and two hands: slam, sweep, volley | 1.0 to 1.2 s | See below |

Two more are chosen by the owner and get their bodies ahead of their rules. The numbers are first guesses, and where they appear is decided with the zones (PLAN, 3.4 and 3.5):

| Monster | Health* | Speed* | What it does | Wind-up* | Answer |
|---|---|---|---|---|---|
| **Feathered Serpent** | 90 | 5 m/s, in deep water only | Rears out of the water and bites along a lane 5 m long* and 1.2 m wide*, over the bank, 1 damage. After a miss its head lies on the bank for 1.2 s* | 0.8 s | Roll aside, then hit the head on the bank. Frost on its water catches it in the ice, where it can neither dive nor bite |
| **Faceless Priest** | 40 | 2 m/s, backing away 3 | Never attacks. It keeps 8 to 12 m* away and raises beaten monsters up to 12 m* from it | 1.8 s | Reach it first. Any harm, or Force, breaks off the raising |

- The serpent must never be the only way that water is frozen or crossed, and the priest can raise a monster only while the fight lasts: a seal that has opened stays open.
- At most two monsters attack at the same moment; the others circle.
- When a jaguar has just found the player it mostly rushes (80%*), later sometimes (40%*), also while it has to run after somebody (70%* in each second), and never from nearer than 5 m*. Otherwise it circles for 1 to 2.5 s* at 3 m/s* before it pounces, and for at most 0.75 s* more once it is hurt.
- While it runs or circles, a jaguar may hop out of the way of what is about to hit it and burns, aside when it comes and ahead when it circles: rarely from 4 m away (15%*), mostly from 11 m on (75%*), and not again for 1.7 s*. Never during an attack or while it recovers or staggers, so a missed attack is always a chance to hit it.
- Monsters stay in their own region and lose interest when the player leaves, unless they are hurt. Then they hunt whoever did it at once, up to 12 m* outside of the region, and circle only for a moment. After 6 s* without a hit or a sight of the player they go home, where they are healthy again. They jump down from edges of up to 2 m*, but never attack in the air.
- Combat is half of the game, so it cannot simply be run past: each wing's spell room and at least one secret per zone from the Plaza on stay sealed until the monsters guarding them are beaten. Once opened, that seal stays open.

**The Guardian** uses everything the player has learned: Frost slows a slamming hand so it sticks in the floor, Force knocks the stuck hand away, and Ember burns the exposed head. Sight is not needed. A slam comes every 8 to 10 s*, with sweeps and volleys to dodge in between while mana refills, and a stuck hand gives an opening of 4 s*. Frost and Force cost 55 mana, which leaves three Ember Bolts out of 100 mana or five out of 125: six openings, or four. A full fight should take 1.5 to 2.5 minutes*. There is one phase, but the sweeps and volleys come faster below half health.

## 7. Traps

| Trap | What gives it away | Warning* | Frost |
|---|---|---|---|
| Dart wall | Holes in the wall, a raised floor plate | 0.4 s | Freezes the holes shut |
| Spike floor | Holes in the tiles with tips showing. Fixed 2.4 s cycle | 0.5 s | Drives spikes down and holds them for 8 s |
| Collapsing floor | Cracked, lighter tiles | 0.8 s after the first step | No effect |

- **Red means now.** Red is used only for something that hurts within about a second. A red shape on the ground is exactly the area that will be hit, and it fills up until the hit lands.
- Every trap can be seen before it triggers. Nothing kills from full health in one hit.
- Traps hurt monsters too: 20 damage*.

## 8. The first area: the Quiet City

```
                    [ Sun Door: all ten shards ]
                                |
                        [ 5 Pyramid ]  guardian
                                |  needs Force and Frost
[ 3 Jungle Court ] ---- [ 2 Plaza ] ---- [ 4 Cenote ]
  gives Force                  |           needs Force, gives Frost
  needs Ember           [ 1 Approach ]
```

| Zone | Mood | Fights* | New |
|---|---|---|---|
| 1 Approach | Jungle stair, pyramid in the distance | 1 jaguar | Ember, roll, Sight, shrine |
| 2 Plaza | Open, golden, late afternoon; the hub | 2 jaguars | Choice of paths, the mural |
| 3 Jungle Court | Green shade, a giant tree | Jaguars, then a sentinel | **Force**, collapsing floor |
| 4 Cenote | Cold light on deep water | Wraiths, then wraiths with a jaguar | **Frost**, hidden steps |
| 5 Pyramid | Dark, lit by the braziers you light | Mixed groups, the guardian | Everything together |

The main path is in order, so difficulty can be tuned. Secrets 2, 4 and 10 reward going back or remembering. Each wing ends with a short way back to the Plaza, and each zone has a shrine.

### The first five minutes

| Time | What happens |
|---|---|
| 0:00 | A jungle stair, the pyramid framed ahead. Prompts for moving fade once used |
| 0:30 | A vine curtain beside a sooty bowl. Ember burns it |
| 1:00 | A corridor with a dart wall teaches the roll |
| 1:40 | A humming dead end and a closed-eye carving: Sight, and secret 1 |
| 2:30 | The first shrine shows that this zone has one more secret |
| 3:00 | One jaguar in a small court |
| 4:00 | The Plaza opens up, with paths marked by spell shapes |

## 9. Controls and camera

| Input | Action |
|---|---|
| WASD, mouse | Move, look |
| Left button | Cast the selected spell |
| Right button | Spirit Sight |
| Space | Roll |
| Shift | Sprint (hold or toggle) |
| 1 to 3, wheel | Choose an attack spell |
| Q | Previous spell |
| E | Use |
| R | Heal |
| Tab, Esc | Journal, pause |

All keys can be changed. In a browser:

- Esc releases the mouse, so the game pauses whenever the mouse is released, for whatever reason.
- Resuming needs a click, and the browser may refuse for about a second after Esc, so the game tries again instead of failing.
- What was pressed before or during a pause is forgotten, and the click that resumes casts nothing. Keys that are still held count again at once, sprinting too.
- The game opens with "click to start", because neither sound nor mouse capture may begin before a click.
- Keys are read by position, not by character. Ctrl cannot be assigned, since Ctrl+W closes the tab.

**Camera:** pivot 1.5 m high, 4.5 m behind, 0.6 m to the right; vertical field of view 60° (50 to 80); the view tilts up to 35° upwards and 60° downwards. It moves in at once when something is in the way, since any delay would show the inside of a wall, and out slowly (0.4 s). The warlock fades below 1 m, but never fully, so that players keep seeing where they stand.

## 10. Screens and accessibility

- **Screens:** title, settings, pause, journal (secrets per zone, mural), death, area complete.
- **In play:** health, mana and heal charges bottom left; spells bottom centre; reticle; boss bar; secret counter after the first find; zone name on entry.
- **Not shown on purpose:** minimap, objective markers, damage numbers, any pointer to a secret.
- **In the MVP:** changeable keys, mouse sensitivity and invert, field of view, text up to 150%, captions for gameplay sounds, sliders for screen shake and flashes, separate volumes, shape as well as colour for every spell and warning, pause at any time.

## 11. Later

Storm (chains between enemies, powers old machines; cut because it needs its own wing and is the least distinct of the five), rolling stone, gamepad, more areas in other styles, touch, a harder mode.
