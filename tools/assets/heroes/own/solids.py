"""The parts that are moulded rather than hung: hands, wrapped forearms, boots, buckle and pouch."""

import numpy as np
from scipy import sparse
from scipy.sparse.csgraph import connected_components

import body
import garments
import paint
import weights
from body import ANKLE, BACK_OF_HAND, ELBOW, WRIST
from part import Part, drop, fewer, unfold
from shape import (HEAD, TAIL, along, box, bump, ellipsoid, gradient, join, mesh_of, noise, normals_of,
                   smoothstep, unit)


def moulded(name, shape, low, high, step, coarse_step, triangles, group, rectangles, painter, lines, keep=None,
            mirrored=False, reach=0.006, height=0.0010, smoothing=2):
    """`group`: which flat piece each triangle belongs to, from middles and normals. `reach` and
    `height`: how wide and how deep the dents are that get darker paint."""
    vertices, faces = mesh_of(shape, low, high, step)
    normals = normals_of(vertices, faces)
    # The distance a little above the surface is smaller than `reach` in a dent and larger on a bump.
    crest = np.clip(-(shape(vertices - normals * reach) + reach) / height, -1.5, 1.5)
    crest = np.clip(crest + (shape(vertices + normals * reach) - reach) / height, -1.5, 1.5)
    colours = painter(vertices, normals, crest)

    coarse, coarse_faces = mesh_of(shape, low, high, coarse_step)
    if keep is not None:
        coarse, coarse_faces = drop(coarse, coarse_faces, keep(coarse[coarse_faces].mean(1)))
    coarse, coarse_faces = fewer(coarse, coarse_faces, triangles)
    out = gradient(shape, coarse, step)
    middles = coarse[coarse_faces].mean(1)
    face_normals = normals_of(coarse, coarse_faces)[coarse_faces].mean(1)
    pieces = tidy(group(middles, face_normals), coarse_faces, len(coarse))
    coarse = coarse - out * np.clip(shape(coarse), -0.003, 0.003)[:, None]
    follow = weights.smooth(lines(coarse), coarse_faces, len(coarse), smoothing)
    return Part(name, coarse, list(coarse_faces), unfold(coarse, coarse_faces, pieces, rectangles), follow,
                vertices, faces, colours, mirrored=mirrored)


def tidy(pieces, faces, count, rounds=6):
    """Straightens the border between two pieces: each triangle goes with most of its neighbours."""
    share = pieces.astype(float)
    for _ in range(rounds):
        total = np.zeros(count)
        times = np.zeros(count)
        for i in range(3):
            np.add.at(total, faces[:, i], share)
            np.add.at(times, faces[:, i], 1)
        share = 0.4 * pieces + 0.6 * (total / np.maximum(times, 1))[faces].mean(1)
    pieces = (share > 0.5).astype(int)
    return _only_largest(pieces, faces)


def _only_largest(pieces, faces):
    """Loose islands of one piece inside the other are given to the other."""
    edges = {}
    for number, corners in enumerate(faces):
        for a, b in zip(corners, np.roll(corners, -1)):
            edges.setdefault((min(a, b), max(a, b)), []).append(number)
    pairs = np.array([p for p in edges.values() if len(p) == 2])
    for piece in (0, 1):
        same = pairs[(pieces[pairs] == piece).all(1)]
        graph = sparse.coo_matrix((np.ones(len(same)), (same[:, 0], same[:, 1])), (len(faces),) * 2)
        _, label = connected_components(graph, directed=False)
        sizes = np.bincount(label[pieces == piece], minlength=label.max() + 1)
        pieces = np.where((pieces == piece) & (label != sizes.argmax()), 1 - piece, pieces)
    return pieces


def _hand_box():
    points = np.array([at for table in (HEAD, TAIL) for bone, at in table.items()
                       if bone.endswith("_l") and bone.split("_")[0] in (*body.FINGERS, "thumb", "hand")])
    return points.min(0) - 0.03, points.max(0) + 0.04


def hand(rectangles):
    way = unit(WRIST - ELBOW)
    past_wrist = lambda p: (p - WRIST) @ way
    shape = lambda p: np.maximum(body.hand(p), -0.030 - past_wrist(p))
    digits = [(joints, i) for joints in map(body.finger_joints, (*body.FINGERS, "thumb")) for i in range(3)]

    def palm_or_back(middles, normals):
        distance = np.stack([along(middles, joints[i], joints[i + 1])[1] for joints, i in digits]
                            + [along(middles, WRIST, HEAD[f"{f}_01_l"])[1] for f in body.FINGERS], -1)
        backs = np.stack([body.back_of(joints, i) for joints, i in digits] + [BACK_OF_HAND] * 4)
        return ((backs[distance.argmin(1)] * normals).sum(1) < 0).astype(int)

    lines = lambda p: weights.by_distance(p, weights.hand_and_wrist(), 7, 0.002)
    low, high = _hand_box()
    return moulded("hand", shape, low, high, 0.0009, 0.0026, 800, palm_or_back, rectangles, paint.hand, lines,
                   keep=lambda p: past_wrist(p) > -0.020, mirrored=True, reach=0.004, height=0.0014, smoothing=1)


def wraps(rectangles):
    way = unit(ELBOW - WRIST)
    long = np.linalg.norm(ELBOW - WRIST)
    forearm = lambda p: (p - WRIST) @ way
    ends = np.stack([WRIST, ELBOW])
    side = np.cross(way, BACK_OF_HAND)

    def lines(p):
        turn = 1 - smoothstep(-0.02, 0.05, forearm(p))
        return {"lowerarm_l": 1 - 0.6 * turn, "hand_l": 0.6 * turn}

    top = body.WRAP_TOP * long - 0.004
    return moulded("wraps", body.wrapped_forearm, ends.min(0) - 0.05, ends.max(0) + 0.05, 0.0012, 0.005, 180,
                   lambda middles, normals: ((middles - WRIST) @ side > 0).astype(int), rectangles, paint.wraps, lines,
                   keep=lambda p: (forearm(p) < top) & (forearm(p) > -0.008), mirrored=True)


def boot(rectangles):
    def shape(p):
        return np.minimum(body.boot(p), body.trousers(p))

    def lines(p):
        result = weights.by_distance(p, weights.leg(), 5, 0.01)
        knee = 0.5 * smoothstep(0.44, 0.56, p[:, 2])
        result = {bone: weight * (1 - knee) for bone, weight in result.items()}
        return {**result, "thigh_l": knee}

    top = HEAD["calf_l"][2] + 0.03
    return moulded("boot", shape, (0.07, -0.29, -0.012), (0.29, 0.12, 0.60), 0.0016, 0.005, 500,
                   lambda middles, normals: (middles[:, 0] - ANKLE[0] + 0.10 * (middles[:, 2] - 0.1).clip(0) < 0).astype(int),
                   rectangles, paint.boots, lines, keep=lambda p: p[:, 2] < top, mirrored=True, reach=0.012, height=0.003)


def _on_belt(angle, out):
    """A place on the belt with axes: along it, up, outwards."""
    at = garments.belt_line(np.array([angle]), out)[0]
    out_way = unit(np.array([np.sin(angle), -np.cos(angle), 0.0]))
    up = np.array([0.0, 0.0, 1.0])
    return at, np.stack([np.cross(up, out_way), up, out_way])


def buckle(rectangles):
    centre, axes = _on_belt(0.22, 0.013)
    frame = lambda p: join(
        np.maximum(box(p, centre, (0.026, 0.032, 0.0040), axes, 0.002),
                   -box(p, centre, (0.017, 0.022, 0.02), axes, 0.002)),
        box(p, centre + axes[2] * 0.002, (0.020, 0.0035, 0.0035), axes, 0.002), 0.003)
    return moulded("buckle", frame, centre - 0.045, centre + 0.045, 0.0010, 0.0024, 80,
                   lambda middles, normals: np.zeros(len(middles), int), rectangles, paint.metal, weights.skirt,
                   keep=lambda p: (p - centre) @ axes[2] > -0.0028)


def pouch(rectangles):
    centre, axes = _on_belt(-2.25, 0.030)
    centre = centre + np.array([0, 0, -0.070])

    def shape(p):
        q = (p - centre) @ axes.T
        d = ellipsoid(p, centre - axes[1] * 0.012, (0.050, 0.055, 0.031), axes)
        d = join(d, box(p, centre + axes[1] * 0.028, (0.038, 0.030, 0.020), axes, 0.010), 0.03)
        flap_edge = 0.004 + 1.05 * np.abs(q[..., 0]) ** 1.2
        d -= 0.0035 * smoothstep(flap_edge - 0.001, flap_edge + 0.002, q[..., 1]) * smoothstep(-0.01, 0.0, q[..., 2])
        d += 0.0012 * np.sin(q[..., 0] * 220 + 2 * np.sin(q[..., 1] * 60)) * smoothstep(0.0, -0.03, q[..., 1])
        d -= 0.0015 * noise(p, 0.03, 2)
        d = join(d, ellipsoid(p, centre + axes[1] * 0.002 + axes[2] * 0.034, (0.006, 0.006, 0.006)), 0.002)
        for side in (-1, 1):                                     # loops over the belt
            d = join(d, box(p, centre + axes[0] * side * 0.022 + axes[1] * 0.066 - axes[2] * 0.012,
                            (0.007, 0.034, 0.0045), axes, 0.002), 0.004)
        return d

    def painter(p, normals, crest):
        q = (p - centre) @ axes.T
        colour = paint.leather(p, normals, 0.25 + 0.35 * smoothstep(0.0, 1.0, crest)) * 1.15
        colour = paint.mix(colour, paint.LEATHER_DEEP, 0.75 * smoothstep(-0.1, -1.0, crest))
        toggle = bump(np.linalg.norm(q - np.array([0, 0.002, 0.036]), axis=1), 0.008)
        return paint.mix(colour, paint.TRIM_DIRTY, np.clip(1.4 * toggle, 0, 0.9))

    def lines(p):
        still = np.tile(centre + [0, 0, 0.05], (len(p), 1))      # stiff: all of it follows one place
        return weights.skirt(still)

    return moulded("pouch", shape, centre - 0.12, centre + 0.12, 0.0013, 0.004, 220,
                   lambda middles, normals: ((middles - centre) @ axes[2] < 0.002).astype(int), rectangles, painter,
                   lines, reach=0.008, height=0.002)
