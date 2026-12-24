"""Cuts the surface into patches and lays them flat, side by side, in one picture."""

import bpy
import numpy as np

import bake
from skeleton import HEAD

MARGIN = 0.006
# How much finer than the fur each kind of surface is painted.
FINER = {bake.FUR: 1.0, bake.BONE: 2.0, bake.INSIDE: 0.6, bake.EYE: 0.6, bake.JAW: 1.0, bake.TOOTH: 0.8}


def middle_of_leg(up, names):
    """Where the bones of a left leg are at a height: sideways and forwards."""
    joints = np.array([HEAD[name] for name in names])[::-1]
    return np.interp(up, joints[:, 2], joints[:, 0]), -np.interp(up, joints[:, 2], joints[:, 1])


def groups_of_fur(middle, normal):
    """Which patch each triangle belongs to. Halves of a tube differ in the last digit, but are only
    cut apart on one side (`seams`)."""
    side, forward, up = np.abs(middle[:, 0]), -middle[:, 1], middle[:, 2]
    right = (middle[:, 0] < 0).astype(int)
    group = right.copy()                                                         # 0, 1: trunk
    half = {}
    front = (forward > 0.22) & (up < 0.37) & (side > 0.055)
    hind = (forward < -0.35) & (up < 0.37) & (side > 0.050) & (forward > -0.71)
    for first, chosen, names in ((10, front, ("forearm_l", "hand_l", "fingers_l")), (20, hind, ("shin_l", "foot_l", "toes_l"))):
        x, f = middle_of_leg(up, names)
        ahead = (forward > f).astype(int)
        group[chosen] = (first + right * 4 + ahead)[chosen]
        half[first] = side < x
        sole = chosen & (normal[:, 2] < -0.75) & (up < 0.03)
        group[sole] = (first + right * 4 + 2)[sole]
    group[forward < -0.735] = 30 + right[forward < -0.735]                       # tail
    head = (forward > 0.70) & (up > 0.5)
    group[head] = 40 + right[head]
    return group, side


def seams(mesh, faces, middle, normal, group, side, kinds, welded):
    """Marks the edges to cut."""
    sides = {}
    for number, corners in enumerate(faces):
        for a, b in zip(corners, np.roll(corners, -1)):
            sides.setdefault((min(a, b), max(a, b)), []).append(number)
    for edge in mesh.edges:
        around = sides[tuple(sorted(edge.vertices))]
        if len(around) != 2:
            edge.use_seam = True
            continue
        a, b = around
        if kinds[a] != kinds[b]:
            edge.use_seam = True
        elif kinds[a] in (bake.INSIDE, bake.TOOTH):
            edge.use_seam = bool(normal[a] @ normal[b] < 0.35)
        elif group[a] == group[b]:
            edge.use_seam = False
        elif {group[a], group[b]} == {0, 1}:
            edge.use_seam = bool(normal[a][2] + normal[b][2] < 0)                # along the belly
        elif {group[a], group[b]} == {30, 31}:
            edge.use_seam = bool(normal[a][2] + normal[b][2] < 0)
        elif {group[a], group[b]} == {40, 41}:
            edge.use_seam = bool(normal[a][2] + normal[b][2] < 0)
        elif group[a] // 4 == group[b] // 4 and group[a] % 4 != 2 and group[b] % 4 != 2 and group[a] >= 10 and group[a] < 30:
            x = middle_of_leg((middle[a][2] + middle[b][2]) / 2, LEGS[group[a] // 10])[0]
            edge.use_seam = bool((side[a] + side[b]) / 2 < x)                    # along the inner side
        else:
            edge.use_seam = True


LEGS = {1: ("forearm_l", "hand_l", "fingers_l"), 2: ("shin_l", "foot_l", "toes_l")}


def flatten(vertices, faces, kinds):
    """Texture coordinates for each corner of each triangle. `vertices` must be welded."""
    corners = vertices[faces]
    middle = corners.mean(1)
    normal = bake.unit(np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]))
    group, side = groups_of_fur(middle, normal)
    group[kinds != bake.FUR] = 90
    group[kinds == bake.JAW] = 90 + (normal[kinds == bake.JAW][:, 2] > 0.3)
    data = bpy.data.meshes.new("flat")
    data.from_pydata(vertices.tolist(), [], faces.tolist())
    item = bpy.data.objects.new("flat", data)
    bpy.context.scene.collection.objects.link(item)
    seams(data, faces, middle, normal, group, side, kinds, vertices)
    data.uv_layers.new(name="uv")
    bpy.ops.object.select_all(action="DESELECT")
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.0)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.minimize_stretch(iterations=60)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = _read(data)
    # No patch is mirrored, and each kind gets the room it deserves.
    for kind, finer in FINER.items():
        uv[kinds == kind] *= finer
    data.uv_layers["uv"].data.foreach_set("uv", uv.astype(np.float32).ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, margin=MARGIN, margin_method="FRACTION", shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = _read(data)
    bpy.data.objects.remove(item)
    return uv


def _read(data):
    uv = np.empty(len(data.loops) * 2, np.float32)
    data.uv_layers["uv"].data.foreach_get("uv", uv)
    return uv.reshape(-1, 3, 2).astype(float)
