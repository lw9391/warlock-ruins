"""Lays the stones flat in one picture and paints it. Every pixel is measured where it lies on the
body, from the same shapes that the body was moulded with. The two hands share their part."""

import bpy
import numpy as np
from scipy import ndimage

import paint
import pieces
from pieces import FLIP
from rock import gradient

bake = pieces.beast.bake
SIZE, SPREAD, MARGIN = bake.SIZE, 6, 0.0012
RELIEF_STEP = 0.0035
SHADE = 0.72                        # how much of the shade in corners is painted in
SHADE_TINT = np.array([0.95, 0.96, 1.10])
SMALLEST = 12                       # triangles of a patch, or it is joined to its neighbour
MASKS = ("mask_brow", "mask_l", "mask_r")


# ------------------------------------------------------------------------------ patches


def sides_of(triangles):
    table = {}
    for number, three in enumerate(triangles):
        for a, b in zip(three, np.roll(three, -1)):
            table.setdefault((min(a, b), max(a, b)), []).append(number)
    return table


def patches(triangles, normal, area):
    """Which patch each triangle is in: those that look the same way and hang together."""
    ways = np.concatenate([np.eye(3), -np.eye(3)])
    group = np.argmax(normal @ ways.T, 1)
    near = [[] for _ in triangles]
    for around in sides_of(triangles).values():
        if len(around) == 2:
            near[around[0]].append(around[1])
            near[around[1]].append(around[0])
    # A lonely triangle goes with those around it.
    for _ in range(4):
        for number, others in enumerate(near):
            votes = [group[other] for other in others]
            for vote in set(votes):
                if votes.count(vote) >= 2 and vote != group[number] and normal[number] @ ways[vote] > 0.25:
                    group[number] = vote
    while True:
        part = np.full(len(triangles), -1)
        parts = []
        for start in range(len(triangles)):
            if part[start] >= 0:
                continue
            part[start], queue, mine = len(parts), [start], [start]
            while queue:
                for other in near[queue.pop()]:
                    if part[other] < 0 and group[other] == group[start]:
                        part[other] = len(parts)
                        queue.append(other)
                        mine.append(other)
            parts.append(mine)
        moved = False
        for mine in sorted(parts, key=len):
            if len(mine) >= SMALLEST:
                break
            around = [group[other] for number in mine for other in near[number] if part[other] != part[number]]
            mean = (normal[mine] * area[mine, None]).sum(0)
            around = [other for other in around if mean @ ways[other] > 0.15 * np.linalg.norm(mean)]
            if around:
                group[mine] = max(set(around), key=around.count)
                moved = True
                break
        if not moved:
            return part


def flatten(rows):
    """For each piece the places of its corners in the picture."""
    points, triangles, seams, start = [], [], set(), 0
    finer, groups = [], []
    for piece in rows:
        own, faces = np.unique(np.round(piece.corners.reshape(-1, 3), 5), axis=0, return_inverse=True)
        faces = faces.reshape(-1, 3)
        across = np.cross(own[faces[:, 1]] - own[faces[:, 0]], own[faces[:, 2]] - own[faces[:, 0]])
        size = np.linalg.norm(across, axis=1)
        part = patches(faces, across / np.maximum(size, 1e-12)[:, None], size)
        for (a, b), around in sides_of(faces).items():
            if len(around) != 2 or part[around[0]] != part[around[1]]:
                seams.add((a + start, b + start))
        finer.append(piece.finer * np.array([_seen(piece, faces[part == i], own) for i in range(part.max() + 1)])[part])
        groups.append(part + (groups[-1].max() + 1 if groups else 0))
        points.append(own)
        triangles.append(faces + start)
        start += len(own)
    data = bpy.data.meshes.new("flat")
    data.from_pydata(np.concatenate(points).tolist(), [], np.concatenate(triangles).tolist())
    if len(data.polygons) != sum(map(len, triangles)):
        raise SystemExit("Blender dropped triangles")
    for edge in data.edges:
        edge.use_seam = tuple(sorted(edge.vertices)) in seams
    item = bpy.data.objects.new("flat", data)
    bpy.context.scene.collection.objects.link(item)
    data.uv_layers.new(name="uv")
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    _in_edit_mode(lambda: (bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.0), bpy.ops.uv.select_all(action="SELECT"),
                           bpy.ops.uv.average_islands_scale()))
    corners = np.concatenate(points)[np.concatenate(triangles)]
    uv = _even(_read(data), corners, np.concatenate(groups)) * np.concatenate(finer)[:, None, None]
    data.uv_layers["uv"].data.foreach_set("uv", uv.astype(np.float32).ravel())
    _in_edit_mode(lambda: (bpy.ops.uv.select_all(action="SELECT"),
                           bpy.ops.uv.pack_islands(rotate=True, margin=MARGIN, margin_method="FRACTION", shape_method="CONCAVE")))
    uv = _read(data)
    bpy.data.objects.remove(item)
    ends = np.cumsum([len(piece.corners) for piece in rows])
    return np.split(uv, ends[:-1])


def _seen(piece, faces, points):
    """How much of its picture a patch deserves: less where nobody looks."""
    corners = points[faces]
    way = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]).sum(0)
    way = way / np.linalg.norm(way)
    if piece.name in MASKS:
        return 0.35 if way[1] > 0.3 else 1.0
    if piece.bone in ("head", "jaw", "ear_l", "ear_r") or piece.name.startswith("crest"):
        return 0.55 if way[1] > 0.6 or way[2] < -0.6 else 0.7 if way[2] > 0.8 else 1.0
    return 0.75 if piece.name.startswith("course") and way[2] > 0.8 else 1.0


def _areas(uv):
    a, b = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    return (a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / 2


def _even(uv, corners, groups):
    """Every patch as large in the picture as on the body. One that could not be laid flat without
    being torn wide or folded over is looked at from its front instead."""
    across = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    real = np.linalg.norm(across, axis=1) / 2
    for group in range(groups.max() + 1):
        mine = groups == group
        flat = _areas(uv[mine])
        scale = np.sqrt(real[mine].sum() / max(np.abs(flat).sum(), 1e-12))
        stretch = flat * scale**2 / np.maximum(real[mine], 1e-9)
        if stretch.min() < 0.25 or stretch.max() > 3:
            first, second = bake.two_ways(bake.unit(across[mine].sum(0))[None])
            uv[mine] = np.stack([corners[mine] @ first[0], corners[mine] @ second[0]], -1)
        else:
            uv[mine] *= scale
    return uv


def _in_edit_mode(work):
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    work()
    bpy.ops.object.mode_set(mode="OBJECT")


def _read(data):
    uv = np.empty(len(data.loops) * 2, np.float32)
    data.uv_layers["uv"].data.foreach_get("uv", uv)
    return uv.reshape(-1, 3, 2).astype(float)


# ------------------------------------------------------------------------------ light and shade


def bends(shape, p, normal, reaches=(0.012, 0.035)):
    """How sharply a surface bends at a point, outwards and inwards, 0 to 1."""
    out, into = 0, 0
    for reach in reaches:
        out = np.maximum(out, np.clip((shape(p - normal * reach) + reach) / reach * 1.5 - 0.15, 0, 1))
        into = np.maximum(into, np.clip((reach - shape(p + normal * reach)) / reach * 1.5 - 0.15, 0, 1))
    return out, into


def shade(piece, rows, p, normal):
    """How little of the sky a point sees past its own and other stones."""
    total = 0
    reaches = (0.03, 0.08, 0.18, 0.36)
    low, high = p.min(0) - reaches[-1], p.max(0) + reaches[-1]
    # The plates of the mask open, and light falls on what is behind them.
    others = [other for other in rows if other.shape and not (other.name in MASKS and piece.name not in MASKS)
              and np.all(np.array(other.low) < high) and np.all(np.array(other.high) > low)]
    for reach in reaches:
        q = p + normal * reach
        nearest = np.full(len(p), float(reach))
        for other in others:
            inside = np.all((q > np.array(other.low) - reach) & (q < np.array(other.high) + reach), axis=1)
            if inside.any():
                nearest[inside] = np.minimum(nearest[inside], other.shape(q[inside]))
        total = total + np.clip(reach - nearest, 0, reach) / reach
    return np.clip(total / len(reaches) * 1.25, 0, 1)


def bumped(p, normal, height):
    first, second = bake.two_ways(normal)
    slopes = [(height(p + way * RELIEF_STEP) - height(p - way * RELIEF_STEP)) / (2 * RELIEF_STEP) for way in (first, second)]
    return bake.unit(normal - first * slopes[0][:, None] - second * slopes[1][:, None])


# ------------------------------------------------------------------------------ painting


def surface(piece, rows, place, game):
    """Colours and normals for points of one piece, in Blender's axes."""
    if piece.kind in (pieces.EYE, pieces.FLAME):
        return np.tile(paint.DARK, (len(place), 1)), game
    if piece.kind == pieces.CRACK:
        return np.tile(paint.CRACK, (len(place), 1)), game
    if piece.shape is None:
        colour = paint.BONE * 0.86 if piece.kind == pieces.TOOTH else paint.PALE * 0.8
        return colour * (1 + 0.16 * paint.noise(place, 0.07, 3))[:, None], game
    p, shape = place * FLIP, piece.shape
    for _ in range(3):
        distance = shape(p)
        near = np.abs(distance) < 0.04
        p[near] -= gradient(shape, p[near]) * distance[near][:, None]
    # Measured over a wide step, so that a chipped edge catches the light as a narrow, worn face.
    normal = bake.unit(gradient(shape, p, 0.003) + gradient(shape, p, 0.012))
    out, into = bends(shape, p, normal)
    if piece.kind == pieces.BONE:
        colour, height = paint.bone(p, normal, out)
    else:
        colour, height = paint.basalt(piece.name, p, normal, out, into)
    relief = bumped(p, normal, height)
    # The weak stone under the mask has to be seen from afar when the mask opens.
    deep = SHADE * (1 - 0.8 * paint.core(piece.name, p))
    colour = colour * (1 - deep * shade(piece, rows, p, normal))[:, None] ** (1 / SHADE_TINT)
    return colour, relief * FLIP


def paint_all(rows, uv):
    corners = np.concatenate([piece.corners for piece in rows])
    normals = np.concatenate([piece.normals for piece in rows])
    owner = np.concatenate([np.full(len(piece.corners), number) for number, piece in enumerate(rows)])
    flat = np.concatenate(uv)
    covers, shares = bake.pixels_of(flat)
    filled = covers >= 0
    number, share = covers[filled], shares[filled]
    place = np.einsum("nk,nkj->nj", share, corners[number])
    game = bake.unit(np.einsum("nk,nkj->nj", share, normals[number]))
    colour, normal = np.zeros((len(place), 3)), game.copy()
    for which, piece in enumerate(rows):
        mine = owner[number] == which
        if mine.any():
            colour[mine], normal[mine] = surface(piece, rows, place[mine], game[mine])
    print(f"  {filled.mean():.0%} of the picture is used")
    return corners, flat, number, game, filled, colour, normal


def bake_pictures(corners, flat, number, game, filled, colour, normal):
    relief = bake.in_picture(corners, flat, number, game, normal)
    colours, reliefs = np.zeros((SIZE, SIZE, 3)), np.tile([0.5, 0.5, 1.0], (SIZE, SIZE, 1))
    colours[filled], reliefs[filled] = np.clip(colour, 0, 1), relief
    distance, nearest = ndimage.distance_transform_edt(~filled, return_indices=True)
    run = (distance > 0) & (distance <= SPREAD)
    for picture in (colours, reliefs):
        picture[run] = picture[nearest[0][run], nearest[1][run]]
    colours[distance > SPREAD] = paint.BASALT
    return colours, reliefs


def bake_all(rows, uv):
    return bake_pictures(*paint_all(rows, uv))
