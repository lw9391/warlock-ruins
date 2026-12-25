"""Paints the two pictures: every pixel is asked where it lies on the stones, and painted there."""

import bake                         # of the jaguar: pixels, bumps and normals as Three.js reads them
import numpy as np
from scipy import ndimage

import body
import paint
from fields import along, bump, smoothstep

SIZE = bake.SIZE
SPREAD = 5                          # pixels that colours run over the edge of their patch
SHADE = 0.58                        # how much of the shade in corners is painted in
SHADE_TINT = np.array([0.95, 0.96, 1.10])
REACHES = (0.02, 0.06, 0.15, 0.32)
ROUNDED = 0.006                     # metres from an edge within which the light goes round it


def in_corners(p, normal, stones):
    """How little sky a point sees, 0 to 1, with all stones as they stand at rest."""
    total = np.zeros(len(p))
    first, second = bake.two_ways(normal)
    ways = [normal] + [bake.unit(normal * 0.62 + side) for side in (first, -first, second, -second)]
    ways[1:] = [bake.unit(way + [0, 0, 0.15]) for way in ways[1:]]
    near = [np.repeat(np.array(REACHES)[:, None], len(p), 1) for _ in ways]
    for stone in stones:
        size = max(np.linalg.norm(ring - stone.centre, axis=1).max() for ring in stone.facets)
        close = np.nonzero(((p - stone.centre) ** 2).sum(1) < (size + REACHES[-1]) ** 2)[0]
        for i, way in enumerate(ways):
            for j, reach in enumerate(REACHES):
                near[i][j, close] = np.minimum(near[i][j, close], stone.depth(p[close] + way[close] * reach))
    for table in near:
        for row, reach in zip(table, REACHES):
            total += np.clip(reach - row, 0, reach) / reach
    return np.clip(total / (len(ways) * len(REACHES)) * 1.35, 0, 1)


def edges_of(rows):
    """For each flat facet the lines around it, and the normal beyond each of them. `rows`: corners in
    a ring, normal, and a number that facets of the same stone share."""
    beyond = {}
    for ring, normal, stone in rows:
        for a, b in zip(ring, np.roll(ring, -1, 0)):
            key = (stone, *sorted((tuple(np.round(a, 4)), tuple(np.round(b, 4)))))
            beyond.setdefault(key, []).append(normal)
    result = []
    for ring, normal, stone in rows:
        lines = []
        for a, b in zip(ring, np.roll(ring, -1, 0)):
            key = (stone, *sorted((tuple(np.round(a, 4)), tuple(np.round(b, 4)))))
            other = [n for n in beyond[key] if n @ normal < 0.9999]
            lines.append((a, b, other[0] if other else normal))
        result.append(lines)
    return result


def paint_all(corners, normals, uv, facet, rows, kinds, stones):
    """`facet`: which of `rows` each triangle belongs to; `kinds` and `stones` are those of the rows
    (the mask has no stone). Returns colour and normal picture, lowest row first."""
    face, shares = bake.pixels_of(uv)
    filled = face >= 0
    number = face[filled]
    place = np.einsum("nk,nkj->nj", shares[filled], corners[number])
    flat = normals[number]
    row = facet[number]
    tone = np.random.default_rng(17).random(len(rows))[row]
    edge, normal = np.full(len(place), 1.0), flat.copy()
    lines = edges_of(rows)
    order = np.argsort(row, kind="stable")
    starts = np.searchsorted(row[order], np.arange(len(rows) + 1))
    for i, around in enumerate(lines):
        mine = order[starts[i]:starts[i + 1]]
        if len(mine) == 0:
            continue
        near, bent = np.full(len(mine), 1.0), flat[mine].copy()
        for a, b, other in around:
            distance = along(place[mine], a, b)[1]
            sharp = np.clip((1 - other @ rows[i][1]) * 5, 0, 1)
            distance = distance / max(sharp, 0.02)
            bent += other * (0.8 * bump(distance, ROUNDED))[:, None]
            near = np.minimum(near, distance)
        edge[mine], normal[mine] = near, bake.unit(bent)
    colour, painted = np.zeros((len(place), 3)), normal.copy()
    kind = np.asarray(kinds)[row]
    of = np.array([-1 if stone is None else stone for stone in stones[1]])[row]
    for i, stone in enumerate(stones[0]):
        mine = np.nonzero(of == i)[0]
        if len(mine) == 0:
            continue
        p, n, e, t = place[mine], flat[mine], edge[mine], tone[mine]
        if stone.kind == body.CORE:
            colour[mine], height = paint.core(p, e, t)
        elif stone.kind == body.CARVED:
            colour[mine], height = paint.proud(stone, p, n, e, t)
        else:
            colour[mine], height = paint.rock(stone, p, n, e, t * (0.45 if stone.kind == body.SOCKET else 1), stone.kind == body.GLASS)
            if stone.kind == body.SOCKET:
                colour[mine] *= 0.62
        painted[mine] = bake.bumped(p, normal[mine], height)
    for which in (body.BONE, body.INSIDE):
        mine = kind == which
        colour[mine], height = paint.bone(place[mine], edge[mine])
        painted[mine] = bake.bumped(place[mine], normal[mine], height)
    colour[kind == body.INSIDE] *= [0.50, 0.47, 0.44]
    colour[kind == body.EYE] = paint.EYE
    print("  shade", flush=True)
    shade = in_corners(place, flat, stones[0])
    shade[(kind == body.EYE) | (kind == body.BONE)] *= 0.35
    shade[kind == body.CORE] *= 0.45
    colour *= (1 - SHADE * smoothstep(0.02, 1, shade))[:, None] ** (1 / SHADE_TINT)

    colours, reliefs = np.zeros((SIZE, SIZE, 3)), np.tile([0.5, 0.5, 1.0], (SIZE, SIZE, 1))
    colours[filled] = np.clip(colour, 0, 1)
    reliefs[filled] = bake.in_picture(corners, uv, number, flat, painted)
    distance, nearest = ndimage.distance_transform_edt(~filled, return_indices=True)
    run = (distance > 0) & (distance <= SPREAD)
    for picture in (colours, reliefs):
        picture[run] = picture[nearest[0][run], nearest[1][run]]
    colours[distance > SPREAD] = paint.BASALT * 0.7
    print(f"  {filled.mean():.0%} of the picture is used")
    return colours, reliefs
