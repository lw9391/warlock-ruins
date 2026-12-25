"""Builds the Obsidian Sentinel entirely by code and writes public/assets/characters/sentinel.glb.

    python tools/assets/sentinel/build.py [--triangles 7900] [--to file.glb]"""

import argparse
import importlib.util
import os
import sys

FOLDER = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(FOLDER, "../../.."))
BEAST = os.path.join(FOLDER, "../beast")
sys.path[:0] = [FOLDER]
sys.path.append(BEAST)

import bpy
import numpy as np

import body
import face
import layout
import pictures
from joints import bones
from stones import area, unit

# What the jaguar's builder does for any body: objects, pictures, limits and the file.
_spec = importlib.util.spec_from_file_location("beast_build", os.path.join(BEAST, "build.py"))
beast = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(beast)

OUTPUT = os.path.join(ROOT, "public/assets/characters/sentinel.glb")
FARTHEST = 1.9                      # metres from the core over which cracks run when it dies
DARK_COARSER = 0.55                 # by how much what lies in the dark is painted more coarsely


def hidden(ring, stone, others):
    """Whether a facet lies inside other stones of the same bone, which never part from it."""
    middle = ring.mean(0)
    points = np.concatenate([ring * 0.98 + middle * 0.02, ring * 0.5 + middle * 0.5, middle[None]])
    inside = np.zeros(len(points), bool)
    for other in others:
        if other is not stone:
            inside |= other.depth(points) < -0.001
    return inside.all()


def facets(detail):
    """Every flat facet that can be seen: (ring of corners, normal, stone or -1), its kind and bone."""
    stones = body.sentinel(detail)
    by_bone = {}
    for stone in stones:
        by_bone.setdefault(stone.bone, []).append(stone)
    rows, kinds, of, bone = [], [], [], []
    for i, stone in enumerate(stones):
        for ring, plane in zip(stone.facets, stone.planes):
            if not hidden(ring, stone, by_bone[stone.bone]):
                rows.append((ring, plane[:3], i))
                kinds.append(stone.kind)
                of.append(i)
                bone.append(stone.bone)
    for kind, plates in zip((body.BONE, body.INSIDE, body.EYE), face.plates()):
        for plate in plates:
            rows.append((plate, unit(np.cross(plate[1] - plate[0], plate[2] - plate[0])), -1))
            kinds.append(kind)
            of.append(None)
            bone.append("head")
    return stones, rows, kinds, of, bone


def count(rows):
    return sum(len(ring) - 2 for ring, _, _ in rows)


def fitting(triangles):
    """As many chips and worn edges as the number of triangles allows."""
    low, high = 0.0, 1.0
    best = facets(high)
    if count(best[1]) <= triangles:
        return best
    best = None
    for _ in range(9):
        middle = (low + high) / 2
        tried = facets(middle)
        if count(tried[1]) <= triangles:
            low, best = middle, tried
        else:
            high = middle
    if best is None:
        raise SystemExit("Even without a single chip there are too many triangles")
    print(f"  {low:.0%} of the chips and worn edges")
    return best


def triangles_of(stones, rows, kinds, of):
    """Corners, normals, facet and patch of each triangle."""
    corners, normals, facet, patch, right, above, scale = ([] for _ in range(7))
    # What always lies in the dark needs no fine picture. All of one patch has the same scale.
    middles, ways = (np.array([value(row) for row in rows]) for value in (lambda row: row[0].mean(0), lambda row: row[1]))
    dark, darkness = pictures.in_corners(middles, ways, stones), {}
    for i, (ring, normal, _) in enumerate(rows):
        stone = None if of[i] is None else stones[of[i]]
        axes = np.eye(3) if stone is None else stone.axes
        side, to_right, to_top = layout.sides_of(normal, axes)
        finer = layout.FINER.get(kinds[i], 1.0) * (1 if stone is None else stone.finer)
        number = (len(stones) + kinds[i] if stone is None else of[i]) * 6 + side
        darkness.setdefault(number, []).append((area(ring), dark[i]))
        for j in range(1, len(ring) - 1):
            corners.append([ring[0], ring[j], ring[j + 1]])
            for table, value in ((normals, normal), (facet, i), (patch, number), (right, to_right), (above, to_top), (scale, finer)):
                table.append(value)
    unseen = {number: sum(size * shade for size, shade in seen) / sum(size for size, _ in seen) for number, seen in darkness.items()}
    scale = np.array(scale) * [1 - DARK_COARSER * unseen[number] for number in patch]
    return (*map(np.array, (corners, normals, facet)), tuple(map(np.array, (patch, right, above))), scale)


def glow(kind, corners):
    """What the material reads (render/characters/sentinel/material.ts): 1 for the eyes, 2 for the
    core, and for stone 3 and how far from the core it lies, along which cracks light up."""
    if kind == body.EYE:
        return np.ones(3)
    if kind == body.CORE:
        return np.full(3, 2.0)
    if kind in (body.BONE, body.INSIDE):
        return np.zeros(3)
    return 3 + np.clip(np.linalg.norm(corners - pictures.paint.HEART, axis=1) / FARTHEST, 0, 0.98)


def one_mesh(corners, normals, uv, glows, owner):
    names = sorted(set(owner))
    number = np.repeat([names.index(name) for name in owner], 3)
    every = np.repeat(normals, 3, 0)
    key = np.concatenate([corners.reshape(-1, 3), every, glows.reshape(-1, 1), number[:, None]], 1)
    _, first, faces = np.unique(np.round(key, 5), axis=0, return_index=True, return_inverse=True)
    item = beast.object_of("sentinel", corners.reshape(-1, 3)[first], faces.reshape(-1, 3))
    data = item.data
    if len(data.polygons) != len(corners):
        raise SystemExit("Blender dropped triangles")
    data.uv_layers.new(name="uv").data.foreach_set("uv", uv.astype(np.float32).ravel())
    data.attributes.new("_GLOW", "FLOAT", "POINT").data.foreach_set("value", glows.reshape(-1)[first].astype(np.float32))
    data.normals_split_custom_set(every.tolist())
    for i, name in enumerate(names):
        item.vertex_groups.new(name=name).add(np.nonzero(number[first] == i)[0].tolist(), 1.0, "REPLACE")
    return item


def skeleton():
    data = bpy.data.armatures.new("skeleton")
    item = bpy.data.objects.new("skeleton", data)
    bpy.context.scene.collection.objects.link(item)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.mode_set(mode="EDIT")
    for name, parent, at in bones():
        bone = data.edit_bones.new(name)
        # All point straight up, so that in the file none is turned.
        bone.head, bone.tail, bone.roll = at, at + np.array([0, 0, 0.05]), 0
        bone.parent = data.edit_bones[parent] if parent else None
    bpy.ops.object.mode_set(mode="OBJECT")
    return item


def build(most, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    print("Cutting stones", flush=True)
    stones, rows, kinds, of, bone = fitting(most)
    corners, normals, facet, patch, scale = triangles_of(stones, rows, kinds, of)
    print("Laying flat", flush=True)
    uv = layout.flatten(corners, normals, patch, scale)
    print("Painting", flush=True)
    colour, relief = pictures.paint_all(corners, normals, uv, facet, rows, kinds, (stones, of))
    glows = np.array([glow(kinds[i], places) for i, places in zip(facet, corners)])
    item = one_mesh(corners, normals, uv, glows, [bone[i] for i in facet])
    material = beast.material(beast.picture("sentinel_colour", colour, "sRGB"), beast.picture("sentinel_normal", relief, "Non-Color"))
    material.name = "sentinel"
    item.data.materials.append(material)
    beast.export(item, skeleton(), path)


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("--triangles", type=int, default=7900)
    options.add_argument("--to", default=OUTPUT)
    chosen = options.parse_args()
    build(chosen.triangles, os.path.abspath(chosen.to))
