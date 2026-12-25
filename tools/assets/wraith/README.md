# The Mask Wraith

One script makes the whole wraith: cloth, mask, hands, skeleton, skin and both pictures. Nothing in it
comes from anyone else, and the same script gives the same file again.

    python tools/assets/wraith/build.py                                   the file of the game
    python tools/assets/wraith/build.py --triangles 3000 --to small.glb   a lighter one

It is a Python script for Blender as a module, run by hand like the bodies in
[../heroes](../heroes/README.md), which says what to install. It shares some tools with the jaguar
([../beast](../beast/README.md)). It takes about fifteen seconds and stops if the file is over its
limits.

| File | What it does |
|---|---|
| `joints.py` | The bones, in metres: a net of 10 × 9 points for the cloth, the mask, arms, hands, fingers and torn ends. None has a parent and none is turned at rest, since the code of the game puts each where it belongs |
| `sheet.py` | The cloth as sheets that follow the net: body, cape and sleeves, with their tears and points |
| `visage.py` | The mask as flat plates, its crown of splinters, the hands of bone |
| `paint.py` | What cloth, bone and basalt look like at a point |
| `build.py` | Puts all of it together, paints both pictures, checks the limits and writes the file |

Coordinates in the Python files are (side, forward, up); in the file the left is +X, up +Y and it
faces +Z, with its lowest rag at 0. The code of the game lifts it off the ground.

**Limits**, checked again by `tests/wraith-file.test.ts`: one mesh, one material, 6,000 triangles, four
bones for each corner, one picture of colours and one of normals up to 1024 × 1024, 3 MB, no clips.

**Movement** is in `render/characters/wraith/`, and so is the material that hides the wraith until
Spirit Sight shows it. `npm run strips:wraith` saves strips of all movements,
`npm run strips:wraith -- film` a film of a fight, `npm run strips:wraith -- time` measures it. All of
it goes to `shots/`.
