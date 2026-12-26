# Art direction

Sun-bleached stone at golden hour above; cold dark water and firelight below. The ruins feel abandoned but still switched on. **Magic is the only saturated thing in the world, so every glow means something.**

All numbers are starting values. The stress scene of milestone 0 uses the light, fog and after-effects of section 3 with stand-in shapes; task 2.8 in the [plan](PLAN.md) proves the look on one finished corner before the rest is built.

## 1. Palette

| Use | Colour | Reserved for |
|---|---|---|
| Limestone light, mid, dark | `#C9B690` `#9A8869` `#5F5546` | Anything to walk on or climb |
| Basalt | `#33323C` | Monsters, things that cannot be broken |
| Foliage deep, lit | `#2E4F35` `#7C9A4A` | Dull on purpose, so jade stands out |
| Sky top, horizon | `#4F86A8` `#F4C58A` | |
| Fog: plaza, jungle, indoors | `#E0BC8C` `#3E5C4C` `#141826` | |
| Shadow tint | `#2A2542` | Shadows are purple-blue, never black |
| Ember, triangle | `#FF8A1F` | |
| Spirit Sight, eye | `#A66BFF` | |
| Force, broken ring | `#F5EFDC` | Plus a ripple in the air |
| Frost, hexagon | `#7FD4FF` | |
| **Danger** | `#FF2338` | Only "this hurts within a second". No red plants, cloth or decoration |
| **Secret and reward** | `#2EE6A8` | Only secrets, shrines, shards, progress |

Spells, danger and rewards always have a shape or movement as well as a colour.

## 2. Shapes

- **World:** stepped, heavy, horizontal, walls leaning in 5 to 8°. Stepped frets and square spirals. No arches or domes.
- **Monsters:** sharp triangles.
- **Secrets:** a complete **carved circle**. No other carving is a complete circle, so one in the stone is always a clue. Force's mark is a ring clearly broken by a wide gap. The rule is about carvings: bowls are square or stepped where possible, and round objects are never framed like a carving.
- Carvings are invented geometric forms, never real glyphs.

## 3. Light and fog

| Zone | Light | Fog |
|---|---|---|
| Approach, Jungle Court | Sun at 60%, moving leaf shadows | 12 to 60 m, green. The distant pyramid is a separate backdrop without fog |
| Plaza | Sun 25° high, `#FFD9A0`; sky fill `#8FB4D0`, ground `#6B5A3E` | 35 to 140 m, gold |
| Cenote | One cold shaft from above, moving water light | 8 to 40 m |
| Pyramid | Almost no ambient light; braziers with 8 m reach | 6 to 30 m, dark blue |

- Only the sun or the Cenote's shaft casts real shadows: one 2048 map covering 40 m around the player. Indoors, characters have a soft blob underneath.
- A fixed pool of 4 point lights, spells included, given to the nearest sources; other lit braziers only glow. The number of lights never changes while playing, because that rebuilds the shaders and stutters.
- After-effects: half-resolution bloom on glowing things, filmic tone mapping, then one pass for vignette, colour and edge smoothing. No screen-space ambient occlusion, depth of field or motion blur: too costly on integrated graphics.

## 4. Keeping it from looking like grey boxes

In order of value:

1. Darkened corners and bases, bleached tops, baked into vertex colours.
2. Every edge chamfered, corners moved by 1 to 3 cm, walls leaning.
3. Variation per piece: colour by ±6%, quarter turns, a missing or shifted block.
4. Broken outlines: stepped tops, collapsed corners, rubble, leaning columns.
5. Warm light against cool shadow, with fog, so each view has three clear bands of brightness.
6. Moss, roots, grass, pebbles and leaves where surfaces meet.
7. Carved bands along cornices and door frames.
8. One shared stone grain texture over everything.
9. Dust, light shafts, drifting leaves, heat above braziers.
10. One landmark per zone that is visible from most of it.

**No zone is finished without 1, 5 and 10.**

## 5. Characters

> **Being changed (2026-12-24).** The owner wants people instead of puppets, about as detailed as in **Gothic 3**, and natural movement before detail. Three bodies are being compared: see the trial in [PLAN.md](PLAN.md). Until one is chosen, what follows describes the present warlock.

| Who | Outline | Made from |
|---|---|---|
| Warlock | Tall pointed hood, short uneven cape, staff with a floating orb. Robe `#2B2F5A`, trim `#E8DCC0`, against warm stone | The mage of KayKit's Adventurers pack (CC0), recoloured, with a code-built hood and staff |
| Jaguar Husk | Low, long, gaunt and dark, shoulder blades above the back, oversized bone-white mask; in the wind-up flat on the ground with the tail straight up | Our own skinned body, sculpted and moved by code (`render/characters/beast/`). |
| Obsidian Sentinel | 2.4 m slab, leaning ahead behind a block shield with stepped frets; a small bone-white mask low between spiked shoulders, one long arm that ends in a stone fist; pale cracked core on its back. In the wind-up the shield is swung aside and the fist held high | Our own skinned body of rigid stones, built and moved by code (`render/characters/sentinel/`). Not in the game yet |
| Mask Wraith | Tall, calm, bone-white mask with a crown of splinters, floating over dark torn cloth that ends in points above the ground; in the wind-up it rises and spreads its long sleeves like a kite | Our own skinned body, made and moved by code (`render/characters/wraith/`). Not in the game yet |
| Guardian | Giant stone head with a cracked bone-white mask and a crown of spikes above the stones of its neck; two floating hands of separate stones, 2.2 m long; two bowls of fire at its feet | Our own body, sculpted and moved by code (`render/characters/guardian/`). Not in the game yet |

- Each character is one merged mesh, with moving parts driven by bones, so it costs one draw call and one more for its shadow. The wraith takes a third while it is not seen.
- The orb and the robe's hem glow in the selected spell's colour, so the player can see the choice without looking at the HUD.
- Pack characters lose their own textures and use the world's material and palette, with a light rim and slightly larger heads and hands.
- Only assets with a clear free licence, listed with source and licence in `public/assets/CREDITS.md`.

### Where the characters come from (decided in task 0.6, 2026-12-24)

- **Warlock: `makehuman`**, chosen by the owner from three bodies (PLAN, the trial): MakeHuman's face and hands in our robe, on our skeleton. Walking, running and falling are clips of a pack, moved onto that skeleton; the three spells, the drink, the roll backwards and the arm that carries the staff are our own, made by `tools/assets/heroes/motion/`. The staff hangs low at the side on the run and swings with the arm, a little late, because it is heavy. While casting, the chest stays on the aim and the legs walk where they have to, sideways and backwards too. The flask is amber. The other two bodies, and the pack's `Mage.glb` that the game began with, stay behind `?hero=` to try things on. `npm run strips -- makehuman` saves the movements to `shots/`.
- **Jaguar Husk: our own body and movement.** No rigged big cat was found with a clear free licence and an attack, so the body is made by `tools/assets/beast/` and has no clips: `render/characters/beast/` works out every picture from the phase, its length, the speed and the direction, which keeps wind-up and pounce exactly on the rules' timing. It walks, trots and gallops with the footfalls of real cats, slides out of the gallop into its crouch, hops aside off the paws of one side, and paws that carry stay where they landed. Its eyes light up red (`#FF2338`) only in the wind-up. `npm run strips:beast` saves its movements to `shots/`.
- **Obsidian Sentinel: our own body and movement.** `tools/assets/sentinel/` builds it of separate stones, one bone for each corner, with round stones in the joints so that nothing opens. There are no clips: `render/characters/sentinel/` works out every picture like the jaguar's. The weight goes over to one leg before the other is hauled ahead, feet that carry stay where they landed, the fist hits the ground 3 m ahead exactly when the strike ends and sticks there, and in death every stone falls by itself. Its eyes are red (`#FF2338`) only in the wind-up; its core glows in pale stone, brighter while it can be hurt. `npm run strips:sentinel` saves its movements to `shots/`.
- **Mask Wraith: our own body and movement**, made by `tools/assets/wraith/`. Nobody is inside, so it hangs from its mask: `render/characters/wraith/` moves the mask by phase, and cloth and sleeves are worked out as real threads that are dragged after it. Until Spirit Sight shows it there are only a few drifting shards and a faint haze; in the wind-up a calm veil shows all of it, darker than bright stone and lighter than dark, and its eyes light up red. It never flickers, since that can bring on a seizure. `npm run strips:wraith` saves its movements to `shots/`.
- **Guardian: our own body and movement**, made by `tools/assets/guardian/`: every stone follows one bone, and there are no clips. `render/characters/guardian/` works out every picture from what each hand does and for how long (`blows.ts`, which the rules will share, and `state.ts`), so a slam lands on the floor in the tick in which its wind-up ends. The eyes light up red (`#FF2338`) only while a blow winds up; the mask opens over pale stone, the brightest thing in the room, when the head can be burned, and black cracks come out of it below half health. The pyramid is dark, so it brings its own light: two stone bowls in the front of its plinth catch fire as it wakes up, flare when a blow lands and go out with it. That fire is one `Glow` for `Lighting.update`; the light edge of this body is stronger than that of others, and the floor throws some of the light back at its palms. Head and raised hand stand out from the wall by at least 1.4 to 1 at 8 and 12 m. `npm run strips:guardian` saves its movements to `shots/`.

## 6. Effects

| Spell | Cast and travel | What the world does |
|---|---|---|
| Every spell | While the staff is raised, light grows at the orb and draws in small marks of the spell | |
| Ember | Orb flares for 0.15 s; a glowing shard with a trail | Scorch mark; braziers light, and stay lit unless a puzzle puts them out; vines blacken and curl for 1 s |
| Spirit Sight | A violet sphere grows to 14 m in 0.6 s | Hidden things show as violet lines that turn solid; false walls ripple and clear |
| Force | A sweep of the staff; a pale widening ring | Dust; blocks grind along one cell |
| Frost | The staff strikes the ground; a short spray of flakes | Rime spreads; water becomes a pale sheet that cracks for its last 3 s |

### Hits and danger

- **Danger on the ground:** a red shape of the exact area, filling from the middle; the hit lands when it is full. Each wind-up has its own sound from the same moment.
- **Roll:** the warlock becomes a flat glowing outline with two afterimages for exactly the invulnerable time. Rolling through an attack makes a soft whoosh, with a few short lines at the feet: the attacker stays in sight.
- **Player hit:** 5 ticks of hit-stop, white flash, dark edges of the screen for 0.3 s (not red, which is for what is about to hurt), short shake, then blinking while invulnerable.
- **Monster hit:** 2 ticks of hit-stop, flash, sparks in the spell's colour, a small health bar for 3 s. A killed one falls, lies for a moment and crumbles to dust.

Shake and flashes follow the sliders in settings.

## 7. Text and icons

One inscription-like typeface with an open licence for titles, a plain sans-serif for the rest, at least 16 px. Icons are 2 px line drawings.

## 8. Budgets

| | Limit |
|---|---|
| Kit piece / prop / plant cluster | 300 / 500 / 100 triangles |
| Warlock / monster / guardian | 12,000 / 8,000 / 12,000 triangles. These numbers are for now: task 0.8 decides. The builders of our own monsters make lighter ones on demand |
| In view, from every review camera | 350,000 triangles, 150 draw calls, shadows included |
| Texture memory: textures and the shadow map | 128 MB |
| First download | 15 MB compressed |

Pixel ratio is capped at 1 by default, with resolution scaling between 0.7 and 1.

The buffers of the after-effects depend only on the size of the picture and come on top: about 18 MB at 1920 × 1080. `?perf` shows them on their own line.

The browser test checks triangles, draw calls, texture memory and download size against these limits. The stress scene fills more than 90% of draw calls, triangles and texture memory in the view behind the player.

## 9. How the look is reviewed

`npm run shots` saves a fixed set of camera views per zone. A reviewer who did not build the zone checks them against sections 1 to 4: can you tell at a glance where to walk, what is dangerous and what is a clue? The owner signs off each zone.
