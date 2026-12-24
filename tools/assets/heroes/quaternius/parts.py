"""The ready-made parts of Quaternius' packs, moulded onto the shared skeleton."""

import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

OUTFITS = "outfits/Modular Character Outfits - Fantasy[Standard]"
BASE = "base/Universal Base Characters[Standard]"
MODULAR = f"{OUTFITS}/Exports/glTF (Godot-Unreal)/Modular Parts"
HAIR = f"{BASE}/Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)"
MAN = f"{BASE}/Base Characters/Godot - UE/Superhero_Male_FullBody.gltf"

RANGER = {
    "hood": "Head_Hood", "vest": "Body", "belts": "Body_Belts", "arms": "Arms",
    "bracers": "Arms_Bracer", "legs": "Legs", "boots": "Feet_Boots",
}
# Below this height of the pack's man, everything is hidden by the collar.
NECK_CUT = 1.55

FINGER_SHARE = 0.6
# Rivets and buckles that would cost more than they show, in metres.
SMALLEST = {"boots": 0.08, "bracers": 0.04}
# The skirt needs the room: how wide the trousers stay at the hips.
THIGH = 0.70

# The wings of the vest would stand up through the cape: what is further out and higher than this.
WINGS = (0.186, 1.25)

SPINE = ("pelvis", "spine_01", "spine_02", "spine_03")
# Our spine is divided at other heights than the pack's, so the trunk is bound anew by height.
SPINE_BLEND = 0.035
FINGERS = ("thumb", "index", "middle", "ring", "pinky")


class Skeleton:
    """Where the bones of an armature begin, and how they are nested, in world space."""

    def __init__(self, armature):
        world = armature.matrix_world
        self.head = {}
        for bone in armature.data.bones:
            name = {"Head": "head", "root": "Root"}.get(bone.name, bone.name)
            self.head[name] = np.array(world @ bone.head_local)

    def along(self, start, end):
        return self.head[end] - self.head[start]


def unit(vector):
    return vector / np.linalg.norm(vector)


def frame(along, side):
    """Three axes in columns: along a bone, square to it towards `side`, and the third."""
    x = unit(along)
    y = unit(side - x * (side @ x))
    return np.column_stack([x, y, np.cross(x, y)])


class Turn:
    """Moves a bone's surroundings from the pack's skeleton to ours: turned, and stretched along it.

    `start` and `end` are the turns at either end; in between, the surroundings twist evenly, so that
    a wrist takes its turn from the whole forearm instead of from one crease.
    """

    def __init__(self, old, new, bone, tip, side_old, side_new, end=None):
        self.origin_old, self.origin_new = old.head[bone], new.head[bone]
        a, b = old.along(bone, tip), new.along(bone, tip)
        self.length, self.stretch = np.linalg.norm(a), np.linalg.norm(b) / np.linalg.norm(a)
        self.old = frame(a, side_old)
        self.new = frame(b, side_new)
        self.twist = 0.0
        if end is not None:
            old_side, new_side = self.old.T @ end[0], self.new.T @ end[1]
            turn = np.arctan2(new_side[2], new_side[1]) - np.arctan2(old_side[2], old_side[1])
            self.twist = (turn + np.pi) % (2 * np.pi) - np.pi

    def __call__(self, points):
        local = (points - self.origin_old) @ self.old
        angle = self.twist * np.clip(local[:, 0] / self.length, 0, 1)
        cos, sin = np.cos(angle), np.sin(angle)
        placed = np.column_stack([
            local[:, 0] * self.stretch,
            local[:, 1] * cos - local[:, 2] * sin,
            local[:, 1] * sin + local[:, 2] * cos,
        ])
        return placed @ self.new.T + self.origin_new


def trunk_shift(old, new):
    """The trunk keeps its shape. It only leans, as our skeleton does, from the hips to the head."""
    joints = [("pelvis", "pelvis"), ("upperarm_l", "upperarm_l"), ("head", "head")]
    heights = [old.head[name][2] for name, _ in joints]
    shifts = [new.head[name] - old.head[name] for name, _ in joints]
    return lambda points: points + np.column_stack([
        np.zeros(len(points)),
        np.interp(points[:, 2], heights, [shift[1] for shift in shifts]),
        np.interp(points[:, 2], heights, [shift[2] for shift in shifts]),
    ])


def turns(old, new):
    """For every bone of ours that carries a part, how its surroundings move."""
    trunk = trunk_shift(old, new)
    moves = {name: trunk for name in (*SPINE, "neck_01", "head", "Root")}
    ahead = np.array([1.0, 0.0, 0.0])
    for s in "lr":
        shoulder = new.head[f"upperarm_{s}"] - old.head[f"upperarm_{s}"]
        moves[f"clavicle_{s}"] = lambda points, by=shoulder: points + by
        elbow = [np.cross(k.along(f"upperarm_{s}", f"lowerarm_{s}"),
                          k.along(f"lowerarm_{s}", f"hand_{s}")) for k in (old, new)]
        palm = [k.along(f"index_01_{s}", f"pinky_01_{s}") for k in (old, new)]
        moves[f"upperarm_{s}"] = Turn(old, new, f"upperarm_{s}", f"lowerarm_{s}", *elbow)
        moves[f"lowerarm_{s}"] = Turn(old, new, f"lowerarm_{s}", f"hand_{s}", *elbow, end=palm)
        moves[f"hand_{s}"] = Turn(old, new, f"hand_{s}", f"middle_01_{s}", *palm)
        for finger in FINGERS:
            first, second, third = (f"{finger}_0{k}_{s}" for k in (1, 2, 3))
            moves[first] = Turn(old, new, first, second, *palm)
            moves[second] = Turn(old, new, second, third, *palm)
            # The last joint has no successor in our skeleton: it carries on as the one before.
            last = Turn(old, new, second, third, *palm)
            last.origin_old, last.origin_new = old.head[third], new.head[third]
            moves[third] = last
        for bone, tip in (("thigh", "calf"), ("calf", "foot"), ("foot", "ball")):
            moves[f"{bone}_{s}"] = Turn(old, new, f"{bone}_{s}", f"{tip}_{s}", ahead, ahead)
        moves[f"ball_{s}"] = moves[f"foot_{s}"]
    return moves


def weights_of(mesh):
    """Weights as a table, a row for each vertex, with the pack's bones renamed to ours."""
    names, columns = [], []
    for group in mesh.vertex_groups:
        name = {"Head": "head", "root": "Root"}.get(group.name, group.name)
        if "_leaf" in name:
            name = name.replace("_04_leaf", "_03").replace("ball_leaf", "ball")
        if name not in names:
            names.append(name)
        columns.append(names.index(name))
    table = np.zeros((len(mesh.data.vertices), len(names)))
    for vertex in mesh.data.vertices:
        for group in vertex.groups:
            table[vertex.index, columns[group.group]] += group.weight
    return names, table / np.maximum(table.sum(1, keepdims=True), 1e-9)


def spine_shares(heights, new):
    """Shares of the four bones of our spine at a height."""
    above = [np.clip((heights - new.head[name][2]) / (2 * SPINE_BLEND) + 0.5, 0, 1)
             for name in SPINE[1:]]
    steps = np.column_stack([np.ones_like(heights), *above, np.zeros_like(heights)])
    return steps[:, :-1] - steps[:, 1:]


def write_weights(mesh, names, table):
    mesh.vertex_groups.clear()
    for column, name in enumerate(names):
        chosen = np.nonzero(table[:, column] > 1e-3)[0]
        if len(chosen):
            group = mesh.vertex_groups.new(name=name)
            for vertex in chosen:
                group.add([int(vertex)], float(table[vertex, column]), "REPLACE")


def points_of(mesh):
    points = np.empty(len(mesh.data.vertices) * 3)
    mesh.data.vertices.foreach_get("co", points)
    return points.reshape(-1, 3)


def move_points(mesh, points):
    mesh.data.vertices.foreach_set("co", np.asarray(points).ravel())
    mesh.data.update()


def fit(mesh, old, new):
    """Moulds a part of the pack to our skeleton and gives it weights for our bones."""
    moves = turns(old, new)
    names, table = weights_of(mesh)
    points = points_of(mesh)
    placed = np.zeros_like(points)
    for column, name in enumerate(names):
        carried = table[:, column] > 0
        if carried.any():
            placed[carried] += table[carried, column, None] * moves[name](points[carried])
    move_points(mesh, placed)

    trunk = [names.index(name) for name in SPINE if name in names]
    share = table[:, trunk].sum(1, keepdims=True)
    others = [k for k in range(len(names)) if k not in trunk]
    table = np.hstack([table[:, others], share * spine_shares(placed[:, 2], new)])
    write_weights(mesh, [names[k] for k in others] + list(SPINE), table)


def bring(packs, file, wanted):
    """Imports the wanted meshes of a file, cleaned, with the skeleton they came with."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(packs, file))
    new = [item for item in bpy.data.objects if item not in before]
    old = Skeleton(next(item for item in new if item.type == "ARMATURE"))
    meshes = []
    for item in new:
        if item.type != "MESH" or not any(item.name.startswith(name) for name in wanted):
            continue
        if item.data.shape_keys:
            item.shape_key_clear()
        world = item.matrix_world.copy()
        item.parent = None
        item.data.transform(world)
        item.matrix_world = Matrix()
        item.modifiers.clear()
        item.data.uv_layers[0].name = "source"
        weld(item)
        meshes.append(item)
    for item in new:
        if item not in meshes:
            bpy.data.objects.remove(item)
    return old, meshes


def load_parts(packs, armature):
    """All parts that the warlock wears, moulded and bound, by name."""
    new = Skeleton(armature)
    files = {name: (f"{MODULAR}/Male_Ranger_{file}.gltf", f"Male_Ranger_{file}")
             for name, file in RANGER.items()}
    files["beard"] = (f"{HAIR}/Hair_Beard.gltf", "Hair_Beard")
    files["brows"] = (f"{HAIR}/Eyebrows_Regular.gltf", "Eyebrows_Regular")
    files["head"] = (MAN, "SuperHero_Male")
    files["eyes"] = (MAN, "Eyes")
    # The ranger's gloves have no fingers.
    files["fingers"] = (MAN, "SuperHero_Male")
    parts = {}
    for name, (file, wanted) in files.items():
        old, (mesh,) = bring(packs, file, [wanted])
        mesh.name = mesh.data.name = name
        shape_in_pack(name, mesh, old)
        fit(mesh, old, new)
        if name == "vest":
            points = points_of(mesh)
            cut(mesh, (np.abs(points[:, 0]) > WINGS[0]) & (points[:, 2] > WINGS[1]))
        parts[name] = mesh
    return parts


def shape_in_pack(name, mesh, old):
    """Changes that are easier in the pack's own resting pose."""
    if name == "head":
        cut(mesh, points_of(mesh)[:, 2] < NECK_CUT)
    if name == "fingers":
        names, table = weights_of(mesh)
        inside = [k for k, bone in enumerate(names) if bone.split("_")[0] in FINGERS]
        cut(mesh, table[:, inside].sum(1) < FINGER_SHARE)
    if name in SMALLEST:
        drop_small(mesh, SMALLEST[name])
    if name == "legs":
        points = points_of(mesh)
        for s, side in (("l", points[:, 0] > 0), ("r", points[:, 0] <= 0)):
            hip, knee = old.head[f"thigh_{s}"], old.head[f"calf_{s}"]
            share = np.clip((points[side, 2] - knee[2]) / (hip[2] - knee[2]), 0, 1)[:, None]
            middle = knee + (hip - knee) * share
            slim = 1 - (1 - THIGH) * np.sqrt(share)
            points[side, :2] = (middle + (points[side] - middle) * slim)[:, :2]
        move_points(mesh, points)


def weld(mesh):
    """The files hold a vertex twice wherever the unwrap has a seam. Thinning would open those."""
    shape = bmesh.new()
    shape.from_mesh(mesh.data)
    bmesh.ops.remove_doubles(shape, verts=shape.verts, dist=1e-5)
    shape.to_mesh(mesh.data)
    shape.free()


def drop_small(mesh, size):
    """Removes loose bits, such as rivets, that are smaller than `size` from corner to corner."""
    shape = bmesh.new()
    shape.from_mesh(mesh.data)
    seen, small = set(), []
    for start in shape.verts:
        if start in seen:
            continue
        bit, ahead = [], [start]
        seen.add(start)
        while ahead:
            vertex = ahead.pop()
            bit.append(vertex)
            for edge in vertex.link_edges:
                other = edge.other_vert(vertex)
                if other not in seen:
                    seen.add(other)
                    ahead.append(other)
        places = np.array([vertex.co for vertex in bit])
        if np.linalg.norm(np.ptp(places, axis=0)) < size:
            small += bit
    bmesh.ops.delete(shape, geom=small, context="VERTS")
    shape.to_mesh(mesh.data)
    shape.free()


def cut(mesh, gone):
    """Removes the vertices that are marked."""
    shape = bmesh.new()
    shape.from_mesh(mesh.data)
    shape.verts.ensure_lookup_table()
    bmesh.ops.delete(shape, geom=[v for v in shape.verts if gone[v.index]], context="VERTS")
    shape.to_mesh(mesh.data)
    shape.free()
