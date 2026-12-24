"""One mesh with one unwrap, and pictures of it from which the paint is made."""

import os

import bpy
import numpy as np

import parts

# How much room each piece gets in the picture, for its size. The back is seen most, the face nearest.
DENSITY = {
    "head": 2.0, "eyes": 2.2, "brows": 1.0, "beard": 1.25, "hood": 1.25, "vest": 1.0, "cape": 1.2,
    "skirt": 0.85, "belts": 1.0, "bracers": 0.9, "fingers": 0.8, "arms": 0.7, "sleeve_l": 0.9,
    "sleeve_r": 0.9, "boots": 0.62, "legs": 0.45,
}
SIZE = 2048
MARGIN = 0.0022
SHARP = np.radians(48)
OCCLUSION_SAMPLES = 48

RANGER = f"{parts.OUTFITS}/Textures/Ranger"
SKIN = f"{parts.BASE}/Base Characters"
HAIR = f"{parts.BASE}/Hairstyles/Textures"
# Colour and normal picture of the pack for each piece. Those for Godot are the ones that glTF wants.
CLOTHES = (f"{RANGER}/T_Ranger_BaseColor.png", f"{RANGER}/T_Ranger_Normal.png")
MAN = (f"{SKIN}/Textures/T_Superhero_Male_Ligh.png",
       f"{SKIN}/Textures/Normals Unity - Godot/T_Superhero_Male_Normal.png")
BEARD = (f"{HAIR}/T_Hair_1_BaseColor.png", f"{HAIR}/Normals Unity - Godot/T_Hair_1_Normal.png")
PICTURES = {
    **{name: CLOTHES for name in ("hood", "vest", "belts", "arms", "bracers", "legs", "boots")},
    "head": MAN, "fingers": MAN, "beard": BEARD, "brows": BEARD,
    "eyes": (f"{SKIN}/Textures/T_Eye_Brown.png",
             f"{SKIN}/Textures/Normals Unity - Godot/T_Eye_Normal.png"),
}


def join(worn):
    """One mesh. The number of the piece that a face comes from stays in `piece`."""
    names = sorted(worn)
    for number, name in enumerate(names):
        mesh = worn[name]
        mesh.data.materials.clear()
        mesh.data.materials.append(bpy.data.materials.new(name))
        for layer in [a for a in mesh.data.color_attributes]:
            mesh.data.color_attributes.remove(layer)
        for layer in [u.name for u in mesh.data.uv_layers if u.name != "source"]:
            mesh.data.uv_layers.remove(mesh.data.uv_layers[layer])
        if mesh.data.has_custom_normals:
            bpy.context.view_layer.objects.active = mesh
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        pieces = mesh.data.attributes.new("piece", "INT", "FACE")
        pieces.data.foreach_set("value", np.full(len(mesh.data.polygons), number, np.int32))
    bpy.ops.object.select_all(action="DESELECT")
    for mesh in worn.values():
        mesh.select_set(True)
    body = worn["vest"]
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = body.data.name = "warlock"
    body.data.shade_smooth()
    body.data.set_sharp_from_angle(angle=SHARP)
    return body, names


def unwrap(body, names):
    """The packs' own unwraps, every island scaled by how much it is seen, packed into one square."""
    atlas = body.data.uv_layers.new(name="atlas", do_init=True)
    body.data.uv_layers.active = atlas
    atlas.active_render = True
    parts_mode(body)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    places = np.empty(len(body.data.loops) * 2)
    atlas = body.data.uv_layers["atlas"]
    atlas.data.foreach_get("uv", places)
    pieces = np.empty(len(body.data.polygons), np.int32)
    body.data.attributes["piece"].data.foreach_get("value", pieces)
    sides = np.empty(len(body.data.polygons), np.int32)
    body.data.polygons.foreach_get("loop_total", sides)
    scale = np.array([DENSITY[name] for name in names])[np.repeat(pieces, sides)]
    atlas.data.foreach_set("uv", (places.reshape(-1, 2) * scale[:, None]).ravel())
    parts_mode(body)
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=MARGIN,
                            shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    atlas = body.data.uv_layers["atlas"]
    atlas.data.foreach_get("uv", places)
    flat = places.reshape(-1, 2)
    print(f"unwrap from {flat.min(0).round(3)} to {flat.max(0).round(3)}")


def parts_mode(body):
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")


def picture(packs, path, colour):
    image = bpy.data.images.load(os.path.join(packs, path), check_existing=True)
    image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    return image


class Baker:
    """Pictures of the mesh in its new unwrap. Every one is an array [row, column, channel], top first."""

    def __init__(self, body, packs):
        self.body, self.packs = body, packs
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.use_denoising = False
        scene.render.bake.margin = 6
        scene.render.bake.margin_type = "EXTEND"
        for material in body.data.materials:
            material.use_nodes = True
            material.node_tree.nodes.clear()

    def bake(self, kind, build, samples=1, size=SIZE, **options):
        """`build(nodes, links, piece)` returns what the surface of a piece shows."""
        target = bpy.data.images.new(kind, size, size, alpha=False, float_buffer=True)
        target.colorspace_settings.name = "Non-Color"
        for material in self.body.data.materials:
            tree = material.node_tree
            tree.nodes.clear()
            shader = build(tree, material.name.split(".")[0])
            output = tree.nodes.new("ShaderNodeOutputMaterial")
            tree.links.new(shader, output.inputs["Surface"])
            image = tree.nodes.new("ShaderNodeTexImage")
            image.image = target
            tree.nodes.active = image
        bpy.context.scene.cycles.samples = samples
        parts_mode(self.body)
        bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.bake(type=kind, uv_layer="atlas", **options)
        pixels = np.empty(size * size * 4, np.float32)
        target.pixels.foreach_get(pixels)
        bpy.data.images.remove(target)
        return pixels.reshape(size, size, 4)[::-1, :, :3]

    def shown(self, value):
        """Whatever `value(tree, piece)` gives, without any light."""
        def build(tree, piece):
            glow = tree.nodes.new("ShaderNodeEmission")
            tree.links.new(value(tree, piece), glow.inputs["Color"])
            return glow.outputs[0]
        return self.bake("EMIT", build)

    def source(self, tree, path, colour):
        place = tree.nodes.new("ShaderNodeUVMap")
        place.uv_map = "source"
        image = tree.nodes.new("ShaderNodeTexImage")
        image.image = picture(self.packs, path, colour)
        tree.links.new(place.outputs[0], image.inputs[0])
        return image.outputs[0]

    def colour(self):
        def value(tree, piece):
            if piece in PICTURES:
                return self.source(tree, PICTURES[piece][0], True)
            return tree.nodes.new("ShaderNodeRGB").outputs[0]
        return self.shown(value)

    def position(self):
        return self.shown(lambda tree, _: tree.nodes.new("ShaderNodeNewGeometry").outputs["Position"])

    def facing(self):
        """Directions of the surface in the world."""
        return self.shown(lambda tree, _: tree.nodes.new("ShaderNodeNewGeometry").outputs["Normal"])

    def place(self):
        """Metres across and down in our own cloth."""
        def value(tree, _):
            place = tree.nodes.new("ShaderNodeUVMap")
            place.uv_map = "source"
            return place.outputs[0]
        return self.shown(value)

    def piece(self):
        def value(tree, _):
            number = tree.nodes.new("ShaderNodeAttribute")
            number.attribute_name = "piece"
            return number.outputs["Fac"]
        return np.rint(self.shown(value)[..., 0]).astype(int)

    def normal(self):
        def build(tree, piece):
            skin = tree.nodes.new("ShaderNodeBsdfDiffuse")
            if piece in PICTURES:
                turn = tree.nodes.new("ShaderNodeNormalMap")
                turn.uv_map = "source"
                tree.links.new(self.source(tree, PICTURES[piece][1], False), turn.inputs["Color"])
                tree.links.new(turn.outputs[0], skin.inputs["Normal"])
            return skin.outputs[0]
        return self.bake("NORMAL", build, normal_space="TANGENT") * 2 - 1

    def occlusion(self, size=SIZE // 2):
        # Only near things count: the skirt must not blacken the trousers.
        bpy.context.scene.world = world = bpy.data.worlds.new("open")
        world.light_settings.distance = 0.22
        shade = self.bake("AO", lambda tree, _: tree.nodes.new("ShaderNodeBsdfDiffuse").outputs[0],
                          samples=OCCLUSION_SAMPLES, size=size)
        return shade[..., 0].repeat(SIZE // size, 0).repeat(SIZE // size, 1)
