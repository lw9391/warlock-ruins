"""Builds the Guardian entirely by code and writes public/assets/characters/guardian.glb.

    python tools/assets/guardian/build.py [--triangles 11600] [--to file.glb]

Takes about four minutes."""

import argparse
import os
import sys

FOLDER = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(FOLDER, "../../.."))
sys.path[:0] = [FOLDER]

import bpy
import numpy as np

import atlas
import bones
import pieces

OUTPUT = os.path.join(ROOT, "public/assets/characters/guardian.glb")
MAX_TRIANGLES, MAX_BYTES = 12_000, 3 * 2**20
QUALITY = 88                        # of the JPEG pictures
# Pieces of the left hand that the right one does not copy: it has its own.
OWN = {"ring_3_l"}


def armature():
    data = bpy.data.armatures.new("guardian")
    item = bpy.data.objects.new("guardian_bones", data)
    bpy.context.scene.collection.objects.link(item)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.mode_set(mode="EDIT")
    for name, parent, place in bones.bones():
        bone = data.edit_bones.new(name)
        bone.head = place * pieces.FLIP
        # Straight up in Blender: then nothing is turned in the file.
        bone.tail = bone.head + bpy_vector((0, 0, 0.2))
        bone.roll = 0
        if parent:
            bone.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return item


def bpy_vector(values):
    from mathutils import Vector
    return Vector(values)


def in_the_game(piece, rows):
    """The corners of a piece in Blender's axes, in the place and the size that they have in the game."""
    of_hand = piece.bone in LEFT_HAND
    # Worn edges leave a gap to the floor, which would show at this size.
    gap = min(other.corners[..., 2].min() for other in rows if (other.bone in LEFT_HAND) == of_hand)
    return bones.placed(piece.bone, (piece.corners - [0, 0, gap]) * pieces.FLIP) * pieces.FLIP


def glow_of(piece):
    """What the material of the game reads for each corner: 1 for the eyes, 2 to 3 for fire."""
    if piece.fire is not None:
        return 2 + piece.fire
    return np.full((len(piece.corners), 3), float(piece.kind == pieces.EYE))


def both_hands(rows, uv):
    """All triangles: corners, normals, places in the picture, glow and bones."""
    out = []
    mirror = [-1, 1, 1]
    for piece, flat in zip(rows, uv):
        # Whatever belongs to a hand is moulded where the left one lies.
        left = piece.bone[:-1] + "l"
        if left not in LEFT_HAND or piece.bone == left:
            out.append((in_the_game(piece, rows), piece.normals, flat, glow_of(piece), piece.bone))
        if left in LEFT_HAND and piece.name not in OWN:
            corners = in_the_game(piece, rows)
            out.append((corners[:, ::-1] * mirror, piece.normals[:, ::-1] * mirror, flat[:, ::-1], glow_of(piece), left[:-1] + "r"))
    return out


LEFT_HAND = {name for name, _, _ in bones.bones() if name.endswith("_l") and name.split("_")[0] in ("palm", "edge", "wrist", *bones.FINGERS)}


def one_mesh(parts):
    """Corners that agree in everything but the picture are one vertex."""
    names = [name for name, _, _ in bones.bones()]
    corners = np.concatenate([part[0] for part in parts]).reshape(-1, 3)
    normals = np.concatenate([part[1] for part in parts]).reshape(-1, 3)
    uv = np.concatenate([part[2] for part in parts]).reshape(-1, 2)
    glow = np.concatenate([part[3] for part in parts]).reshape(-1)
    owner = np.concatenate([np.full(len(part[0]) * 3, names.index(part[4])) for part in parts])
    key = np.concatenate([np.round(corners, 5), np.round(normals, 4), glow[:, None], owner[:, None]], 1)
    _, first, triangles = np.unique(key, axis=0, return_index=True, return_inverse=True)
    item = pieces.beast.object_of("guardian", corners[first], triangles.reshape(-1, 3))
    data = item.data
    if len(data.polygons) * 3 != len(corners):
        raise SystemExit("Blender dropped triangles")
    data.uv_layers.new(name="uv").data.foreach_set("uv", uv.astype(np.float32).ravel())
    # The name that the material of the game reads (render/material.ts).
    data.attributes.new("_GLOW", "FLOAT", "POINT").data.foreach_set("value", glow[first].astype(np.float32))
    data.normals_split_custom_set(normals.tolist())
    for number, name in enumerate(names):
        mine = np.nonzero(owner[first] == number)[0]
        if len(mine) == 0:
            raise SystemExit(f"Nothing follows the bone {name}")
        item.vertex_groups.new(name=name).add(mine.tolist(), 1.0, "REPLACE")
    return item


def export(item, skeleton, path):
    item.parent = skeleton
    item.modifiers.new("skeleton", "ARMATURE").object = skeleton
    bpy.ops.object.select_all(action="DESELECT")
    item.select_set(True)
    skeleton.select_set(True)
    bpy.context.view_layer.objects.active = skeleton
    bpy.ops.export_scene.gltf(
        filepath=path, use_selection=True, export_animations=False, export_yup=True, export_attributes=True,
        export_image_format="JPEG", export_image_quality=QUALITY, export_all_influences=False,
        export_def_bones=False, export_tangents=False,
    )
    size, triangles = os.path.getsize(path), len(item.data.polygons)
    if size > MAX_BYTES or triangles > MAX_TRIANGLES:
        os.remove(path)
        raise SystemExit(f"Over the limits: {triangles} triangles, {size / 2**20:.2f} MB")
    print(f"{path}: {triangles} triangles, {len(item.data.vertices)} corners, {size / 2**20:.2f} MB")


def build(count, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rows = pieces.table()
    fixed = sum(len(piece.flat) for piece in rows if piece.flat is not None)
    twice = lambda piece: 2 if piece.bone in LEFT_HAND and piece.name not in OWN else 1
    share = (count - fixed) / sum(piece.triangles * twice(piece) for piece in rows)
    print("Moulding", flush=True)
    for piece in rows:
        pieces.mould(piece, share)
    for piece in rows:
        seen = ~pieces.buried(piece, rows)
        piece.corners, piece.normals = piece.corners[seen], piece.normals[seen]
    print("Laying flat", flush=True)
    uv = atlas.flatten(rows)
    print("Painting", flush=True)
    colour, relief = atlas.bake_all(rows, uv)
    item = one_mesh(both_hands(rows, uv))
    pictures = pieces.beast.picture("guardian_colour", colour, "sRGB"), pieces.beast.picture("guardian_normal", relief, "Non-Color")
    surface = pieces.beast.material(*pictures)
    surface.name = "guardian"
    item.data.materials.append(surface)
    export(item, armature(), path)


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("--triangles", type=int, default=11_600)
    options.add_argument("--to", default=OUTPUT)
    chosen = options.parse_args()
    build(chosen.triangles, os.path.abspath(chosen.to))
