"""Takes away what nobody sees, and thins the rest to the budget."""

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import parts
from cloth import merged

# Triangles for each piece. What is not named stays as it is.
BUDGET = {
    "hood": 1250, "vest": 1500, "belts": 560, "arms": 900, "bracers": 1250, "legs": 420,
    "boots": 1500, "beard": 620, "brows": 160, "head": 1000, "eyes": 160, "fingers": 900,
}
# What the skirt covers shows as soon as he walks, so the skirt hides nothing.
MOVING = ("skirt",)
RAYS = 90
# Rays leave a little above the surface. Whoever is hit within this distance is no cover but skin.
LIFT = 0.002
FAR = 2.5
# Our cloth, and what lies below it.
COVERS = (
    ("cape", ("vest", "arms")), ("skirt", ("legs",)),
    ("sleeve_l", ("arms", "bracers")), ("sleeve_r", ("arms", "bracers")),
)
# How far through the cloth something may poke, and how far below it is put.
REACH, CLEARANCE = 0.055, 0.014
BESIDE = 0.004


def directions(count):
    """Evenly spread over a sphere."""
    k = np.arange(count) + 0.5
    up = 1 - 2 * k / count
    turn = np.pi * (1 + 5 ** 0.5) * k
    out = np.sqrt(1 - up ** 2)
    return [Vector(way) for way in np.column_stack([np.cos(turn) * out, np.sin(turn) * out, up])]


def drop_hidden(worn):
    """Removes the triangles from which no way leads outside."""
    ways = directions(RAYS)
    still = BVHTree.FromPolygons(*merged([m for n, m in worn.items() if n not in MOVING]))
    for name in BUDGET:
        mesh = worn[name]
        hidden = np.ones(len(mesh.data.polygons), bool)
        for face in mesh.data.polygons:
            start = face.center + face.normal * LIFT
            hidden[face.index] = not any(
                way.dot(face.normal) > 0.05 and still.ray_cast(start, way, FAR)[0] is None
                for way in ways
            )
        drop_faces(mesh, hidden & ~beside_seen(mesh, hidden))
        print(f"{name}: {hidden.sum()} of {len(hidden)} faces hidden")


def beside_seen(mesh, hidden):
    """Faces that touch a seen one stay, or the edges would be cut in teeth."""
    seen = np.zeros(len(mesh.data.vertices), bool)
    for face in mesh.data.polygons:
        if not hidden[face.index]:
            seen[list(face.vertices)] = True
    return np.array([seen[list(face.vertices)].any() for face in mesh.data.polygons])


def drop_faces(mesh, gone):
    import bmesh
    shape = bmesh.new()
    shape.from_mesh(mesh.data)
    shape.faces.ensure_lookup_table()
    bmesh.ops.delete(shape, geom=[f for f in shape.faces if gone[f.index]], context="FACES")
    shape.to_mesh(mesh.data)
    shape.free()


def make_room(worn):
    """Sinks whatever pokes through our cloth."""
    for cloth, below in COVERS:
        cover = BVHTree.FromPolygons(*merged([worn[cloth]]))
        for name in below:
            points = parts.points_of(worn[name])
            for k, point in enumerate(points):
                place, normal, _, _ = cover.find_nearest(Vector(point), REACH)
                if place is None:
                    continue
                above = (Vector(point) - place).dot(normal)
                aside = (Vector(point) - place - above * normal).length
                # What is beside the cloth, past its edge, is seen and stays.
                if above > -CLEARANCE and aside < BESIDE:
                    points[k] -= np.array(normal) * (above + CLEARANCE)
            parts.move_points(worn[name], points)


def thin(worn):
    for name, budget in BUDGET.items():
        mesh = worn[name]
        now = sum(len(face.vertices) - 2 for face in mesh.data.polygons)
        if now > budget:
            modifier = mesh.modifiers.new("thin", "DECIMATE")
            modifier.ratio = budget / now
            modifier.use_symmetry = False
            bpy.context.view_layer.objects.active = mesh
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        print(f"{name}: {now} -> {sum(len(f.vertices) - 2 for f in mesh.data.polygons)} triangles")
