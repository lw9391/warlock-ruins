"""What the builders of the three warlocks share. See README.md. Metres, Z up, facing -Y."""

import json
import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "../../.."))
OUTPUT = os.path.join(ROOT, "public/assets/characters/heroes")
SKELETON = os.path.join(HERE, "skeleton.json")

MAX_TRIANGLES = 12_000
MAX_TEXTURE = 1024
MAX_BYTES = 3 * 2**20

# Proportions of the MakeHuman body that the skeleton was measured on.
BODY = {
    "gender": 1.0, "age": 0.72, "muscle": 0.55, "weight": 0.36, "proportions": 0.62, "height": 0.54,
    "cupsize": 0.5, "firmness": 0.5, "race": {"asian": 0.0, "caucasian": 1.0, "african": 0.0},
}


def new_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def activate(item):
    bpy.ops.object.select_all(action="DESELECT")
    item.select_set(True)
    bpy.context.view_layer.objects.active = item


def load_skeleton(name="skeleton"):
    """The shared skeleton as a new armature, in its resting pose."""
    with open(SKELETON, encoding="utf8") as file:
        bones = json.load(file)
    armature = bpy.data.objects.new(name, bpy.data.armatures.new(name))
    bpy.context.scene.collection.objects.link(armature)
    activate(armature)
    bpy.ops.object.mode_set(mode="EDIT")
    for bone in bones:
        new = armature.data.edit_bones.new(bone["name"])
        new.head, new.tail, new.roll = bone["head"], bone["tail"], bone["roll"]
        if bone["parent"]:
            new.parent = armature.data.edit_bones[bone["parent"]]
    bpy.ops.object.mode_set(mode="OBJECT")
    return armature


def limit_weights(mesh):
    """At most four bones for each vertex, adding up to one."""
    activate(mesh)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)


def bind(mesh, armature):
    """Ties a mesh whose vertex groups are named after bones to the skeleton."""
    mesh.parent = armature
    for modifier in [m for m in mesh.modifiers if m.type == "ARMATURE"]:
        mesh.modifiers.remove(modifier)
    mesh.modifiers.new("skeleton", "ARMATURE").object = armature
    limit_weights(mesh)


def triangles(mesh):
    return sum(len(face.vertices) - 2 for face in mesh.data.polygons)


def problems(mesh, armature):
    """Everything about a body that breaks the README."""
    found = []
    with open(SKELETON, encoding="utf8") as file:
        wanted = {bone["name"] for bone in json.load(file)}
    if {bone.name for bone in armature.data.bones} != wanted:
        found.append("the bones differ from skeleton.json")
    if triangles(mesh) > MAX_TRIANGLES:
        found.append(f"{triangles(mesh)} triangles, over {MAX_TRIANGLES}")
    if len(mesh.data.materials) != 1:
        found.append(f"{len(mesh.data.materials)} materials instead of 1")
    heights = [(mesh.matrix_world @ vertex.co).z for vertex in mesh.data.vertices]
    if not -0.03 < min(heights) < 0.03:
        found.append(f"the feet are at {min(heights):.3f} m")
    if not 1.7 < max(heights) < 2.1:
        found.append(f"{max(heights):.2f} m tall")
    names = {group.index: group.name for group in mesh.vertex_groups}
    if any(name not in wanted for name in names.values()):
        found.append(f"vertex groups without a bone: {sorted(set(names.values()) - wanted)}")
    loose = sum(1 for v in mesh.data.vertices if sum(g.weight for g in v.groups) < 0.99)
    if loose:
        found.append(f"{loose} vertices not fully bound")
    if any(len([g for g in v.groups if g.weight > 0]) > 4 for v in mesh.data.vertices):
        found.append("a vertex follows more than 4 bones")
    for image in bpy.data.images:
        if image.users and max(image.size) > MAX_TEXTURE:
            found.append(f"picture {image.name} is {image.size[0]} x {image.size[1]}")
    return found


def export(mesh, armature, name):
    """Checks the body and writes it to public/assets. Raises if it breaks the rules."""
    if found := problems(mesh, armature):
        raise SystemExit("Not exported:\n- " + "\n- ".join(found))
    os.makedirs(OUTPUT, exist_ok=True)
    path = os.path.join(OUTPUT, f"{name}.glb")
    activate(armature)
    mesh.select_set(True)
    armature.data.pose_position = "REST"
    bpy.ops.export_scene.gltf(
        filepath=path, use_selection=True, export_animations=False, export_yup=True,
        export_image_format="JPEG", export_image_quality=88, export_all_influences=False,
        export_def_bones=False, export_tangents=False,
    )
    armature.data.pose_position = "POSE"
    size = os.path.getsize(path)
    if size > MAX_BYTES:
        os.remove(path)
        raise SystemExit(f"Not exported: {size / 2**20:.1f} MB, over {MAX_BYTES / 2**20:.0f}")
    print(f"{path}: {triangles(mesh)} triangles, {size / 2**20:.2f} MB")
    return path


# Turns around the armature's own axes (sideways, back, up), in degrees, to see how a body bends.
STRIDE = {
    "thigh_l": (-32, 0, 0), "calf_l": (18, 0, 0), "thigh_r": (24, 0, 0), "calf_r": (38, 0, 0),
    "upperarm_l": (28, 28, 0), "upperarm_r": (-28, -28, 0), "lowerarm_r": (-35, 0, 0),
    "robe_front_l_1": (-26, 0, 0), "robe_side_l_1": (-14, 0, 0), "robe_back_r_1": (20, 0, 0),
    "robe_side_r_1": (12, 0, 0), "spine_02": (5, 0, 6), "head": (0, 0, -12),
}
CAST = {
    "upperarm_r": (-70, -10, 0), "lowerarm_r": (-20, 0, 0), "upperarm_l": (-30, 20, 0),
    "lowerarm_l": (-60, 0, 0), "spine_03": (0, 0, 14), "thigh_l": (-14, 0, 0),
}


def pose(armature, turns):
    """Puts the skeleton in a pose such as STRIDE; an empty one is the resting pose."""
    from mathutils import Matrix
    for bone in armature.pose.bones:
        bone.matrix_basis = Matrix()
    for name, angles in turns.items():
        bone = armature.pose.bones[name]
        rest = bone.bone.matrix_local.to_3x3()
        turn = Matrix.Rotation(math.radians(angles[2]), 3, "Z")
        turn = turn @ Matrix.Rotation(math.radians(angles[1]), 3, "Y")
        turn = turn @ Matrix.Rotation(math.radians(angles[0]), 3, "X")
        bone.rotation_mode = "QUATERNION"
        bone.rotation_quaternion = (rest.inverted() @ turn @ rest).to_quaternion()
    bpy.context.view_layer.update()


VIEWS = {"front": (-0.35, -1), "side": (-1, -0.1), "back": (0.45, 1)}


def pictures(folder, prefix, views=None, at=1.0, distance=6.0, size=(520, 820), samples=24):
    """Pictures of the scene in warm low sun and cool sky, close to the plaza of the game."""
    os.makedirs(folder, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = size
    if "review_sun" not in bpy.data.objects:
        for name, energy, colour, turn in (
            ("review_sun", 4.0, (1, 0.85, 0.63), (1.05, 0, -0.7)),
            ("review_sky", 0.9, (0.56, 0.7, 0.82), (0.7, 0, 2.4)),
        ):
            light = bpy.data.lights.new(name, "SUN")
            light.energy, light.color, light.angle = energy, colour, 0.05
            item = bpy.data.objects.new(name, light)
            item.rotation_euler = turn
            scene.collection.objects.link(item)
        world = bpy.data.worlds.new("review")
        scene.world = world
        world.use_nodes = True
        world.node_tree.nodes["Background"].inputs[0].default_value = (0.16, 0.15, 0.15, 1)
    camera = bpy.data.objects.new("review", bpy.data.cameras.new("review"))
    camera.data.lens = 80
    scene.collection.objects.link(camera)
    scene.camera = camera
    paths = []
    for name, (x, y) in (views or VIEWS).items():
        target = Vector((0, 0, at))
        camera.location = target + Vector((x, y, 0.12)).normalized() * distance
        camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(folder, f"{prefix}-{name}.png")
        bpy.ops.render.render(write_still=True)
        paths.append(scene.render.filepath)
    bpy.data.objects.remove(camera)
    return paths
