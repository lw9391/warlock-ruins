"""Carries shape and shading from the fine meshes to the pictures of the coarse one."""

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from atlas import RECTS, SIZE
from cloth import smooth

SHADE = "shade"  # colour of the fine meshes: red is openness to the sky, green is how much it bulges
REST = 2.0       # added to positions, because pictures of light cannot be negative


def openness(points, normals, surfaces, reach=0.35, rays=32):
    """How much of the half-sphere above each point is free of other surfaces, 0 to 1."""
    k = np.arange(rays) + 0.5
    z, turn = np.sqrt(1 - k / rays), k * np.pi * (1 + 5**0.5)
    ways = np.stack([np.cos(turn) * np.sqrt(1 - z * z), np.sin(turn) * np.sqrt(1 - z * z), z], -1)
    trees = [BVHTree.FromPolygons(p.tolist(), f.tolist()) for p, f in surfaces]
    helper = np.where(np.abs(normals[:, :1]) > 0.8, (0, 1.0, 0), (1.0, 0, 0))
    side = np.cross(normals, helper)
    side /= np.linalg.norm(side, axis=1)[:, None] + 1e-12
    other = np.cross(normals, side)
    result = np.zeros(len(points))
    starts = points + normals * 0.003
    for n in range(len(points)):
        start = Vector(starts[n])
        for way in ways @ np.stack([side[n], other[n], normals[n]]):
            ray, nearest = Vector(way), reach
            for tree in trees:
                distance = tree.ray_cast(start, ray, nearest)[3]
                if distance is not None:
                    nearest = distance
            result[n] += (nearest / reach) ** 0.5
    return result / rays


def arrays(item):
    mesh = item.data
    points, normals = np.empty((2, len(mesh.vertices) * 3), np.float32)
    mesh.vertices.foreach_get("co", points)
    mesh.vertices.foreach_get("normal", normals)
    faces = np.array([[*f.vertices] if len(f.vertices) == 4 else [*f.vertices, f.vertices[2]] for f in mesh.polygons])
    return points.reshape(-1, 3).astype(float), normals.reshape(-1, 3).astype(float), faces


def shade(items):
    """Writes openness and bulging into the fine meshes, each seen among all the others."""
    data = [arrays(item) for item in items]
    surfaces = [(points, faces) for points, _, faces in data]
    for item, (points, normals, faces) in zip(items, data):
        free = smooth(openness(points, normals, surfaces), faces, 1)
        bulge = ((points - smooth(points, faces, 12)) * normals).sum(1)
        colour = np.stack([free, np.clip(0.5 + bulge / 0.008, 0, 1), np.zeros_like(free), np.ones_like(free)], -1)
        item.data.color_attributes.new(SHADE, "FLOAT_COLOR", "POINT").data.foreach_set(
            "color", colour.astype(np.float32).ravel())


def vertex_data(item):
    """Positions, normals and, of a fine mesh, shade, for each vertex."""
    points, normals, _ = arrays(item)
    layer = item.data.color_attributes.get(SHADE)
    colour = np.zeros(len(points) * 4, np.float32)
    if layer:
        layer.data.foreach_get("color", colour)
    return points, normals, colour.reshape(-1, 4)[:, :3].astype(float)


def from_grid(results, name, coarse, fine, border=3):
    """Fills one rectangle of the baked pictures from the two grids of a garment's patch.

    They are the same grid at two sizes, so no rays are needed that could miss in a deep fold.
    `coarse` is (points, normals) and `fine` (normals, shade), each rows x columns x 3."""
    from scipy.ndimage import map_coordinates
    x, y, width, height = RECTS[name]
    rows, columns = np.mgrid[max(y - border, 0):min(y + height + border, SIZE),
                             max(x - border, 0):min(x + width + border, SIZE)]
    across = np.clip((columns - x) / (width - 1), 0, 1)
    up = np.clip(1 - (rows - y) / (height - 1), 0, 1)

    def spread(grid):
        place = [up * (grid.shape[0] - 1), across * (grid.shape[1] - 1)]
        return np.stack([map_coordinates(grid[..., k], place, order=1, mode="nearest") for k in range(3)], -1)

    def unit(vectors):
        return vectors / (np.linalg.norm(vectors, axis=-1, keepdims=True) + 1e-12)

    points, normals = coarse
    along = unit(np.gradient(points, axis=1))
    if np.allclose(points[:, 0], points[:, -1]):
        along[:, 0] = along[:, -1] = unit(along[:, 0] + along[:, -1])
    outwards, along, detail = unit(spread(normals)), spread(along), unit(spread(fine[0]))
    along = unit(along - outwards * (along * outwards).sum(-1, keepdims=True))
    upwards = np.cross(outwards, along)
    results["place"][rows, columns] = spread(points)
    results["shade"][rows, columns] = spread(fine[1])
    results["normal"][rows, columns] = np.stack([(detail * way).sum(-1) for way in (along, upwards, outwards)], -1)


def glow(tree, kind):
    """Makes a material shine with what is to be baked."""
    nodes, links = tree.nodes, tree.links
    nodes.clear()
    light, output = nodes.new("ShaderNodeEmission"), nodes.new("ShaderNodeOutputMaterial")
    links.new(light.outputs[0], output.inputs[0])
    if kind == "place":
        place, add = nodes.new("ShaderNodeNewGeometry"), nodes.new("ShaderNodeVectorMath")
        add.inputs[1].default_value = (REST,) * 3
        links.new(place.outputs["Position"], add.inputs[0])
        links.new(add.outputs[0], light.inputs[0])
    else:
        source = nodes.new("ShaderNodeAttribute")
        source.attribute_name = SHADE
        links.new(source.outputs["Color"], light.inputs[0])


def bake(pairs, samples=8):
    """`pairs` are (coarse, fine or None, reach). Returns place, shade and normals as (SIZE, SIZE, 3), top first."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    settings = scene.render.bake
    settings.margin, settings.margin_type, settings.use_clear = 6, "EXTEND", False
    results = {}
    everything = [item for pair in pairs for item in pair[:2] if item]
    for what, start in (("place", 0.0), ("shade", 0.6), ("normal", 0.5)):
        image = bpy.data.images.new(what, SIZE, SIZE, float_buffer=True, is_data=True)
        first = np.full((SIZE, SIZE, 4), start, np.float32)
        if what == "normal":
            first[:, :, 2] = 1
        image.pixels.foreach_set(first.ravel())
        material = bpy.data.materials.new(what)
        material.use_nodes = True
        glow(material.node_tree, what)
        target = material.node_tree.nodes.new("ShaderNodeTexImage")
        target.image = image
        material.node_tree.nodes.active = target
        for low, high, reach in pairs:
            for item in everything:
                item.hide_render = item not in (low, high)
            for item in (low, high):
                if item:
                    item.data.materials.clear()
                    item.data.materials.append(material)
            across = high is not None and what != "place"
            if high is None and what != "place":
                continue
            bpy.ops.object.select_all(action="DESELECT")
            low.select_set(True)
            if across:
                high.select_set(True)
            bpy.context.view_layer.objects.active = low
            bpy.ops.object.bake(type="NORMAL" if what == "normal" else "EMIT", use_selected_to_active=across,
                                cage_extrusion=reach, max_ray_distance=reach * 2.2, use_clear=False)
        pixels = np.empty(SIZE * SIZE * 4, np.float32)
        image.pixels.foreach_get(pixels)
        results[what] = pixels.reshape(SIZE, SIZE, 4)[::-1, :, :3].astype(float)
        bpy.data.images.remove(image)
    for item in everything:
        item.hide_render = False
        item.data.materials.clear()
    results["place"] -= REST
    results["normal"] = results["normal"] * 2 - 1
    return results
