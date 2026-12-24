"""Builds the Jaguar Husk entirely by code and writes public/assets/characters/jaguar.glb.

    python tools/assets/beast/build.py [--triangles 7900] [--to file.glb]

Takes about five minutes, most of them for the pictures."""

import argparse
import os
import sys

FOLDER = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(FOLDER, "../../.."))
sys.path[:0] = [FOLDER]

import bpy
import numpy as np

import anatomy
import bake
import mask
import patches
import weights
from fields import mesh_of, normals_of

OUTPUT = os.path.join(ROOT, "public/assets/characters/jaguar.glb")
MAX_TRIANGLES, MAX_BYTES = 8_000, 3 * 2**20
JAW_TRIANGLES = 260
FINE, FINE_JAW = 0.005, 0.0035      # metres between the points where the shapes are measured
QUALITY = 90                        # of the JPEG pictures


def to_blender(p):
    return np.asarray(p, float) * [1, -1, 1]


def object_of(name, vertices, faces):
    data = bpy.data.meshes.new(name)
    data.from_pydata(np.asarray(vertices).tolist(), [], np.asarray(faces).tolist())
    data.shade_smooth()
    item = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(item)
    return item


def fewer(vertices, faces, count, keep=None):
    """The same shape with about `count` triangles, more of them where `keep` is high."""
    item = object_of("fewer", vertices, faces)
    modifier = item.modifiers.new("fewer", "DECIMATE")
    modifier.ratio = count / len(faces)
    if keep is not None:
        group = item.vertex_groups.new(name="spare")
        for step in np.unique(np.round(keep, 1)):
            group.add(np.nonzero(np.round(keep, 1) == step)[0].tolist(), float(1 - step), "REPLACE")
        modifier.vertex_group, modifier.vertex_group_factor = "spare", 1.0
    data = item.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    data.calc_loop_triangles()
    points = np.array([vertex.co for vertex in data.vertices], float)
    triangles = np.array([triangle.vertices for triangle in data.loop_triangles])
    bpy.data.objects.remove(item)
    return points, triangles


def importance(p):
    """Paws, head and joints keep more triangles than flanks."""
    side, forward, up = np.abs(p[:, 0]), -p[:, 1], p[:, 2]
    keep = np.full(len(p), 0.25)
    keep[up < 0.10] = 0.80
    keep[(up >= 0.10) & (up < 0.36)] = 0.45
    keep[forward < -0.76] = 0.40
    keep[(forward > 0.70) & (up > 0.77)] = 0.55
    keep[(forward > 0.82) | ((forward > 0.72) & (up < 0.76) & (side < 0.10) & (up > 0.6) & (forward > 0.76))] = 0.0     # hidden by the mask
    return keep


def fur(count):
    points, faces = mesh_of(anatomy.jaguar, (-0.26, -1.02, -0.02), (0.26, 1.30, 0.92), FINE)
    print(f"  {len(faces)} triangles measured", flush=True)
    points, faces = fewer(points, faces, count, importance(points))
    item = object_of("fur", points, faces)
    follow = weights.of_fur(item, points, faces)
    bpy.data.objects.remove(item)
    return points[faces], normals_of(points, faces)[faces], {name: w[faces] for name, w in follow.items()}


def rigid(triangles, bone):
    """Flat plates that follow a single bone."""
    corners = to_blender(triangles)
    normal = bake.unit(np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]))
    return corners, np.repeat(normal[:, None], 3, 1), {bone: np.ones(corners.shape[:2])}


def outwards(triangles, size):
    """Turns the sides of small spikes, `size` triangles each, so that they face away from it."""
    result = np.array(triangles, float)
    for start in range(0, len(result), size):
        spike = result[start:start + size]
        centre = spike.reshape(-1, 3).mean(0)
        for side in spike:
            normal = np.cross(side[1] - side[0], side[2] - side[0])
            # Blender's axes mirror these, so in here the sides face inwards.
            if normal @ (side.mean(0) - centre) > 0:
                side[[1, 2]] = side[[2, 1]]
    return result


def parts(count):
    """Corners, normals and bones of every triangle, with its kind."""
    front, back, eyes = mask.plates()
    points, faces = mesh_of(lambda p: mask.jaw(p * [1, -1, 1]), (-0.12, -1.02, 0.50), (0.12, -0.70, 0.70), FINE_JAW)
    points, faces = fewer(points, faces, JAW_TRIANGLES)
    rows = [
        (bake.JAW, points[faces], normals_of(points, faces)[faces], {"jaw": np.ones(faces.shape)}),
        (bake.BONE, *rigid(front, "head")), (bake.INSIDE, *rigid(back, "head")), (bake.EYE, *rigid(eyes, "head")),
        (bake.TOOTH, *rigid(outwards(mask.teeth(), 3), "jaw")),
    ]
    for foot in ("fingers", "toes"):
        left = mask.claws(foot)
        for letter, sign in (("l", 1), ("r", -1)):
            rows.append((bake.TOOTH, *rigid(outwards(left * [sign, 1, 1], 3), f"{foot}_{letter}")))
    others = sum(len(row[1]) for row in rows)
    print(f"  {others} triangles besides the fur")
    return [(bake.FUR, *fur(count - others)), *rows]


def welded(corners):
    points, faces = np.unique(np.round(corners.reshape(-1, 3), 6), axis=0, return_inverse=True)
    return points, faces.reshape(-1, 3)


def together(count):
    rows = parts(count)
    corners, normals = (np.concatenate([row[i] for row in rows]) for i in (1, 2))
    kinds = np.concatenate([np.full(len(row[1]), row[0]) for row in rows])
    follow, start = {}, 0
    for _, places, _, table in rows:
        for name, share in table.items():
            follow.setdefault(name, np.zeros((len(corners), 3)))[start:start + len(places)] = share
        start += len(places)
    return corners, normals, kinds, follow


def flat(corners, kinds):
    """Each kind of surface is welded by itself: a plate of the mask may touch its own back."""
    points, faces, start = [], np.empty((len(corners), 3), int), 0
    for kind in np.unique(kinds):
        p, f = welded(corners[kinds == kind])
        points.append(p)
        faces[kinds == kind] = f + start
        start += len(p)
    return patches.flatten(np.concatenate(points), faces, kinds)


def picture(name, values, space):
    image = bpy.data.images.new(name, bake.SIZE, bake.SIZE)
    image.colorspace_settings.name = space
    image.pixels.foreach_set(np.append(values, np.ones((bake.SIZE, bake.SIZE, 1)), 2).astype(np.float32).ravel())
    image.pack()
    return image


def material(colour, normal):
    result = bpy.data.materials.new("jaguar")
    result.use_nodes = True
    result.use_backface_culling = True
    tree = result.node_tree
    surface = tree.nodes["Principled BSDF"]
    surface.inputs["Roughness"].default_value = 1.0
    surface.inputs["Specular IOR Level"].default_value = 0.0
    paint, relief, bump = (tree.nodes.new(f"ShaderNode{kind}") for kind in ("TexImage", "TexImage", "NormalMap"))
    paint.image, relief.image = colour, normal
    tree.links.new(paint.outputs["Color"], surface.inputs["Base Color"])
    tree.links.new(relief.outputs["Color"], bump.inputs["Color"])
    tree.links.new(bump.outputs["Normal"], surface.inputs["Normal"])
    return result


def one_mesh(corners, normals, uv, kinds, follow):
    """Corners that agree in everything are one vertex; the others are split."""
    names = list(follow)
    shares = np.stack([follow[name] for name in names], -1).reshape(-1, len(names))
    glow = np.repeat(kinds == bake.EYE, 3).astype(float)
    # Sharp plates differ by their normal, so they stay apart; the seams of the picture do not matter.
    key = np.concatenate([corners.reshape(-1, 3), normals.reshape(-1, 3), glow[:, None]], 1)
    _, first, faces = np.unique(np.round(key, 5), axis=0, return_index=True, return_inverse=True)
    item = object_of("jaguar", corners.reshape(-1, 3)[first], faces.reshape(-1, 3))
    data = item.data
    if len(data.polygons) != len(corners):
        raise SystemExit("Blender dropped triangles")
    data.uv_layers.new(name="uv").data.foreach_set("uv", uv.astype(np.float32).ravel())
    # The name that the material of the game reads (render/material.ts).
    data.attributes.new("_GLOW", "FLOAT", "POINT").data.foreach_set("value", glow[first].astype(np.float32))
    data.normals_split_custom_set(normals.reshape(-1, 3).tolist())
    for name, share in zip(names, shares[first].T):
        group = item.vertex_groups.new(name=name)
        for i in np.nonzero(share > 0)[0]:
            group.add([int(i)], float(share[i]), "REPLACE")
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
    print(f"{path}: {triangles} triangles, {size / 2**20:.2f} MB")


def build(count, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    print("Moulding", flush=True)
    corners, normals, kinds, follow = together(count)
    print("Laying flat", flush=True)
    uv = flat(corners, kinds)
    print("Painting", flush=True)
    colour, relief = bake.bake(corners, normals, uv, kinds)
    item = one_mesh(corners, normals, uv, kinds, follow)
    item.data.materials.append(material(picture("jaguar_colour", colour, "sRGB"), picture("jaguar_normal", relief, "Non-Color")))
    export(item, weights.armature("skeleton", False), path)


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("--triangles", type=int, default=7900)
    options.add_argument("--to", default=OUTPUT)
    chosen = options.parse_args()
    build(chosen.triangles, os.path.abspath(chosen.to))
