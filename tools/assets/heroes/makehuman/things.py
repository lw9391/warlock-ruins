"""Boots, belt, strap and pouch, and the dark insides of hood and sleeves. All of them small grids."""

import math

import numpy as np

from atlas import to_uv
from cloth import BELT, DETAIL, Garment, cells_of, mesh_object, smoothstep, through

LEG_COLUMNS = 14
LEG_ROWS = 17
# Of the left leg, from the thigh to the toes: middle x, then y and z of its front, y and z of its
# back, half width. Trousers down to the third row, boots below.
LEG = [
    (0.145, -0.080, 0.660, 0.035, 0.660, 0.054), (0.153, -0.083, 0.540, 0.034, 0.540, 0.050),
    (0.160, -0.070, 0.440, 0.052, 0.430, 0.049), (0.166, -0.062, 0.375, 0.056, 0.365, 0.053),
    (0.167, -0.062, 0.355, 0.055, 0.345, 0.055), (0.176, -0.056, 0.230, 0.052, 0.220, 0.047),
    (0.184, -0.060, 0.145, 0.052, 0.120, 0.044), (0.187, -0.078, 0.112, 0.062, 0.050, 0.042),
    (0.189, -0.098, 0.095, 0.050, 0.004, 0.041), (0.190, -0.120, 0.084, -0.015, 0.001, 0.044),
    (0.191, -0.155, 0.068, -0.080, 0.001, 0.049), (0.191, -0.195, 0.054, -0.150, 0.001, 0.051),
    (0.190, -0.225, 0.046, -0.205, 0.002, 0.045), (0.189, -0.243, 0.036, -0.238, 0.004, 0.033),
    (0.189, -0.252, 0.022, -0.251, 0.012, 0.012), (0.189, -0.253, 0.018, -0.253, 0.016, 0.002),
]


def make_leg():
    """The left trouser leg and boot, as one tube."""
    keys = np.column_stack([np.linspace(0, 1, len(LEG)), LEG])
    rows = []
    angles = np.arange(LEG_COLUMNS * DETAIL + 1) / (LEG_COLUMNS * DETAIL) * 2 * math.pi
    for t in np.arange(LEG_ROWS * DETAIL + 1) / (LEG_ROWS * DETAIL):
        x, fy, fz, by, bz, half = through(keys, t)
        front, back = np.array([fy, fz]), np.array([by, bz])
        middle, reach = (front + back) / 2, (front - back) / 2
        # Creases where the ankle bends and where the shaft has slipped down.
        slack = smoothstep(0.24, 0.32, t) * (1 - smoothstep(0.55, 0.66, t))
        crease = 1 + 0.05 * slack * np.sin(t * 95 + 2.2 * np.sin(angles) + np.sin(2 * angles))
        turn = np.cos(angles)
        flat = np.sign(np.sin(angles)) * np.abs(np.sin(angles)) ** 0.8
        yz = middle + np.outer(turn * crease, reach)
        rows.append(np.stack([x + half * flat * crease, yz[:, 0], np.maximum(yz[:, 1], 0.001)], -1))
    grid = np.array(rows)[::-1]  # upwards, so that the faces look outwards
    leg = Garment()
    ids = leg.add(grid[:, :-1])
    leg.patches["leg"] = (np.hstack([ids, ids[:, :1]])[:, ::-1], cells_of(grid))
    return leg


def leg_weights(points):
    """Thigh, calf, foot and toes of the left leg."""
    y, z = points[:, 1], points[:, 2]
    calf = 1 - smoothstep(0.47, 0.58, z)
    foot = (1 - smoothstep(0.075, 0.150, z)) * calf
    foot = np.maximum(foot, (1 - smoothstep(-0.12, -0.08, y)) * (z < 0.2))
    toes = 1 - smoothstep(-0.17, -0.12, y)
    toes = np.where(z < 0.2, toes, 0)
    return {"thigh_l": 1 - calf, "calf_l": calf * (1 - foot), "foot_l": calf * foot * (1 - toes),
            "ball_l": calf * foot * toes}


def grid_object(name, grid, rect, across=(0, 1), up=(0, 1), flip=False):
    """A sheet of points as a mesh of its own, laid over one rectangle of the picture."""
    rows, columns = grid.shape[:2]
    ids = np.arange(rows * columns).reshape(rows, columns)
    quads = np.stack([ids[:-1, :-1], ids[:-1, 1:], ids[1:, 1:], ids[1:, :-1]], -1).reshape(-1, 4)
    if flip:
        quads = quads[:, ::-1]
    u = np.broadcast_to(np.linspace(*across, columns), (rows, columns)).ravel()
    v = np.broadcast_to(np.linspace(*up, rows)[:, None], (rows, columns)).ravel()
    item = mesh_object(name, grid.reshape(-1, 3), quads)
    uv = np.stack(to_uv(rect, u, v), -1)[quads]
    item.data.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.astype(np.float32).ravel())
    return item


def set_weights(item, weights):
    for bone, values in weights.items():
        values = np.broadcast_to(values, len(item.data.vertices))
        if (values > 0.01).any():
            group = item.vertex_groups.new(name=bone)
            for vertex in np.flatnonzero(values > 0.01):
                group.add([int(vertex)], float(values[vertex]), "REPLACE")


BELT_COLUMNS = 32
BELT_GAP = 0.010
# Around the belt's cross-section: out from the robe, and up.
BELT_SHAPE = [(-0.008, -0.026), (0.004, -0.024), (0.006, 0.0), (0.004, 0.024), (-0.008, 0.026)]
AT_WAIST = {"pelvis": 0.5, "spine_01": 0.5}


def around_belt(angle, out, up):
    return np.stack([(BELT["width"] + BELT_GAP + out) * np.sin(angle),
                     BELT["centre"] - (BELT["depth"] + BELT_GAP + out) * np.cos(angle),
                     BELT["z"] + up + 0.004 * np.sin(angle + 0.6)], -1)


def make_belt():
    """The belt. Its picture covers half of it and is mirrored on the other half."""
    halves = []
    for sign in (1, -1):
        angles = np.linspace(0, math.pi, BELT_COLUMNS // 2 + 1) * sign
        grid = np.stack([around_belt(angles, out, up) for out, up in BELT_SHAPE])
        halves.append(grid_object("belt", grid, "belt", flip=sign < 0))
        set_weights(halves[-1], AT_WAIST)
    return halves


def surface_at(points, angle, z, centre=(0, -0.022)):
    """How far a garment reaches from the upright axis in one direction at one height."""
    flat = points[:, :2] - centre
    way = np.array([math.sin(angle), -math.cos(angle)])
    near = (np.abs(points[:, 2] - z) < 0.03) & (np.abs(flat @ (-way[1], way[0])) < 0.035)
    return (flat[near] @ way).max(), way


STRAP_ANGLE, STRAP_WIDTH, STRAP_LENGTH = 0.30, 0.036, 0.36


def make_strap(skirt, weights_near):
    """The loose end of the belt, hanging down the front of the skirt."""
    rows = []
    for t in np.linspace(1, 0, 7):
        z = BELT["z"] + 0.012 - t * STRAP_LENGTH
        reach, way = surface_at(skirt, STRAP_ANGLE, min(z, BELT["z"] - 0.03))
        reach += 0.007
        if t == 0:
            reach = max(reach, BELT["depth"] + BELT_GAP + 0.012)
        across = np.array([math.cos(STRAP_ANGLE), math.sin(STRAP_ANGLE)])
        width = STRAP_WIDTH * (0.35 if t == 1 else 1)
        middle = np.array([0, -0.022]) + way * reach
        rows.append([[*(middle + across * width * s), z] for s in (-0.5, 0.5)])
    strap = grid_object("strap", np.array(rows), "strap")
    # Along the strap in its picture is along the picture's rows.
    uv = strap.data.uv_layers[0].data
    for face in strap.data.polygons:
        for loop in face.loop_indices:
            row, column = divmod(strap.data.loops[loop].vertex_index, 2)
            uv[loop].uv = to_uv("strap", row / 6, column)
    set_weights(strap, weights_near(np.array(rows).reshape(-1, 3)))
    return strap


POUCH = {"angle": -2.05, "z": 0.945, "width": 0.062, "depth": 0.034, "height": 0.072}


def make_pouch(skirt):
    """A leather pouch on the belt, behind his right hip."""
    reach, way = surface_at(skirt, POUCH["angle"], POUCH["z"])
    across = np.array([-way[1], way[0]])
    rows = []
    for t in np.linspace(0, 1, 7):
        lift = -math.cos(t * math.pi)
        size = max(1 - abs(lift) ** 3.5, 0.0) ** 0.5
        sag = 1.08 - 0.16 * t
        ring = []
        for angle in np.linspace(0, 2 * math.pi, 11):
            x, y = (math.copysign(abs(f(angle)) ** 0.7, f(angle)) * size * sag for f in (math.sin, math.cos))
            place = np.array([0, -0.022]) + way * (reach + POUCH["depth"] * (0.75 - y)) + across * x * POUCH["width"]
            ring.append([*place, POUCH["z"] + lift * POUCH["height"]])
        rows.append(ring)
    pouch = grid_object("pouch", np.array(rows), "pouch")
    set_weights(pouch, {"pelvis": 1.0})
    return pouch
