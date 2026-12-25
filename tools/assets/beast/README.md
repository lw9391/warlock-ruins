# The Jaguar Husk

One script makes the whole animal: shape, skeleton, skin and both pictures. Nothing in it comes from
anyone else, and the same script gives the same file again.

    python tools/assets/beast/build.py                                   the file of the game
    python tools/assets/beast/build.py --triangles 5000 --to small.glb   a lighter one

It is a Python script for Blender as a module, run by hand like the bodies in
[../heroes](../heroes/README.md), which says what to install and whose shape tools (`own/shape.py`)
it shares. It takes about five minutes and stops if the file is over its limits.

| File | What it does |
|---|---|
| `skeleton.py` | The joints, in metres. No bone is turned at rest, so the code of the game only ever deals with turns seen from the body |
| `anatomy.py` | The body as distance fields: trunk by a table of sections, muscles, paws, tail, head |
| `mask.py` | The mask as flat plates, the eyes behind it, jaw, teeth and claws |
| `coat.py`, `bone.py` | What fur, worn stone, rosettes and the mask look like at a point |
| `bake.py` | The two pictures: every pixel asks the distance fields, so there is no second, finer mesh |
| `weights.py`, `patches.py` | Which bones each corner follows; how the surface is laid flat |
| `build.py` | Puts all of it together, checks the limits and writes the file |

Coordinates in the Python files are (side, forward, up); in the file the left is +X, up +Y and it
faces +Z, with its paws at 0.

**Limits**, checked again by `tests/beast-file.test.ts`: one mesh, one material, 8,000 triangles, four
bones for each corner, one picture of colours and one of normals up to 1024 × 1024, 3 MB, no clips.

**Movement** is in `render/characters/beast/`. `npm run strips:beast` saves strips of all movements,
`npm run strips:beast -- film` a film of a fight; both go to `shots/`.
