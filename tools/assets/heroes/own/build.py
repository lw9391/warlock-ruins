"""Builds the warlock `own`, sculpted entirely by code, and writes own.glb.

    python tools/assets/heroes/own/build.py [folder for review pictures]

Takes a few minutes. The clothes are hung once and then kept in the system's folder for temporary
files, until one of the files they depend on changes."""

import hashlib
import math
import os
import sys
import tempfile

FOLDER = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [FOLDER, os.path.dirname(FOLDER)]

import bpy
import numpy as np

import cloth
import common
import garments
import head
import solids
import weights
from bake import bake
from part import PICTURE, object_of

# Where each part lies in the pictures: left, top, right, bottom, in pixels.
ROOM = {
    "robe": (0, 0, 1024, 440),
    "cape": (0, 440, 640, 590),
    "hood": (640, 440, 1024, 575),
    "belt": (640, 575, 1024, 605),
    "sleeve_l": (0, 590, 230, 790),
    "sleeve_r": (230, 590, 460, 790),
    "wraps": ((460, 590, 550, 700), (550, 590, 640, 700)),
    "scarf": (460, 700, 640, 790),
    "hand": ((640, 605, 832, 815), (832, 605, 1024, 815)),
    "head": (0, 790, 520, 1024),
    "boot": ((520, 790, 630, 1024), (630, 790, 740, 1024)),
    "pouch": ((740, 815, 850, 960), (850, 815, 960, 960)),
    "belt_tail": (960, 815, 1000, 1024),
    "buckle": ((740, 960, 850, 1024),),
}


def hung_clothes():
    stamp = hashlib.sha256()
    for name in ("cloth.py", "hang.py", "body.py", "shape.py", "../skeleton.json"):
        with open(os.path.join(FOLDER, name), "rb") as file:
            stamp.update(file.read())
    path = os.path.join(tempfile.gettempdir(), f"warlock-own-{stamp.hexdigest()[:16]}.npz")
    if not os.path.exists(path):
        print("Hanging the clothes", flush=True)
        clothes = {"robe": cloth.make_robe()}
        for side in "lr":
            clothes[f"sleeve_{side}"] = cloth.make_sleeve(side)
        below = [(clothes["robe"], cloth.quads_as_triangles(cloth.ROBE, cloth.ROBE.fine))]
        below += [(clothes[f"sleeve_{side}"], cloth.quads_as_triangles(cloth.SLEEVE, cloth.SLEEVE.fine)) for side in "lr"]
        clothes["hood"] = cloth.make_hood(below)
        np.savez(path, **clothes)
    return dict(np.load(path))


def all_parts():
    clothes = hung_clothes()
    parts = [garments.robe(clothes["robe"], ROOM["robe"])]
    parts += [garments.sleeve(clothes[f"sleeve_{side}"], side, ROOM[f"sleeve_{side}"]) for side in "lr"]
    parts += garments.hood_and_cape(clothes["hood"], ROOM["hood"], ROOM["cape"])
    parts += [garments.belt(ROOM["belt"]), garments.belt_tail(ROOM["belt_tail"]), garments.scarf(ROOM["scarf"])]
    parts += [solids.buckle(ROOM["buckle"]), solids.pouch(ROOM["pouch"])]
    parts += [solids.hand(ROOM["hand"]), solids.wraps(ROOM["wraps"]), solids.boot(ROOM["boot"])]
    parts.append(head.head(ROOM["head"]))
    return parts


def one_mesh(parts):
    """The game's mesh: every part, and the mirrored ones for his right side too."""
    vertices, faces, corners, follow, start = [], [], [], [], 0
    for part in parts:
        sides = [(part.vertices, part.faces, part.corners, part.weights)]
        if part.mirrored:
            ends = np.cumsum([len(face) for face in part.faces])[:-1]
            sides.append((part.vertices * [-1, 1, 1], [face[::-1] for face in part.faces],
                          np.concatenate([piece[::-1] for piece in np.split(part.corners, ends)]),
                          weights.mirrored(part.weights)))
        for v, f, c, w in sides:
            vertices.append(v)
            faces += [np.asarray(face) + start for face in f]
            corners.append(c)
            follow.append((start, w))
            start += len(v)
        print(f"  {part.name}: {len(sides) * sum(len(face) - 2 for face in part.faces)} triangles")
    vertices = np.concatenate(vertices)
    mesh = object_of("warlock", vertices, faces, np.concatenate(corners))
    groups = {}
    for first, table in follow:
        for bone, values in table.items():
            group = groups.setdefault(bone, mesh.vertex_groups.get(bone) or mesh.vertex_groups.new(name=bone))
            for i in np.nonzero(values > 0.004)[0]:
                group.add([int(first + i)], float(values[i]), "REPLACE")
    return mesh


def picture(name, values, space):
    image = bpy.data.images.new(name, PICTURE, PICTURE)
    image.colorspace_settings.name = space
    image.pixels.foreach_set(np.append(values, np.ones((PICTURE, PICTURE, 1)), 2).astype(np.float32).ravel())
    image.pack()
    return image


def material(colour, normal):
    result = bpy.data.materials.new("warlock")
    result.use_nodes = True
    result.use_backface_culling = False     # the cloth is a single layer and shows its inside
    tree = result.node_tree
    surface = tree.nodes["Principled BSDF"]
    surface.inputs["Roughness"].default_value = 1.0
    surface.inputs["Specular IOR Level"].default_value = 0.0
    paint_node, relief_node, relief = (tree.nodes.new(f"ShaderNode{kind}") for kind in ("TexImage", "TexImage", "NormalMap"))
    paint_node.image, relief_node.image = colour, normal
    tree.links.new(paint_node.outputs["Color"], surface.inputs["Base Color"])
    tree.links.new(relief_node.outputs["Color"], relief.inputs["Color"])
    tree.links.new(relief.outputs["Normal"], surface.inputs["Normal"])
    return result


def review(armature, folder):
    """Pictures of him standing, walking and casting, and close up."""
    for name, turns in (("rest", {}), ("stride", common.STRIDE), ("cast", common.CAST)):
        common.pose(armature, turns)
        common.pictures(folder, name, size=(440, 700), samples=12)
    common.pose(armature, {})
    common.pictures(folder, "face", {"front": (-0.45, -1)}, at=1.66, distance=1.9, size=(500, 500), samples=12)
    common.pictures(folder, "hands", {"front": (-0.6, -1)}, at=1.1, distance=2.6, size=(700, 500), samples=12)
    armature.rotation_euler[2] = math.pi    # his back to the sun, as the player sees him
    common.pictures(folder, "behind", {"sun": (-0.45, -1)}, distance=4.5, size=(560, 800), samples=12)
    armature.rotation_euler[2] = 0


def build():
    common.new_scene()
    parts = all_parts()
    print("Baking", flush=True)
    colour, normal = bake(parts)
    mesh = one_mesh(parts)
    mesh.data.materials.append(material(picture("warlock_colour", colour, "sRGB"), picture("warlock_normal", normal, "Non-Color")))
    armature = common.load_skeleton()
    common.bind(mesh, armature)
    common.export(mesh, armature, "own")
    return mesh, armature


if __name__ == "__main__":
    _, skeleton = build()
    if len(sys.argv) > 1:
        review(skeleton, sys.argv[1])
