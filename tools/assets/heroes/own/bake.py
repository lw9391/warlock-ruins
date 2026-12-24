"""Paints the detailed meshes onto the two pictures of the game's mesh."""

import bpy
import numpy as np

from part import PICTURE, object_of

CAGE, REACH = 0.004, 0.014          # how far outside the game's mesh to start looking, and how far to look
SHADE_REACH = 0.16                  # folds and layers nearer than this shade each other
SHADE = 0.72                        # how much of that shade is painted in
DARKEST = 0.25                      # layers that touch would be black
SHADE_TINT = np.array([0.95, 0.96, 1.10])


def _painter():
    """One material that can glow with paint, direction, tangent or shade."""
    material = bpy.data.materials.new("bake")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    new = tree.nodes.new
    glow, output, picture = new("ShaderNodeEmission"), new("ShaderNodeOutputMaterial"), new("ShaderNodeTexImage")
    tree.links.new(glow.outputs[0], output.inputs[0])
    tree.nodes.active = picture

    attribute, kept_shade = new("ShaderNodeAttribute"), new("ShaderNodeAttribute")
    attribute.attribute_name, kept_shade.attribute_name = "paint", "kept_shade"
    shade = new("ShaderNodeAmbientOcclusion")
    shade.samples = 8
    shade.inputs["Distance"].default_value = SHADE_REACH
    tangent = new("ShaderNodeTangent")
    tangent.direction_type = "UV_MAP"
    tangent.uv_map = "uv"

    def halved(socket):
        node = new("ShaderNodeVectorMath")
        node.operation = "MULTIPLY_ADD"
        tree.links.new(socket, node.inputs[0])
        node.inputs[1].default_value = node.inputs[2].default_value = (0.5,) * 3
        return node.outputs[0]

    sockets = {"paint": attribute.outputs["Color"], "shade": shade.outputs["AO"],
               "kept_shade": kept_shade.outputs["Color"],
               "direction": halved(new("ShaderNodeNewGeometry").outputs["Normal"]), "tangent": halved(tangent.outputs[0])}

    def show(name):
        tree.links.new(sockets[name], glow.inputs[0])

    return material, picture, show


def _picture(name):
    image = bpy.data.images.new(name, PICTURE, PICTURE, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    image.generated_color = (0, 0, 0, 0)
    return image


def _pixels(image):
    values = np.empty(PICTURE * PICTURE * 4, np.float32)
    image.pixels.foreach_get(values)
    return values.reshape(PICTURE, PICTURE, 4)


def _joined(name, meshes):
    """`meshes`: vertices, faces, corners, colours."""
    vertices, faces, corners, colours, start = [], [], [], [], 0
    for v, f, c, k in meshes:
        vertices.append(v)
        faces += [np.asarray(face) + start for face in f]
        corners.append(c if c is not None else np.zeros((sum(len(face) for face in f), 2)))
        colours.append(k if k is not None else np.zeros((len(v), 3)))
        start += len(v)
    return object_of(name, np.concatenate(vertices), faces, np.concatenate(corners), np.concatenate(colours))


def _bake(target, sources, samples):
    scene = bpy.context.scene
    scene.cycles.samples = samples
    bpy.ops.object.select_all(action="DESELECT")
    for source in sources:
        source.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.bake(type="EMIT", use_clear=False, margin=2, margin_type="EXTEND",
                        use_selected_to_active=bool(sources), cage_extrusion=CAGE if sources else 0,
                        max_ray_distance=REACH if sources else 0)


def _shade_points(item):
    """Keeps the shade at each vertex, because looked at through the game's mesh all is in its shade."""
    layer = item.data.color_attributes.new("kept_shade", "FLOAT_COLOR", "POINT")
    item.data.color_attributes.active_color = layer
    bpy.context.scene.cycles.samples = 16
    bpy.ops.object.select_all(action="DESELECT")
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.bake(type="EMIT", target="VERTEX_COLORS", use_clear=False)


def bake(parts):
    """The colour picture and the normal picture, as arrays of 0 to 1, lowest row first."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.use_denoising = False
    material, target, show = _painter()

    same = [p for p in parts if p.fine_corners is not None]
    other = [p for p in parts if p.fine_corners is None]
    fine_cloth = _joined("fine_cloth", [(p.fine_vertices, p.fine_faces, p.fine_corners, p.fine_colours) for p in same])
    fine_solid = _joined("fine_solid", [(p.fine_vertices, p.fine_faces, None, p.fine_colours) for p in other])
    game_solid = _joined("game_solid", [(p.vertices, p.faces, p.corners, None) for p in other])
    game = _joined("game", [(p.vertices, p.faces, p.corners, None) for p in parts])
    for item in (fine_cloth, fine_solid, game_solid, game):
        item.data.materials.append(material)

    images = {}
    game.hide_render = game_solid.hide_render = True
    show("shade")
    _shade_points(fine_solid)
    for name, samples in (("paint", 1), ("direction", 1), ("shade", 12)):
        images[name] = target.image = _picture(name)
        show(name)
        game_solid.hide_render = True
        _bake(fine_cloth, [], samples)
        game_solid.hide_render = False
        if name == "shade":
            show("kept_shade")
        _bake(game_solid, [fine_solid], 1)
    game.hide_render = False
    for item in (fine_cloth, fine_solid, game_solid):
        item.hide_render = True
    for name, view in (("game_direction", "direction"), ("tangent", "tangent")):
        images[name] = target.image = _picture(name)
        show(view)
        _bake(game, [], 1)

    values = {name: _pixels(image) for name, image in images.items()}
    filled = values["paint"][..., 3] > 0.5
    way = lambda name: _unit(values[name][..., :3] * 2 - 1)
    fine, out, across = way("direction"), way("game_direction"), way("tangent")
    across = _unit(across - out * (across * out).sum(-1, keepdims=True))
    up = np.cross(out, across)          # no part is mirrored in the picture, so this is always up
    normal = np.stack([(fine * axis).sum(-1) for axis in (across, up, out)], -1)
    normal[..., 2] = np.maximum(normal[..., 2], 0.15)
    normal = _unit(normal) * 0.5 + 0.5
    normal[~filled] = (0.5, 0.5, 1.0)

    linear = np.clip(values["paint"][..., :3], 0, 1)
    colour = np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)
    shade = 1 - SHADE * (1 - np.clip(values["shade"][..., :1], DARKEST, 1))
    colour = np.clip(colour * shade ** (1 / SHADE_TINT), 0, 1)
    colour[~filled] = colour[filled].mean(0)

    for item in (fine_cloth, fine_solid, game_solid, game):
        bpy.data.objects.remove(item)
    for image in images.values():
        bpy.data.images.remove(image)
    bpy.data.materials.remove(material)
    return colour, normal


def _unit(vectors):
    return vectors / np.maximum(np.linalg.norm(vectors, axis=-1, keepdims=True), 1e-6)
