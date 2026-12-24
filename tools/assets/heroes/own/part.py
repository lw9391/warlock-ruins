"""One piece of the figure in its two versions: detailed, and the one the game gets."""

from dataclasses import dataclass

import bpy
import numpy as np

PICTURE = 1024
GUTTER = 3  # empty pixels around each part's rectangle


@dataclass
class Part:
    name: str
    vertices: np.ndarray                    # of the game's mesh
    faces: list                             # corners as vertex numbers
    corners: np.ndarray                     # texture coordinates of each corner of each face, in order
    weights: dict                           # bone -> weight of each vertex
    fine_vertices: np.ndarray
    fine_faces: np.ndarray
    fine_colours: np.ndarray                # sRGB, 0 to 1
    fine_corners: np.ndarray | None = None  # set when both versions share their texture coordinates
    mirrored: bool = False                  # also used, mirrored, for his right side


def in_rectangle(uv, rectangle):
    """Moves coordinates from 0..1 (v downwards) into a rectangle of the picture in pixels."""
    x0, y0, x1, y1 = rectangle
    x = x0 + GUTTER + uv[:, 0] * (x1 - x0 - 2 * GUTTER)
    y = y0 + GUTTER + uv[:, 1] * (y1 - y0 - 2 * GUTTER)
    return np.stack([x / PICTURE, 1 - y / PICTURE], -1)


def object_of(name, vertices, faces, corners=None, colours=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(np.asarray(vertices).tolist(), [], [list(map(int, face)) for face in faces])
    if corners is not None:
        mesh.uv_layers.new(name="uv").data.foreach_set("uv", np.asarray(corners, np.float32).ravel())
    if colours is not None:
        linear = np.where(colours <= 0.04045, colours / 12.92, ((np.clip(colours, 0, 1) + 0.055) / 1.055) ** 2.4)
        layer = mesh.color_attributes.new("paint", "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", np.append(linear, np.ones((len(linear), 1)), 1).astype(np.float32).ravel())
    mesh.shade_smooth()
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    return item


def arrays_of(item):
    """Vertices and triangles of a mesh object, modifiers applied."""
    mesh = item.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    mesh.calc_loop_triangles()
    vertices = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", vertices)
    faces = np.empty(len(mesh.loop_triangles) * 3, np.int32)
    mesh.loop_triangles.foreach_get("vertices", faces)
    return vertices.reshape(-1, 3).astype(float), faces.reshape(-1, 3)


def fewer(vertices, faces, count):
    """The same shape with about `count` triangles."""
    item = object_of("fewer", vertices, faces)
    modifier = item.modifiers.new("fewer", "DECIMATE")
    modifier.ratio = min(1.0, count / len(faces))
    modifier.use_collapse_triangulate = True
    result = arrays_of(item)
    bpy.data.objects.remove(item)
    return result


def drop(vertices, faces, keep):
    """Keeps only some faces, and the vertices they use."""
    faces = faces[keep]
    used, faces = np.unique(faces, return_inverse=True)
    return vertices[used], faces.reshape(-1, 3)


def unfold(vertices, faces, group, rectangles):
    """Flattens each group of faces and lays it, as large as fits, into its rectangle. Seams run
    where groups meet."""
    item = object_of("unfold", vertices, faces, np.zeros((len(faces) * 3, 2)))
    mesh = item.data
    edges = {}
    for face, corners in enumerate(faces):
        for a, b in zip(corners, np.roll(corners, -1)):
            edges.setdefault((min(a, b), max(a, b)), []).append(face)
    for edge in mesh.edges:
        sides = edges[tuple(sorted(edge.vertices))]
        edge.use_seam = bool(len(sides) == 2 and group[sides[0]] != group[sides[1]])
    bpy.ops.object.select_all(action="DESELECT")
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0)
    bpy.ops.uv.minimize_stretch(iterations=40)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(faces) * 6, np.float32)
    mesh.uv_layers["uv"].data.foreach_get("uv", uv)
    bpy.data.objects.remove(item)
    uv = uv.reshape(-1, 3, 2).astype(float)
    for number, rectangle in enumerate(rectangles):
        chosen = group == number
        uv[chosen] = _fit(uv[chosen], vertices[faces[chosen]], rectangle)
    return uv.reshape(-1, 2)


def _fit(uv, corners, rectangle):
    """Turns a flat piece upright (up in space is up in the picture, or along the longer side) and
    scales it into its rectangle."""
    x0, y0, x1, y1 = rectangle
    flat = uv.reshape(-1, 2)
    area = lambda t: ((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1])
                      - (t[:, 1, 1] - t[:, 0, 1]) * (t[:, 2, 0] - t[:, 0, 0])).sum()
    if area(uv) < 0:  # never mirrored, so that relief points outwards
        flat = flat * [-1, 1]
    best = None
    for angle in np.linspace(0, np.pi, 90, endpoint=False):
        turned = flat @ np.array([[np.cos(angle), np.sin(angle)], [-np.sin(angle), np.cos(angle)]])
        size = np.ptp(turned, axis=0)
        scale = min((x1 - x0 - 2 * GUTTER) / size[0], (y1 - y0 - 2 * GUTTER) / size[1])
        if best is None or scale > best[0]:
            best = scale, turned
    scale, turned = best
    if np.corrcoef(turned[:, 1], corners.reshape(-1, 3)[:, 2])[0, 1] < 0:
        turned = -turned
    turned = (turned - turned.min(0)) * scale
    spare = np.array([x1 - x0, y1 - y0]) - 2 * GUTTER - turned.max(0)
    turned = turned + spare / 2 + GUTTER
    return np.stack([(x0 + turned[:, 0]) / PICTURE, 1 - (y1 - turned[:, 1]) / PICTURE], -1).reshape(-1, 3, 2)
