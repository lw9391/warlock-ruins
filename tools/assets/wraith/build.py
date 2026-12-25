"""Builds the Mask Wraith entirely by code and writes public/assets/characters/wraith.glb.

    python tools/assets/wraith/build.py [--triangles 3000] [--to file.glb]

Takes about fifteen seconds, most of them for the pictures."""

import argparse
import importlib.util
import os
import sys

FOLDER = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(FOLDER, "../../.."))
BEAST = os.path.join(FOLDER, "../beast")
# The jaguar's folder is searched last: this one has a `build` of its own.
sys.path[:0] = [FOLDER]
sys.path.append(BEAST)

import bpy
import numpy as np
from scipy import ndimage

import bake
import joints
import paint
import sheet
import visage
from fields import along, normals_of, smoothstep

_spec = importlib.util.spec_from_file_location("beast_build", os.path.join(BEAST, "build.py"))
beast = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(beast)

OUTPUT = os.path.join(ROOT, "public/assets/characters/wraith.glb")
MAX_TRIANGLES, MAX_BYTES, MOST_BONES = 6_000, 3 * 2**20, 4

MANTLE, CAPE, SLEEVE, INSIDE, BONE, SPLINTER, STONE, EYE = range(8)
# The picture is a square with sides of so many metres of cloth. For each piece: where its lowest corner
# lies in it, and how much finer than cloth it is painted. All splinters share one strip.
PICTURE = 2.20
LAYOUT = {(MANTLE, 0): (0.02, 0.02, 1.0), (CAPE, 0): (0.02, 1.27, 1.0), (SLEEVE, 0): (1.43, 1.16, 0.70), (SLEEVE, 1): (1.81, 1.16, 0.70),
          (BONE, 0): (1.45, 0.02, 2.05), (INSIDE, 0): (0.02, 1.83, 0.62), (SPLINTER, 0): (0.30, 1.83, 1.0), (STONE, 0): (0.45, 1.83, 1.0),
          (EYE, 0): (0.60, 1.83, 0.6)}


def parts_within(most):
    """All pieces, with the finest cloth that keeps the whole within so many triangles."""
    for fine in np.arange(1.0, 0.2, -0.05):
        parts = [*cloth_parts(fine), *hard_parts()]
        if sum(len(part["corners"]) for part in parts) <= most:
            return parts
    raise SystemExit(f"The wraith cannot be made of {most} triangles")


def cloth_parts(fine):
    sheet.start_afresh()
    rows = [(MANTLE, sheet.mantle(fine)), (CAPE, sheet.cape(fine)), (SLEEVE, sheet.sleeve(fine, 1)), (SLEEVE, sheet.sleeve(fine, -1))]
    for kind, cloth in rows:
        faces = cloth.triangles()
        points = cloth.points.reshape(-1, 3)
        # Which side is the outer one: away from the middle line of the figure, or of the arm.
        middle = cloth.points.mean(0, keepdims=True).repeat(len(cloth.points), 0).reshape(-1, 3)
        normal = np.cross(points[faces[:, 1]] - points[faces[:, 0]], points[faces[:, 2]] - points[faces[:, 0]])
        if ((points - middle)[faces[:, 0]] * normal).sum() < 0:
            faces = faces[:, [0, 2, 1]]
        # Smooth over the seam, where the same place has two corners.
        same, number = np.unique(np.round(points, 5), axis=0, return_inverse=True)
        smooth = normals_of(same, number.reshape(-1)[faces])[number.reshape(-1)]
        uv = np.stack([cloth.s, cloth.t], -1).reshape(-1, 2)
        sheet_place = np.stack([cloth.u, cloth.v, cloth.s, cloth.t], -1).reshape(-1, 4)
        yield dict(kind=kind, corners=points[faces], normals=smooth[faces], uv=uv[faces], sheet=sheet_place[faces], cloth=cloth,
                   follow={name: share.reshape(-1)[faces] for name, share in cloth.follow.items()})


def hard_parts():
    front, back, eyes = visage.plates()
    crown, stones = visage.crown()
    rows = [(BONE, front, "mask"), (INSIDE, back, "mask"), (EYE, eyes, "mask"), (SPLINTER, crown, "mask"), (STONE, stones, "mask")]
    for letter, sign in (("l", 1), ("r", -1)):
        for name, triangles in visage.hand().items():
            chosen = triangles * [sign, 1, 1]
            rows.append((SPLINTER, chosen if sign > 0 else chosen[:, ::-1], f"{name}_{letter}"))
    for kind, triangles, bone in rows:
        corners, normals, follow = beast.rigid(triangles, bone)
        if kind in (SPLINTER, STONE):
            uv = visage.strip(len(corners))
            if bone.endswith("_r"):
                uv = uv[:, ::-1]
        else:
            uv = around_the_face(corners)
        yield dict(kind=kind, corners=corners, normals=normals, uv=uv, follow=follow)


def around_the_face(corners):
    """The mask as if rolled off a pillar, so that its front stays in one piece."""
    side, forward, up = corners[..., 0], -corners[..., 1], corners[..., 2]
    return np.stack([np.arctan2(side, forward + 0.045) * 0.155, up], -1)


def lay_flat(parts):
    """Texture coordinates for every corner: every piece knows how it lies flat, and LAYOUT where."""
    first, seen, result = {}, {}, []
    for part in parts:
        kind = part["kind"]
        number = 0 if kind in (SPLINTER, STONE) else seen.get(kind, 0)
        seen[kind] = number + 1
        uv = part["uv"]
        low = first.setdefault((kind, number), uv.reshape(-1, 2).min(0))
        x, y, finer = LAYOUT[kind, number]
        size = (uv.reshape(-1, 2).max(0) - low) * finer
        if x + size[0] > PICTURE or y + size[1] > PICTURE:
            raise SystemExit(f"Piece {kind} does not fit into the picture: {size}")
        result.append(((uv - low) * finer + [x, y]) / PICTURE)
    return np.concatenate(result)


def two_slopes(corners, places):
    """Which way in space `s` and `t` grow on each triangle, both of length one."""
    first, second = corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]
    (a, b), (c, d) = (places[:, 1] - places[:, 0]).T, (places[:, 2] - places[:, 0]).T
    whole = a * d - b * c
    whole = np.where(np.abs(whole) < 1e-10, 1e-10, whole)[:, None]
    along_s = (first * d[:, None] - second * b[:, None]) / whole
    along_t = (second * a[:, None] - first * c[:, None]) / whole
    return bake.unit(along_s), bake.unit(along_t)


def paint_cloth(part, number, share, covered_to):
    """Colours and normals of the pixels of one sheet. `number`: the triangle of each."""
    places = np.einsum("nk,nkj->nj", share, part["sheet"][number])
    normal = bake.unit(np.einsum("nk,nkj->nj", share, part["normals"][number]))
    u, v, s, t = places.T
    rim_line = part["cloth"].rim
    rim = paint.near(np.stack([s, t], -1), [rim_line])
    kind = part["kind"]
    fold, covered = np.zeros(len(u)), np.zeros(len(u))
    if kind == MANTLE:
        fold = sheet.folds(u, v) / sheet.FOLD
        end = np.interp(u, *covered_to)
        covered = smoothstep(end + 0.55, end - 0.25, v) * smoothstep(0.6, 1.0, v)
    if kind == CAPE:
        fold = 0.6 * sheet.folds(u, v) / sheet.FOLD
    colour, height = paint.cloth(kind, s, t, fold, rim, covered)
    ways = two_slopes(part["corners"], part["sheet"][..., 2:])
    step = 0.0012
    for way, (ds, dt) in zip(ways, ((step, 0), (0, step))):
        slope = (height(s + ds, t + dt) - height(s - ds, t - dt)) / (2 * step)
        normal = normal - way[number] * slope[:, None]
    return colour, bake.unit(normal)


def paint_all(parts, uv):
    corners, normals = (np.concatenate([part[name] for part in parts]) for name in ("corners", "normals"))
    face, shares = bake.pixels_of(uv)
    filled = face >= 0
    number, share = face[filled], shares[filled]
    place = np.einsum("nk,nkj->nj", share, corners[number])
    game = bake.unit(np.einsum("nk,nkj->nj", share, normals[number]))
    colour, normal = np.zeros((len(place), 3)), game.copy()
    cape = next(part["cloth"] for part in parts if part["kind"] == CAPE)
    covered_to = (cape.u[:, 0], cape.v[:, -1])
    first = 0
    for part in parts:
        count = len(part["corners"])
        chosen = (number >= first) & (number < first + count)
        inside, kind, p = number[chosen] - first, part["kind"], place[chosen]
        first += count
        if kind <= SLEEVE:
            colour[chosen], normal[chosen] = paint_cloth(part, inside, share[chosen], covered_to)
        elif kind == BONE:
            edge, bevel = np.full(len(p), 1.0), normal[chosen]
            for a, b, mean in bake.edges_of_plates(part["corners"]):
                distance = along(p, a, b)[1]
                nearer = distance < edge
                edge = np.minimum(edge, distance)
                bevel = np.where(nearer[:, None], bake.unit(game[chosen] + mean * smoothstep(paint.BEVEL, 0, distance)[:, None]), bevel)
            colour[chosen], height = paint.bone(p, edge)
            normal[chosen] = bake.bumped(p, bevel, height)
        elif kind == INSIDE:
            colour[chosen] = paint.OLD * 0.42 * (1 + 0.2 * paint.noise(p, 0.03, 3))[:, None]
        elif kind == EYE:
            colour[chosen] = paint.DARK
        else:
            # Many splinters lie on the same strip, so only the place on it counts, and it is smooth.
            colour[chosen] = paint.splinters(np.einsum("nk,nkj->nj", share[chosen], part["uv"][inside]), kind == STONE)
    size = bake.SIZE
    colours, reliefs = np.zeros((size, size, 3)), np.tile([0.5, 0.5, 1.0], (size, size, 1))
    colours[filled], reliefs[filled] = np.clip(colour, 0, 1), bake.in_picture(corners, uv, number, game, normal)
    distance, nearest = ndimage.distance_transform_edt(~filled, return_indices=True)
    run = (distance > 0) & (distance <= bake.SPREAD)
    for picture in (colours, reliefs):
        picture[run] = picture[nearest[0][run], nearest[1][run]]
    colours[distance > bake.SPREAD] = paint.CLOTH
    return colours, reliefs


def skeleton():
    """Bones without any turn at rest, like the jaguar's, and none carried by another."""
    item = bpy.data.objects.new("skeleton", bpy.data.armatures.new("skeleton"))
    bpy.context.scene.collection.objects.link(item)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.mode_set(mode="EDIT")
    for name, at in joints.bones():
        bone = item.data.edit_bones.new(name)
        bone.head, bone.tail, bone.roll = at, at + [0, 0, 0.05], 0
    bpy.ops.object.mode_set(mode="OBJECT")
    return item


def whole(shares):
    """At most four bones for each corner, adding up to one."""
    order = np.argsort(-shares, axis=1)
    np.put_along_axis(shares, order[:, MOST_BONES:], 0, axis=1)
    shares[shares < 0.004] = 0
    return shares / shares.sum(1, keepdims=True)


def build(most, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parts = parts_within(most)
    count = sum(len(part["corners"]) for part in parts)
    print(f"{count} triangles: " + ", ".join(f"{len(part['corners'])}" for part in parts), flush=True)
    uv, kinds = lay_flat(parts), np.concatenate([np.full(len(part["corners"]), part["kind"]) for part in parts])
    print("Painting", flush=True)
    colour, relief = paint_all(parts, uv)
    corners, normals = (np.concatenate([part[name] for part in parts]) for name in ("corners", "normals"))
    names = [name for name, _ in joints.bones()]
    shares = np.zeros((count, 3, len(names)))
    first = 0
    for part in parts:
        for name, share in part["follow"].items():
            shares[first:first + len(part["corners"]), :, names.index(name)] = share
        first += len(part["corners"])
    shares = whole(shares.reshape(-1, len(names))).reshape(count, 3, -1)
    item = beast.one_mesh(corners, normals, uv, np.where(kinds == EYE, bake.EYE, -1), {name: shares[..., i] for i, name in enumerate(names)})
    item.name = item.data.name = "wraith"
    surface = beast.material(beast.picture("wraith_colour", colour, "sRGB"), beast.picture("wraith_normal", relief, "Non-Color"))
    surface.name = "wraith"
    # Torn cloth is seen from inside as well.
    surface.use_backface_culling = False
    item.data.materials.append(surface)
    low = corners[..., 2].min()
    if abs(low) > 0.03:
        raise SystemExit(f"The lowest tip is at {low:.3f}, not on the ground")
    beast.export(item, skeleton(), path)
    if count > MAX_TRIANGLES or os.path.getsize(path) > MAX_BYTES:
        os.remove(path)
        raise SystemExit("Over the limits of the wraith")


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("--triangles", type=int, default=5_000)
    options.add_argument("--to", default=OUTPUT)
    chosen = options.parse_args()
    build(chosen.triangles, os.path.abspath(chosen.to))
