# The warlock, and two other bodies for them

The owner picked the look of the main character by playing the same scene with three bodies, and chose
`makehuman`. The other two stay for experiments. Only the body differs: skeleton, movement, light, staff
and flask are shared.

| Name | Body | Clothes | Built by |
|---|---|---|---|
| `own` | Sculpted by code | Ours | `own/` |
| `makehuman` | MakeHuman (CC0), through MPFB | Ours | `makehuman/` |
| `quaternius` | Quaternius, Universal Base Characters | Quaternius, Modular Character Outfits | `quaternius/` |

`?hero=<name>` in the address shows one; without it the game shows `makehuman`. `?hero=pack` is the ready-made
warlock that the game began with, which has its own skeleton and clips. The target look is that of
**Gothic 3**: human proportions, plain shapes, and textures that carry skin, dirt and folds.

## What every body must keep to

| | |
|---|---|
| File | `public/assets/characters/heroes/<name>.glb`, at most 3 MB |
| Size | 1.7 to 2.1 m with the hood, feet at height 0, facing -Y in Blender, which is +Z in the file |
| Skeleton | Exactly the bones of `skeleton.json`, same resting pose. Mould the body to the skeleton, never the other way round |
| Mesh | One skinned mesh with one material, at most 12,000 triangles, at most 4 bones for each vertex |
| Textures | One colour and one normal picture, each at most 1024 × 1024. No roughness, metal or other maps |
| Colours | ART_DIRECTION, section 1: robe `#2B2F5A`, trim `#E8DCC0`, worn and dirty. No red and no jade |
| Staff | Not in the body. It is shared, and hangs from the bone `weapon_r` |
| Clips | None. `motion.glb` holds the skeleton and every clip |

The bones `robe_*` hang from the hips, two in a row at six places around the legs. Skirts of the robe
are bound to them, and code swings them. Trousers and boots under the robe follow the legs.

`common.py` loads the skeleton, exports, checks all of the above and takes pictures. `tests/heroes.test.ts`
checks the finished files again.

## Who changes what

Each body's builder touches only its own folder here and its own `.glb`. Everything else, this file,
`common.py` and `skeleton.json` included, changes only by agreement, because all of them depend on it.

## Running

The builders are Python scripts for Blender as a module (Python 3.13):

    pip install bpy==5.3.1 numpy==2.5.5 scipy==1.18.1 scikit-image==0.26.0

They are run by hand and are no part of `npm run check` or of the game:

    python tools/assets/heroes/own/build.py

`motion.glb` is made in the same way by `motion/build.py`, from packs of clips that are not in the
repository. For each pack, `motion/sources.py` names its bones and says which clips become ours and
what is changed in them. The script moves them to our skeleton, keeps the carrying foot in its place
and closes the right hand around the staff.

Some movements come from no pack. They are made from curves through a few keys, and `motion/body.py`
bends the limbs so that hands and feet are where they should be:

- `motion/gestures.py`: the three spells and the drink. One table for each says when the hands, the staff
  and the trunk are where. The staff must never point along the forearm, or the wrist turns right round.
  Lengths and moments are those of `game/spells.ts` and `game/tuning.ts`, so change them together;
  `tests/gestures.test.ts` fails otherwise.
- `motion/carrying.py`: the right arm with the staff while walking and running, over the pack's gaits.
- `motion/roll_back.py`: the roll backwards. It works out the rest from the keys: hips as high as the back on the ground wants them, feet and hand that stay
where they push, knees and elbows that bend around their hinges. It counts on the length and speed of
a roll in `game/tuning.ts`, so change them together; `tests/roll-back.test.ts` fails otherwise.

`npm run strips -- own` then shows every movement as a
row of pictures.

The skeleton comes from MakeHuman's `game_engine` rig: `make_skeleton.py`, which needs MPFB (commit
`30c159e`) installed as a Blender extension, as `makehuman/build.py` does. `BODY` in `common.py` holds the proportions it was made with.
