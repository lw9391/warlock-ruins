"""How much each corner of the fur follows each bone."""

import bpy
import numpy as np

from fields import along, smoothstep
from skeleton import HEAD, bones, end

ROUNDS = 3                          # times that each corner is averaged with its neighbours
APART = ("ribs", "belly", "jaw", "ear_l", "ear_r")      # bones that are given their share by hand


def armature(name, whole):
    """The bones in Blender. `whole`: as long as the real bones, to bind the skin to; otherwise all
    point upwards, so that in the file every bone rests without any turn."""
    item = bpy.data.objects.new(name, bpy.data.armatures.new(name))
    bpy.context.scene.collection.objects.link(item)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.mode_set(mode="EDIT")
    for bone, parent, at in bones():
        if whole and bone in APART:
            continue
        new = item.data.edit_bones.new(bone)
        new.head = at
        if whole:
            far = end(bone.replace("_r", "_l") if bone.endswith("_r") else bone)
            new.tail = far * ([-1, 1, 1] if bone.endswith("_r") else [1, 1, 1])
        else:
            new.tail, new.roll = at + [0, 0, 0.05], 0
        if parent:
            new.parent = item.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return item


def by_heat(mesh):
    """Blender's own sum: warmth that spreads through the skin from each bone."""
    skeleton = armature("binding", True)
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    skeleton.select_set(True)
    bpy.context.view_layer.objects.active = skeleton
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    names = {group.index: group.name for group in mesh.vertex_groups}
    result = {name: np.zeros(len(mesh.data.vertices)) for name in names.values()}
    for vertex in mesh.data.vertices:
        for group in vertex.groups:
            result[names[group.group]][vertex.index] = group.weight
    bpy.data.objects.remove(skeleton)
    if min(sum(result.values())) < 0.5:
        raise SystemExit("Some corners of the skin found no bone")
    return result


def smooth(weights, faces, count):
    edges = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    edges = np.unique(np.concatenate([edges, edges[:, ::-1]]), axis=0)
    neighbours = np.maximum(np.bincount(edges[:, 0], minlength=count), 1)[:, None]
    table = np.stack(list(weights.values()), -1)
    for _ in range(ROUNDS):
        around = np.stack([np.bincount(edges[:, 0], row[edges[:, 1]], count) for row in table.T], -1)
        table = 0.5 * table + 0.5 * around / neighbours
    return dict(zip(weights, table.T))


def give(weights, name, share):
    """`share` of every corner goes to the bone `name`, taken evenly from the others."""
    result = {bone: weight * (1 - share) for bone, weight in weights.items()}
    result[name] = result.get(name, 0) + share
    return result


# How far from its middle line a bone of a leg can hold the skin: fully, and not at all. Without this
# a leg that reaches ahead pulls the whole flank along like a flying squirrel.
REACH = {"upperarm": (0.070, 0.125), "forearm": (0.070, 0.115), "thigh": (0.095, 0.165), "shin": (0.075, 0.125)}


def near_the_leg(weights, points):
    result = dict(weights)
    lost = 0
    for name in list(weights):
        if name[:-2] not in REACH:
            continue
        flip = [-1, 1, 1] if name.endswith("_r") else [1, 1, 1]
        left = name[:-1] + "l"
        _, away = along(points * flip, HEAD[left], end(left))
        keeps = 1 - smoothstep(*REACH[name[:-2]], away)
        lost = lost + weights[name] * (1 - keeps)
        result[name] = weights[name] * keeps
    trunk = ("pelvis", "spine_1", "spine_2", "spine_3", "chest")
    f = -points[:, 1]
    near = np.stack([np.exp(-(((f - (-HEAD[name][1] + 0.06)) / 0.11) ** 2)) for name in trunk], -1)
    near /= np.maximum(near.sum(1, keepdims=True), 1e-9)
    for name, share in zip(trunk, near.T):
        result[name] = result.get(name, 0) + lost * share
    return result


def of_fur(mesh, points, faces):
    weights = by_heat(mesh)
    whole = sum(weights.values())
    weights = near_the_leg({bone: w / whole for bone, w in weights.items()}, points)
    weights = smooth(weights, faces, len(points))
    side, forward, up = np.abs(points[:, 0]), -points[:, 1], points[:, 2]
    back = sum(weights.get(name, 0) for name in ("spine_1", "spine_2", "spine_3", "chest"))
    ribs = smoothstep(-0.16, 0.02, forward) * (1 - smoothstep(0.20, 0.34, forward)) * (1 - smoothstep(0.60, 0.68, up))
    weights = give(weights, "ribs", 0.85 * ribs * back)
    belly = smoothstep(-0.44, -0.30, forward) * (1 - smoothstep(-0.10, 0.10, forward)) * (1 - smoothstep(0.38, 0.56, up))
    weights = give(weights, "belly", 0.90 * belly * back)
    for letter, sign in (("l", 1), ("r", -1)):
        root = HEAD["ear_l"]
        out = (points * [sign, 1, 1] - root) @ np.array([0.45, 0.2, 0.87])
        near = np.linalg.norm(points * [sign, 1, 1] - (root + [0.028, 0.017, 0.040]), axis=1) < 0.085
        weights = give(weights, f"ear_{letter}", smoothstep(-0.008, 0.016, out) * near * (side > 0.05))
    return strongest(weights)


def strongest(weights, most=4):
    """At most four bones for each corner, adding up to one."""
    names = list(weights)
    table = np.stack([weights[name] for name in names], -1)
    order = np.argsort(-table, axis=1)
    np.put_along_axis(table, order[:, most:], 0, axis=1)
    table[table < 0.01] = 0
    table /= table.sum(1, keepdims=True)
    return {name: table[:, i] for i, name in enumerate(names) if table[:, i].any()}
