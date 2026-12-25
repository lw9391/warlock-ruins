"""Lays the facets of the stones flat in one picture. Every stone is looked at from its six sides, so
nothing has to be unfolded: a patch is what one side shows, in true size."""

import bpy
import numpy as np

import body

MARGIN = 0.0022
# How much finer than plain stone something is painted.
FINER = {body.BONE: 2.3, body.INSIDE: 0.5, body.EYE: 0.4, body.CORE: 1.0, body.SOCKET: 0.45}


def sides_of(normal, axes):
    """Which of the six sides of a stone a facet belongs to, and the picture's right and up there."""
    seen = axes @ normal
    axis = int(np.abs(seen).argmax())
    out = axes[axis] * np.sign(seen[axis])
    above = axes[2] if axis != 2 else axes[1]
    return axis * 2 + int(seen[axis] > 0), np.cross(above, out), above


def flatten(corners, normals, patch, scale):
    """Texture coordinates for each corner. Triangles with the same `patch` = (stone, side) share
    one; `right` and `above` of it come with the triangle."""
    number, right, above = patch
    flat = np.stack([(corners * right[:, None]).sum(-1), (corners * above[:, None]).sum(-1)], -1) * scale[:, None, None]
    key = np.concatenate([np.round(corners.reshape(-1, 3), 5), np.repeat(number, 3)[:, None]], 1)
    _, first, faces = np.unique(key, axis=0, return_index=True, return_inverse=True)
    data = bpy.data.meshes.new("flat")
    data.from_pydata(corners.reshape(-1, 3)[first].tolist(), [], faces.reshape(-1, 3).tolist())
    item = bpy.data.objects.new("flat", data)
    bpy.context.scene.collection.objects.link(item)
    if len(data.polygons) != len(corners):
        raise SystemExit("Blender dropped triangles")
    data.uv_layers.new(name="uv").data.foreach_set("uv", flat.astype(np.float32).ravel())
    bpy.ops.object.select_all(action="DESELECT")
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, margin=MARGIN, margin_method="FRACTION", shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(data.loops) * 2, np.float32)
    data.uv_layers["uv"].data.foreach_get("uv", uv)
    bpy.data.objects.remove(item)
    return uv.reshape(-1, 3, 2).astype(float)
