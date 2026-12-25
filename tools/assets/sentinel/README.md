# The Obsidian Sentinel

One script makes the whole statue: stones, skeleton, skin and both pictures. Nothing in it comes from
anyone else, and the same script gives the same file again.

    python tools/assets/sentinel/build.py                                   the file of the game
    python tools/assets/sentinel/build.py --triangles 4700 --to small.glb   a lighter one

It is a Python script for Blender as a module, run by hand like the bodies in
[../heroes](../heroes/README.md), which says what to install. It shares the tools of the
[jaguar](../beast/README.md) for noise, pictures and writing the file. It takes about three minutes
and stops if the file is over its limits. With fewer triangles it leaves out chips and worn edges, the
smallest first; the stones themselves stay.

| File | What it does |
|---|---|
| `joints.py` | The joints, in metres. No bone is turned at rest, so the code of the game only ever deals with turns seen from the body |
| `stones.py` | A stone as a convex body: planes, of which chips and worn edges are planes too |
| `body.py` | The statue stone by stone, with the frets of the shield and the core |
| `face.py` | The mask as flat plates, and the eyes behind it |
| `paint.py` | What basalt, volcanic glass, carvings, bone and core look like at a point |
| `layout.py` | How the facets are laid flat |
| `pictures.py` | The two pictures: every pixel is asked where it lies on the stones |
| `build.py` | Puts all of it together, checks the limits and writes the file |

Coordinates in the Python files are (side, forward, up); in the file the left is +X, up +Y and it
faces +Z, with its feet at 0.

**What glows** is in the attribute `_GLOW` of each corner: 1 for the eyes, 2 for the core, and 3 to 4 for
stone, more the farther it is from the core, so that light can run along the pale seams.
`render/characters/sentinel/material.ts` reads it.

**Limits**, checked again by `tests/sentinel-file.test.ts`: one mesh, one material, 8,000 triangles,
one bone for each corner, one picture of colours and one of normals up to 1024 x 1024, 3 MB, no clips.

**Movement** is in `render/characters/sentinel/`. `npm run strips:sentinel` saves strips of all
movements, `npm run strips:sentinel -- film` a film of a fight; both go to `shots/`.
