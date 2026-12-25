# The Guardian

One script makes the head, the stones of its neck, two bowls of fire and both hands: shape, skeleton, skin and both
pictures. Nothing in it comes from anyone else, and the same script gives the same file again.

    python tools/assets/guardian/build.py                                   the file of the game
    python tools/assets/guardian/build.py --triangles 7000 --to small.glb   a lighter one

It is a Python script for Blender as a module, run by hand like the bodies in
[../heroes](../heroes/README.md), which says what to install and whose shape tools (`own/shape.py`)
it shares; the tail of the work is that of the [Jaguar Husk](../beast/README.md). It takes about five
minutes and stops if the file is over its limits.

| File | What it does |
|---|---|
| `bones.py` | The joints, in metres. No bone is turned at rest. `placed` makes everything as large as in the game, at the very end |
| `rock.py` | Distance fields for broken stone: blocks, slabs, spikes, worn edges |
| `face.py` | Skull, jaw, headdress, side slabs, neck, bowls, eyes, lids, teeth and flames |
| `visage.py` | The three plates of the mask, and the cracks that come out of them below half health |
| `hands.py` | Palm, edge of the hand, wrist and the stones of the fingers. Only a left hand is made; the right one is its mirror image with another broken finger |
| `pieces.py` | Every stone with its bone, its material and its share of the triangles |
| `paint.py` | What basalt, bone, carvings, cracks and the pale stone behind the mask look like at a point |
| `atlas.py` | Lays every stone flat and paints the two pictures: each pixel asks the distance fields |
| `build.py` | Puts all of it together, checks the limits and writes the file |

Every stone is a piece of its own and follows one bone, so nothing ever bends. The carvings are
invented frets and square spirals: no signs of any people, and no complete circles.

`_GLOW` is 1 at the eyes and 2 to 3 at flames and embers, the more the brighter: the material in
`render/characters/guardian/load.ts` gives both their colours.

Coordinates in the Python files are (side, forward, up); in the file the left is +X, up +Y and it
faces +Z, with its lowest stone at 0.

**Limits**, checked again by `tests/guardian-file.test.ts`: one mesh, one material, 12,000 triangles,
one bone for each corner, one picture of colours and one of normals up to 1024 × 1024, 3 MB, no clips.

**Movement** is in `render/characters/guardian/`; what it needs to know from the rules is in
`blows.ts` and `state.ts` there. `npm run strips:guardian` saves strips of all movements,
`npm run strips:guardian -- film` a film of a fight; both go to `shots/`.
