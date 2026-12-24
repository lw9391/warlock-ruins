"""Builds the warlock `quaternius` from two packs by Quaternius (CC0): the ranger's clothes, the
hero's head and the beard, with a skirt, a cape and sleeves of our own.

    python tools/assets/heroes/quaternius/build.py <packs> [<folder for pictures>]

<packs> holds the unpacked "Universal Base Characters[Standard]" in base/ and "Modular Character
Outfits - Fantasy[Standard]" in outfits/. They are too large for the repository.
"""

import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(HERE), HERE]

import bake  # noqa: E402
import cloth  # noqa: E402
import common  # noqa: E402
import face  # noqa: E402
import paint  # noqa: E402
import parts  # noqa: E402
import trim  # noqa: E402

CLOSE = {"front": (-0.35, -1)}


def dress(packs, armature):
    """All pieces, each a mesh of its own, bound to the bones by their weights."""
    chance = np.random.default_rng(7)
    skeleton = parts.Skeleton(armature)
    worn = parts.load_parts(packs, armature)
    face.shape(worn)
    worn["skirt"] = cloth.skirt(skeleton, chance)
    worn["cape"] = cloth.cape([worn["vest"], worn["arms"]], skeleton, chance)
    for side in "lr":
        worn[f"sleeve_{side}"] = cloth.sleeve(skeleton, side, chance)
    trim.make_room(worn)
    trim.drop_hidden(worn)
    trim.thin(worn)
    return worn


def image(name, pixels, is_colour):
    rows, columns = pixels.shape[:2]
    made = bpy.data.images.new(name, columns, rows, alpha=False)
    made.colorspace_settings.name = "sRGB" if is_colour else "Non-Color"
    full = np.dstack([pixels, np.ones((rows, columns))])[::-1].astype(np.float32)
    made.pixels.foreach_set(full.ravel())
    made.pack()
    return made


def clothe(body, colour, normal):
    """The one material, with the two pictures and nothing else."""
    body.data.materials.clear()
    for old in list(bpy.data.materials):
        bpy.data.materials.remove(old)
    for old in list(bpy.data.images):
        bpy.data.images.remove(old)
    material = bpy.data.materials.new("warlock")
    material.use_nodes = True
    material.use_backface_culling = False
    nodes, links = material.node_tree.nodes, material.node_tree.links
    surface = nodes["Principled BSDF"]
    surface.inputs["Roughness"].default_value = 1.0
    surface.inputs["Specular IOR Level"].default_value = 0.0
    shown = nodes.new("ShaderNodeTexImage")
    shown.image = image("colour", colour, True)
    links.new(shown.outputs[0], surface.inputs["Base Color"])
    bumps = nodes.new("ShaderNodeTexImage")
    bumps.image = image("normal", normal, False)
    turn = nodes.new("ShaderNodeNormalMap")
    links.new(bumps.outputs[0], turn.inputs["Color"])
    links.new(turn.outputs[0], surface.inputs["Normal"])
    body.data.materials.append(material)
    body.data.uv_layers.remove(body.data.uv_layers["source"])
    body.data.attributes.remove(body.data.attributes["piece"])


def review(armature, folder):
    common.pictures(folder, "rest")
    common.pose(armature, common.STRIDE)
    common.pictures(folder, "stride", {"side": (-1, -0.1), "back": (0.45, 1)})
    common.pose(armature, common.CAST)
    common.pictures(folder, "cast", {"front": (-0.35, -1)})
    common.pose(armature, {})
    common.pictures(folder, "face", CLOSE, at=1.66, distance=1.9, size=(700, 700))


def main(packs, folder=None):
    common.new_scene()
    armature = common.load_skeleton()
    worn = dress(packs, armature)
    body, names = bake.join(worn)
    bake.unwrap(body, names)
    colour, normal = paint.Painter(bake.Baker(body, packs), names).paint()
    clothe(body, colour, normal)
    common.bind(body, armature)
    common.export(body, armature, "quaternius")
    if folder:
        for made in ("colour", "normal"):
            bpy.data.images[made].save(filepath=os.path.join(folder, f"{made}.png"))
        review(armature, folder)


if __name__ == "__main__":
    main(*sys.argv[1:])
