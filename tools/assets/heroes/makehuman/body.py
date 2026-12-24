"""MakeHuman's body with an old, gaunt face, and the parts of it that the clothes leave bare."""

import importlib

import bpy
import numpy as np

from atlas import to_uv
from cloth import mesh_object, smoothstep
from common import activate
from make_skeleton import MPFB, make_human

# MakeHuman's own sliders. "*" stands for both sides. None of them moves a bone we use.
GAUNT = {
    "head-age-incr": 1.0, "head-fat-decr": 0.7, "head-scale-horiz-decr": 0.2,
    "*-cheek-volume-decr": 1.0, "*-cheek-bones-incr": 0.7, "*-cheek-inner-decr": 0.5,
    "forehead-temple-decr": 0.7, "eyebrows-trans-forward": 0.35, "eyebrows-angle-down": 0.75,
    "eyebrows-trans-down": 0.15, "*-eye-bag-incr": 0.7, "*-eye-height2-incr": 0.5, "*-eye-height1-incr": 0.3,
    "nose-hump-incr": 0.4, "nose-point-down": 0.15, "nose-width2-decr": 0.3, "nose-scale-depth-decr": 0.15,
    "mouth-angles-down": 0.25, "mouth-lowerlip-volume-decr": 0.6, "mouth-upperlip-volume-decr": 0.6,
    "mouth-laugh-lines-out": 0.5, "mouth-scale-horiz-incr": 0.2,
    "chin-prominent-incr": 0.5, "chin-width-decr": 0.2, "chin-bones-incr": 0.4,
    "neck-scale-horiz-decr": 0.4, "*-hand-fingers-diameter-decr": 0.9,
}


class Body:
    """Plain arrays of the resting body: helpers included, with the weights of the rig's bones."""

    def __init__(self):
        human, rig = make_human()
        targets = importlib.import_module(MPFB + ".services.targetservice").TargetService
        for name, amount in GAUNT.items():
            for side in ("l", "r") if "*" in name else ("",):
                path = targets.target_full_path(name.replace("*", side))
                if not path:
                    raise SystemExit(f"MakeHuman has no target {name}")
                targets.load_target(human, path, weight=amount)
        human.shape_key_add(name="mixed", from_mix=True)
        mixed = human.data.shape_keys.key_blocks["mixed"]
        self.points = np.empty(len(human.data.vertices) * 3, np.float32)
        mixed.data.foreach_get("co", self.points)
        self.points = self.points.reshape(-1, 3).astype(float)
        self.faces = np.array([tuple(face.vertices) for face in human.data.polygons])
        layer = human.data.uv_layers[0].data
        self.uv = np.array([[layer[k].uv[:] for k in face.loop_indices] for face in human.data.polygons])
        names = [group.name for group in human.vertex_groups]
        weights = np.zeros((len(self.points), len(names)))
        for vertex in human.data.vertices:
            for group in vertex.groups:
                weights[vertex.index, group.group] = group.weight
        bones = {bone.name for bone in rig.data.bones}
        self.bones = [name for name in names if name in bones]
        self.weights = weights[:, [names.index(name) for name in self.bones]]
        self.parts = {name: weights[:, k] > 0.5 for k, name in enumerate(names) if name not in bones}
        self.skin = self.parts["body"][self.faces].all(1)
        for item in (human, rig):
            bpy.data.objects.remove(item)

    def of(self, *bones):
        """How much each vertex follows the bones whose names start like these."""
        return self.weights[:, [k for k, b in enumerate(self.bones) if b.startswith(bones)]].sum(1)


FACE_AXIS_Y = -0.030  # the face is unrolled around an upright line through the head
FACE_SPAN = 1.75      # radians to each side of the nose
FACE_TILT = 0.4       # looked at slightly from below, so that the chin gets its share of the picture
FACE_HEIGHTS = (1.505, 1.835)


def hidden(points, faces, tested, reach=0.25, rays=48):
    """Which of the tested faces see nothing but other skin, such as the inside of the mouth."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromPolygons(points.tolist(), faces.tolist())
    k = np.arange(rays) + 0.5
    z, turn = 1 - 2 * k / rays, k * np.pi * (1 + 5**0.5)
    ways = np.stack([np.cos(turn) * np.sqrt(1 - z * z), np.sin(turn) * np.sqrt(1 - z * z), z], -1)
    found = np.zeros(len(tested), bool)
    for n, face in enumerate(tested):
        a, b, c, d = points[face]
        normal = np.cross(c - a, d - b)
        normal /= np.linalg.norm(normal) + 1e-12
        start = Vector((a + b + c + d) / 4 + normal * 0.0008)
        free = sum(tree.ray_cast(start, Vector(way), reach)[0] is None for way in ways[ways @ normal > 0.1])
        found[n] = free < 2
    return found


def part(name, body, faces, uv):
    """A mesh of some of the body's faces, with texture coordinates and weights."""
    used, index = np.unique(faces, return_inverse=True)
    item = mesh_object(name, body.points[used], index.reshape(-1, 4))
    item.data.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.reshape(-1).astype(np.float32))
    for k, bone in enumerate(body.bones):
        weights = body.weights[used, k]
        if (weights > 0.01).any():
            group = item.vertex_groups.new(name=bone)
            for vertex in np.flatnonzero(weights > 0.01):
                group.add([int(vertex)], float(weights[vertex]), "REPLACE")
    return item


def with_modifier(item, name, kind, **settings):
    """A copy of the item with one modifier applied."""
    copy = item.copy()
    copy.data = item.data.copy()
    copy.name = name
    bpy.context.scene.collection.objects.link(copy)
    modifier = copy.modifiers.new("change", kind)
    for key, value in settings.items():
        setattr(modifier, key, value)
    activate(copy)
    bpy.ops.object.modifier_apply(modifier="change")
    copy.data.shade_smooth()
    return copy


def low_and_high(item, triangles, levels, keep=None):
    """The part with few triangles for the game, and finely divided for baking."""
    now = 2 * len(item.data.polygons)
    if keep is not None:
        group = item.vertex_groups.new(name="keep")
        for weight in np.unique(keep.round(1)):
            group.add(np.flatnonzero(keep.round(1) == weight).tolist(), float(weight), "REPLACE")
    settings = {"vertex_group": "keep", "vertex_group_factor": 1.0} if keep is not None else {}
    low = with_modifier(item, item.name + "_low", "DECIMATE", ratio=triangles / now,
                        use_collapse_triangulate=True, **settings)
    if keep is not None:
        low.vertex_groups.remove(low.vertex_groups["keep"])
    high = with_modifier(item, item.name + "_high", "SUBSURF", levels=levels)
    bpy.data.objects.remove(item)
    return low, high


def face_uv(points):
    angle = np.arctan2(points[..., 0], -(points[..., 1] - FACE_AXIS_Y))
    crown = smoothstep(1.68, 1.73, points[..., 2])  # which leans the other way
    height = points[..., 2] + (1.5 * FACE_TILT * crown - FACE_TILT * (1 - crown)) * (points[..., 1] + 0.13)
    up = (height - FACE_HEIGHTS[0]) / (FACE_HEIGHTS[1] - FACE_HEIGHTS[0])
    return np.stack(to_uv("face", np.clip(angle / FACE_SPAN / 2 + 0.5, 0, 1), np.clip(up, 0, 1)), -1)


def make_face(body, triangles=1760):
    """The front of the head and neck: the rest is under the hood."""
    centre = body.points[body.faces].mean(1)
    front = body.skin & ~body.parts["ears"][body.faces].any(1)
    edge = -0.058 + 0.6 * np.maximum(0, 1.58 - centre[:, 2]) + 0.6 * np.maximum(0, centre[:, 2] - 1.70)
    front &= centre[:, 1] < edge
    front &= (centre[:, 2] > 1.485) & (np.abs(centre[:, 0]) < np.where(centre[:, 2] < 1.55, 0.055, 0.1))
    faces = body.faces[front]
    faces = faces[~hidden(body.points, body.faces[body.skin], faces)]
    item = part("face", body, faces, face_uv(body.points[faces]))
    # Eyes, nose and mouth keep more of their triangles.
    x, y, z = np.array([v.co[:] for v in item.data.vertices]).T
    middle = np.exp(-(x / 0.05) ** 4) * np.exp(-((z - 1.615) / 0.055) ** 4)
    return low_and_high(item, triangles, 2, keep=np.clip(1 - 0.85 * middle, 0.1, 1))


def make_eye(body):
    """The front of the left eyeball. Its picture is looked at from straight ahead."""
    faces = body.faces[body.parts["helper-l-eye"][body.faces].all(1)]
    points = body.points[np.unique(faces)]
    centre, radius = (points.min(0) + points.max(0)) / 2, np.ptp(points[:, 0]) / 2
    faces = faces[body.points[faces].mean(1)[:, 1] < centre[1] - 0.15 * radius]
    place = (body.points[faces] - centre) / radius
    uv = np.stack(to_uv("eye", place[..., 0] / 2 + 0.5, place[..., 2] / 2 + 0.5), -1)
    eye = part("eye_low", body, faces, uv)
    eye.vertex_groups.clear()
    eye.vertex_groups.new(name="head").add(list(range(len(eye.data.vertices))), 1.0, "REPLACE")
    return eye, centre


HAND_UV = (0.565, 0.005, 0.768, 0.200)   # where MakeHuman's own picture has the left hand
WRIST_UV = (0.690, 0.795, 0.755, 0.860)  # and the end of the forearm


def make_hand(body, triangles=800):
    """The left hand, and a little of the forearm to look at up the sleeve."""
    left = body.skin & (body.points[body.faces].mean(1)[:, 0] > 0.3)
    hand = left & (body.of("hand", "index", "middle", "ring", "pinky", "thumb")[body.faces].mean(1) > 0.02)
    uv = np.zeros((*body.faces.shape, 2))
    for name, box, chosen in (("hand", HAND_UV, body.uv[:, :, 1].max(1) < 0.3),
                              ("wrist", WRIST_UV, body.uv[:, :, 1].min(1) >= 0.3)):
        place = (body.uv[chosen] - box[:2]) / (np.array(box[2:]) - box[:2])
        uv[chosen] = np.stack(to_uv(name, *np.moveaxis(np.clip(place, 0, 1), -1, 0)), -1)
    item = part("hand", body, body.faces[hand], uv[hand])
    return low_and_high(item, triangles, 1)
