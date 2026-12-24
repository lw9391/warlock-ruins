"""Builds public/assets/characters/heroes/makehuman.glb: MakeHuman's body in our clothes.

    BLENDER_USER_RESOURCES=<folder with MPFB installed> python tools/assets/heroes/makehuman/build.py

`--work <folder>` keeps the draped cloth and the baked pictures there, so that a later run with the
same cut can start from them, and puts pictures for review there as well. `--from drape|bake|paint`
says where to start again (default: drape).
"""

import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]

import bpy
import numpy as np
from scipy import spatial

import baking
import body as human
import cloth
import things
from atlas import SIZE, to_uv
from cloth import DETAIL, smooth, smoothstep
from common import CAST, STRIDE, bind, export, load_skeleton, new_scene, pictures, pose
from paint import Painter

SEED = 7
STEPS = ("drape", "bake", "paint")

WAIST = cloth.BELT["z"]

SKIRT_FLARE = 0.36        # how much wider the skirt is made after draping, for room to walk
HEM = {"usual": 0.045, "deep": 0.14, "notches": 9, "extent": 0.45}      # share of the skirt's height
MANTLE_HEM = {"usual": 0.05, "deep": 0.20, "notches": 6, "extent": 0.6}


# --- Cloth ------------------------------------------------------------------------------------

def tear(garment, name, shape, rng):
    """Makes a hem ragged by pulling its lowest rows up, more in some columns than in others."""
    ids = garment.patches[name][0]
    rows, columns = ids.shape[0] - 1, (ids.shape[1] - 1) // DETAIL
    cut = rng.uniform(0, shape["usual"], columns)
    deep = rng.choice(columns, shape["notches"], replace=False)
    cut[deep] = rng.uniform(0.45, 1.0, len(deep)) * shape["deep"]
    cut = np.append(cut, cut[0])
    fine = np.interp(np.arange(columns * DETAIL + 1) / DETAIL, np.arange(columns + 1), cut)
    grid, extent = garment.points[ids], shape["extent"]
    up = np.arange(rows + 1) / rows
    for c in range(len(fine)):
        source = np.where(up < extent, fine[c] + up * (1 - fine[c] / extent), up)
        for axis in range(3):
            garment.points[ids[:, c], axis] = np.interp(source, up, grid[:, c, axis])
    return fine, extent


def drape_all(body, work, start):
    """Robe and cowl, draped. From the files of an earlier run if there are any and that is asked for."""
    rng = np.random.default_rng(SEED)
    robe, cowl = cloth.make_robe(rng), cloth.make_cowl(rng)
    saved = os.path.join(work, "draped.npz") if work else None
    if saved and start != "drape" and os.path.exists(saved):
        data = np.load(saved)
        robe.points, cowl.points = data["robe"], data["cowl"]
    else:
        skin = body.faces[body.skin]
        middle = body.points[skin].mean(1)
        trunk = skin[(middle[:, 2] < 1.56) & (np.abs(middle[:, 0]) < 0.50)]
        robe.points = cloth.drape_robe(robe, (body.points, trunk))
        upper = skin[middle[:, 2] > 1.45]
        cowl.points = cloth.drape_cowl(cowl, (robe.points, robe.faces()), (body.points, upper))
        if saved:
            np.savez(saved, robe=robe.points, cowl=cowl.points)
    robe.points = smooth(robe.points, robe.faces(), 2)
    cowl.points = smooth(cowl.points, cowl.faces(), 2)
    drop = WAIST - robe.points[:, 2]
    skirt = np.unique(robe.patches["skirt"][0])
    wider = 1 + SKIRT_FLARE * smoothstep(-0.1, 0.8, drop[skirt])
    robe.points[skirt, 0] *= wider
    robe.points[skirt, 1] = (robe.points[skirt, 1] + 0.022) * wider - 0.022
    cuts = {"skirt": tear(robe, "skirt", HEM, rng), "mantle": tear(cowl, "mantle", MANTLE_HEM, rng)}
    return robe, cowl, cuts


# --- Weights ----------------------------------------------------------------------------------

class Weights:
    """Weights of a set of points: one column for each bone."""

    def __init__(self, bones, values):
        self.bones, self.values = list(bones), values

    def column(self, bone):
        if bone not in self.bones:
            self.bones.append(bone)
            self.values = np.column_stack([self.values, np.zeros(len(self.values))])
        return self.bones.index(bone)

    def blend(self, amount, others):
        """Moves this share of every point's weight over to other bones."""
        self.values = self.values * (1 - amount)[:, None]
        for bone, share in others.items():
            column = self.column(bone)
            self.values[:, column] += amount * share

    def smooth(self, faces, times):
        self.values = smooth(self.values, faces, times)

    def at(self, rows):
        return {bone: self.values[rows, k] for k, bone in enumerate(self.bones)}


def from_body(body, points):
    """The weights of the skin nearest to each point, without hands, head and feet."""
    allowed = ("pelvis", "spine", "clavicle", "upperarm", "lowerarm", "neck")
    keep = [k for k, bone in enumerate(body.bones) if bone.startswith(allowed)]
    skin = np.unique(body.faces[body.skin])
    skin = skin[body.weights[skin][:, keep].sum(1) > 0.8]
    distance, nearest = spatial.cKDTree(body.points[skin]).query(points, k=10)
    share = 1 / (distance + 0.01) ** 2
    values = (body.weights[skin][:, keep][nearest] * share[..., None]).sum(1)
    return Weights([body.bones[k] for k in keep], values / values.sum(1, keepdims=True))


ROBE_BONES = [("front_l", 24), ("side_l", 90), ("back_l", 156), ("back_r", 204), ("side_r", 270), ("front_r", 336)]
KNEE = 0.524  # where the second bone of each strip of the skirt begins


def skirt_shares(points):
    """How the skirt hangs between its six pairs of bones: at most four of them for each point."""
    angle = np.degrees(np.arctan2(points[:, 0], -(points[:, 1] + 0.007))) % 360
    marks = np.array([a for _, a in ROBE_BONES] + [ROBE_BONES[0][1] + 360], float)
    angle = np.where(angle < marks[0], angle + 360, angle)
    place = np.clip(np.searchsorted(marks, angle, "right") - 1, 0, 5)
    between = smoothstep(0, 1, (angle - marks[place]) / (marks[place + 1] - marks[place]))
    lower = 1 - smoothstep(KNEE - 0.13, KNEE + 0.13, points[:, 2])
    shares = {}
    for k, (name, _) in enumerate(ROBE_BONES):
        here = np.where(place == k, 1 - between, 0) + np.where((place + 1) % 6 == k, between, 0)
        shares[f"robe_{name}_1"], shares[f"robe_{name}_2"] = here * (1 - lower), here * lower
    return shares


def robe_weights(body, robe):
    points, faces = robe.points, robe.faces()
    weights = from_body(body, points)
    for side, sign in (("l", 1), ("r", -1)):
        ids = np.unique(robe.patches[f"sleeve_{side}"][0])
        near = points[ids] * (sign, 1, 1)
        steps = np.linspace(0, np.linalg.norm(np.diff(cloth.ARM, axis=0), axis=1).sum(), 60)
        line = np.array([cloth.arm_frame(s)[0] for s in steps])
        along = steps[spatial.cKDTree(line).query(near)[1]]
        amount, bend = np.zeros(len(points)), np.zeros(len(points))
        amount[ids] = smoothstep(0.02, 0.14, along)
        bend[ids] = smoothstep(0.17, 0.33, along)
        weights.blend(amount, {f"upperarm_{side}": 1 - bend, f"lowerarm_{side}": bend})
    weights.smooth(faces, 14)
    z = points[:, 2]
    sleeves = np.zeros(len(points), bool)
    for side in "lr":
        sleeves[robe.patches[f"sleeve_{side}"][0]] = True
    waist = np.where(sleeves, 0, 1 - smoothstep(WAIST + 0.01, WAIST + 0.10, z))
    weights.blend(waist, things.AT_WAIST)
    skirt = np.where(sleeves, 0, 1 - smoothstep(0.86, WAIST - 0.01, z))
    hips = np.where(sleeves, 0, 1 - smoothstep(WAIST - 0.06, WAIST, z))
    weights.blend(hips, {"pelvis": 1.0})
    weights.blend(skirt, skirt_shares(points))
    return weights


def cowl_weights(body, cowl):
    """The mantle moves with shoulders and arms, the hood with the head."""
    weights = from_body(body, cowl.points)
    weights.smooth(cowl.faces(), 45)
    z = cowl.points[:, 2]
    hood = np.zeros(len(z), bool)
    hood[cowl.patches["hood"][0]] = True
    neck = np.where(hood, smoothstep(1.500, 1.575, z), 0)
    head = np.where(hood, smoothstep(1.555, 1.660, z), 0)
    weights.blend(neck, {"neck_01": 1.0})
    weights.blend(head, {"head": 1.0})
    weights.smooth(cowl.faces(), 6)
    return weights


# --- Meshes from cloth ------------------------------------------------------------------------

def coarse(garment, points, weights, names, rects=None, skip=None):
    """Every DETAIL-th vertex of some patches, as a mesh with texture coordinates and weights."""
    quads, uv = [], []
    for name in names:
        ids, cells = garment.patches[name]
        ids, cells = ids[::DETAIL, ::DETAIL], cells[::DETAIL, ::DETAIL].copy()
        if skip is not None:
            cells &= ~skip(points[ids[:-1, :-1]] / 2 + points[ids[1:, 1:]] / 2)
        across, up = np.meshgrid(np.linspace(0, 1, ids.shape[1]), np.linspace(0, 1, ids.shape[0]))
        place = np.stack(to_uv((rects or {}).get(name, name), across, up), -1)
        for grid, into in ((ids, quads), (place, uv)):
            corners = np.stack([grid[:-1, :-1], grid[:-1, 1:], grid[1:, 1:], grid[1:, :-1]], 2)
            into.append(corners[cells])
    quads, uv = np.concatenate(quads), np.concatenate(uv)
    used, index = np.unique(quads, return_inverse=True)
    item = cloth.mesh_object(names[0] + "_low", points[used], index.reshape(-1, 4))
    item.data.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.astype(np.float32).ravel())
    if weights is not None:
        things.set_weights(item, weights.at(used))
    return item, used


def fine(garment, names):
    """The same patches with all their vertices."""
    quads = []
    for ids, cells in (garment.patches[name] for name in names):
        quads.append(np.stack([ids[:-1, :-1], ids[:-1, 1:], ids[1:, 1:], ids[1:, :-1]], 2)[cells])
    quads = np.concatenate(quads)
    used, index = np.unique(quads, return_inverse=True)
    return cloth.mesh_object(names[0] + "_high", garment.points[used], index.reshape(-1, 4)), used


class Sewn:
    """A garment's coarse and fine mesh, and which of its patches fill which rectangle of the picture."""

    def __init__(self, garment, points, weights, rects, skip=None):
        self.garment, self.points, self.rects = garment, points, rects
        self.low, self.low_ids = coarse(garment, points, weights, list(rects), rects, skip)
        self.high, self.high_ids = fine(garment, list(rects))

    def fill(self, baked):
        count = len(self.garment.points)
        normals, detail, shade = np.zeros((3, count, 3))
        normals[self.low_ids] = baking.vertex_data(self.low)[1]
        _, detail[self.high_ids], shade[self.high_ids] = baking.vertex_data(self.high)
        for patch, rect in self.rects.items():
            ids = self.garment.patches[patch][0]
            some = ids[::DETAIL, ::DETAIL]
            baking.from_grid(baked, rect, (self.points[some], normals[some]), (detail[ids], shade[ids]))


def turned_edge(points, rows, weights, gaps, centre, share=0.0):
    """Dark cloth from an opening's edge back inside. `rows` of vertices run inwards along the garment.

    Each is moved off the outer cloth by its gap, plus a share of the way, towards `centre`: a point,
    or None for the middle of its own row."""
    grid = points[rows]
    middle = grid[:, :-1].mean(1, keepdims=True) if centre is None else np.array(centre)
    way = middle - grid
    far = np.linalg.norm(way, axis=-1, keepdims=True)
    grid = grid + way / far * (np.array(gaps)[:, None, None] + share * far * (np.array(gaps) > 0)[:, None, None])
    item = things.grid_object("edge", grid, "inside", up=(1, 0))
    things.set_weights(item, weights.at(rows.ravel()))
    return item


HOOD_CENTRE = (0.0, -0.04, 1.67)


def hood_lining(points, ids, weights, share=0.17, at_nape=0.35):
    """The dark inside of the hood, from every second column, drawn in towards the head.

    At the nape, where the hood folds over the mantle, it is drawn in further to stay out of sight."""
    columns = np.r_[0, np.arange(1, ids.shape[1] - 1, 2), ids.shape[1] - 1]
    grid = points[ids[:, columns]]
    centre = np.array(HOOD_CENTRE) + np.minimum(grid[..., 2:] - 1.62, 0) * (0, 0, 1)
    low = 1 - smoothstep(1.56, 1.64, grid[..., 2])
    back = smoothstep(-0.09, -0.03, grid[..., 1])
    inner = grid + (centre - grid) * (share + (at_nape - share) * low * back)[..., None]
    inner[:, 0], inner[:, -1] = grid[:, 0], grid[:, -1]  # joined to the hood along its opening
    item = things.grid_object("lining", inner, "lining", flip=True)
    things.set_weights(item, weights.at(ids[:, columns].ravel()))
    return item


def mirrored(item):
    """The same for his right side, using the same part of the picture."""
    copy = item.copy()
    copy.data = item.data.copy()
    copy.name = item.name + "_r"
    bpy.context.scene.collection.objects.link(copy)
    for vertex in copy.data.vertices:
        vertex.co.x = -vertex.co.x
    copy.data.flip_normals()
    for group in copy.vertex_groups:
        if group.name.endswith("_l"):
            group.name = group.name[:-2] + "_r?"
        elif group.name.endswith("_r"):
            group.name = group.name[:-2] + "_l?"
    for group in copy.vertex_groups:
        group.name = group.name.rstrip("?")
    return copy


# --- All of it --------------------------------------------------------------------------------

def assemble(body, robe, cowl):
    """Coarse parts in the middle, those to be mirrored, and what the pictures are baked from."""
    robe_faces, cowl_faces = robe.faces(), cowl.faces()
    weights, over = robe_weights(body, robe), cowl_weights(body, cowl)
    low_robe, low_cowl = smooth(robe.points, robe_faces, 3), smooth(cowl.points, cowl_faces, 3)

    # The right sleeve is the left one mirrored, so his right armhole takes the shape of the left one.
    left, right = robe.patches["sleeve_l"][0], robe.patches["sleeve_r"][0]
    pull = np.zeros_like(low_robe)
    wanted = low_robe[left[:, ::-1]] * (-1, 1, 1) - low_robe[right]
    for _ in range(12):
        pull[right] = wanted
        pull = smooth(pull, robe_faces, 2)
    pull[right] = wanted
    low_robe = low_robe + pull

    # Nobody sees the robe under the mantle, except near the mantle's edge.
    mantle = cowl.patches["mantle"][0]
    covered = spatial.cKDTree(np.vstack([low_cowl[mantle[3 * DETAIL:]].reshape(-1, 3),
                                         low_cowl[cowl.patches["hood"][0]].reshape(-1, 3)]))
    rim = spatial.cKDTree(low_cowl[mantle[: 2 * DETAIL]].reshape(-1, 3))

    def under_mantle(places):
        flat = places.reshape(-1, 3)
        found = (covered.query(flat)[0] < 0.075) & (rim.query(flat)[0] > 0.05) & (flat[:, 2] > 1.33)
        return found.reshape(places.shape[:-1])

    trunk = Sewn(robe, low_robe, weights, {"skirt": "skirt", "torso": "torso"}, under_mantle)
    sleeve = Sewn(robe, low_robe, weights, {"sleeve_l": "sleeve"}, under_mantle)
    hooded = Sewn(cowl, low_cowl, over, {"mantle": "mantle", "hood": "hood"})
    face, face_high = human.make_face(body)
    eye, eye_centre = human.make_eye(body)
    hand, hand_high = human.make_hand(body)
    tube = things.make_leg()
    leg = Sewn(tube, tube.points, None, {"leg": "leg"})
    things.set_weights(leg.low, things.leg_weights(tube.points[leg.low_ids]))

    skirt = robe.patches["skirt"][0]
    edges = [
        turned_edge(low_robe, skirt[[0, 2], ::DETAIL], weights, (0, 0.007), None),
        turned_edge(low_cowl, mantle[[0, 3], ::DETAIL], over, (0, 0.007), (0, -0.02, 1.25)),
        hood_lining(low_cowl, cowl.patches["hood"][0][::DETAIL, ::DETAIL], over),
    ]
    cuff = left[[-1, -3, -1 - 5 * DETAIL], ::DETAIL]
    cuff_edge = turned_edge(low_robe, cuff, weights, (0, 0.007, 0.012), None, 0.10)

    skirt_points = low_robe[np.unique(skirt)]
    tree = spatial.cKDTree(low_robe[np.unique(skirt)])

    def near_skirt(places):
        return weights.at(np.unique(skirt)[tree.query(places)[1]])

    small = [*things.make_belt(), things.make_strap(skirt_points, near_skirt), things.make_pouch(skirt_points)]
    sewn = [trunk, sleeve, hooded, leg]
    pairs = [(face, face_high, 0.008), (hand, hand_high, 0.004), *((item, None, 0) for item in small)]
    marks = {"eye": eye_centre, "mouth": body.points[body.parts["lips"]].mean(0),
             "nails": body.points[body.parts["fingernails"]]}
    middle = [trunk.low, hooded.low, face, *edges, *small]
    sides = [sleeve.low, hand, leg.low, eye, cuff_edge]
    return middle, sides, sewn, pairs, marks


def mark_nails(high, nails):
    points = np.array([v.co[:] for v in high.data.vertices])
    layer = high.data.color_attributes[baking.SHADE].data
    for vertex in np.flatnonzero(spatial.cKDTree(nails).query(points)[0] < 0.0022):
        layer[int(vertex)].color[2] = 1.0


def bake_all(sewn, pairs, marks, work, start):
    saved = os.path.join(work, "baked.npz") if work else None
    if saved and start == "paint" and os.path.exists(saved):
        return dict(np.load(saved))
    hand_high = pairs[1][1]
    baking.shade([item.high for item in sewn] + [high for _, high, _ in pairs if high])
    mark_nails(hand_high, marks["nails"])
    baked = baking.bake(pairs)
    for item in sewn:
        item.fill(baked)
    if saved:
        np.savez(saved, **{name: values.astype(np.float32) for name, values in baked.items()})
    return baked


def paint_all(baked, cuts, marks):
    painter = Painter(baked["place"], baked["shade"], baked["normal"], cuts, marks)

    def edge_trim(name, distance_of, start, end, along_of, wear):
        _, across, up = painter.region(name)
        return distance_of(across, up), start, end, along_of and along_of(across, up), wear

    def front_band(length):  # down the middle of the front, where the picture's edge is
        return lambda across, up: np.minimum(across, 1 - across) * length

    whole = painter.whole_height
    painter.cloth("skirt", [
        edge_trim("skirt", lambda a, u: whole("skirt", a, u), 0.075, 0.125, lambda a, u: a * 2.4, 0.22),
        edge_trim("skirt", front_band(2.0), 0.005, 0.020, None, -0.15)])
    painter.cloth("torso", [edge_trim("torso", front_band(1.2), 0.004, 0.018, None, -0.15)])
    painter.cloth("mantle", [
        edge_trim("mantle", lambda a, u: whole("mantle", a, u) * 0.30, 0.018, 0.058, lambda a, u: a * 1.70, 0.05)])
    painter.cloth("hood", [edge_trim("hood", front_band(0.78), 0.004, 0.028, None, 0.05)])
    painter.cloth("sleeve", [
        edge_trim("sleeve", lambda a, u: (1 - u) * 0.515, 0.010, 0.050, lambda a, u: a * 0.714, 0.10)])
    painter.patch("skirt", (0.585, 0.47), (0.028, 0.085), np.array([0.42, 0.38, 0.33]))
    painter.patch("skirt", (0.335, 0.30), (0.022, 0.060), np.array([0.36, 0.37, 0.42]))
    painter.dark("lining", lambda across, up: np.minimum(across, 1 - across) * 3.2)
    painter.dark("inside", lambda across, up: 1 - up)
    painter.face()
    painter.hand("hand")
    painter.hand("wrist")
    painter.eye()
    painter.leg()
    painter.belt()
    painter.strap()
    painter.pouch()
    return painter.pictures()


def image(name, pixels, is_data):
    result = bpy.data.images.new(name, SIZE, SIZE, is_data=is_data)
    full = np.ones((SIZE, SIZE, 4), np.float32)
    full[..., :3] = pixels[::-1]
    result.pixels.foreach_set(full.ravel())
    result.pack()
    return result


def material(colours, normals):
    result = bpy.data.materials.new("warlock")
    result.use_nodes = True
    result.use_backface_culling = False  # one layer of cloth is seen from both sides
    nodes, links = result.node_tree.nodes, result.node_tree.links
    surface = nodes["Principled BSDF"]
    surface.inputs["Roughness"].default_value = 1.0
    colour, relief, tangent = (nodes.new(f"ShaderNode{kind}") for kind in ("TexImage", "TexImage", "NormalMap"))
    colour.image = image("warlock_colour", colours, False)
    relief.image = image("warlock_normal", normals, True)
    links.new(colour.outputs["Color"], surface.inputs["Base Color"])
    links.new(relief.outputs["Color"], tangent.inputs["Color"])
    links.new(tangent.outputs["Normal"], surface.inputs["Normal"])
    return result


def join(items):
    bpy.ops.object.select_all(action="DESELECT")
    for item in items:
        item.select_set(True)
    bpy.context.view_layer.objects.active = items[0]
    bpy.ops.object.join()
    items[0].name = items[0].data.name = "warlock"
    return items[0]


def review(armature, folder):
    pose(armature, {})
    pictures(folder, "rest", distance=5.0)
    pictures(folder, "face", {"front": (-0.12, -1), "side": (-0.8, -1)}, at=1.68, distance=1.5, size=(700, 700))
    pictures(folder, "hand", {"right": (-1, -0.45)}, at=1.1, distance=2.2, size=(700, 700))
    armature.rotation_euler.z = 3.4  # his back in the sun, as the player often sees it
    pictures(folder, "sunlit", {"back": (-0.35, -1)}, distance=5.0)
    armature.rotation_euler.z = 0
    pose(armature, STRIDE)
    pictures(folder, "stride", distance=5.0)
    pose(armature, CAST)
    pictures(folder, "cast", distance=5.0)
    pose(armature, {})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--work")
    parser.add_argument("--from", dest="start", choices=STEPS, default=STEPS[0])
    options = parser.parse_args()
    if options.work:
        os.makedirs(options.work, exist_ok=True)
    new_scene()
    body = human.Body()
    robe, cowl, cuts = drape_all(body, options.work, options.start)
    middle, sides, sewn, pairs, marks = assemble(body, robe, cowl)
    baked = bake_all(sewn, pairs, marks, options.work, options.start)
    for high in [item.high for item in sewn] + [high for _, high, _ in pairs if high]:
        bpy.data.objects.remove(high)
    warlock = join(middle + sides + [mirrored(item) for item in sides])
    warlock.data.materials.clear()
    warlock.data.materials.append(material(*paint_all(baked, cuts, marks)))
    for face in warlock.data.polygons:
        face.material_index = 0
    warlock.data.shade_smooth()
    armature = load_skeleton()
    bind(warlock, armature)
    export(warlock, armature, "makehuman")
    if options.work:
        review(armature, os.path.join(options.work, "pictures"))


if __name__ == "__main__":
    main()
