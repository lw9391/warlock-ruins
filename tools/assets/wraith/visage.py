"""What is hard on the wraith: the mask, its crown of splinters, and hands that are only splinters.
Places are (side, forward, up); only the left half of the mask is written down."""

import numpy as np

import joints

THICK = 0.012
EYE_DEPTH = 0.022
INSIDE = np.array([0, -0.10, 1.60])       # a place behind the mask

POINTS = {
    # The edge, from the top down to the chin.
    "peak": (0.000, 0.098, 1.862), "brow_top": (0.058, 0.082, 1.846), "temple": (0.116, 0.034, 1.768),
    "cheek_out": (0.134, 0.018, 1.652), "jaw_out": (0.104, 0.040, 1.508), "jaw_low": (0.050, 0.086, 1.396),
    "chin": (0.000, 0.120, 1.322),
    # Inside.
    "forehead": (0.000, 0.148, 1.772), "fore_side": (0.060, 0.124, 1.762),
    "brow_mid": (0.000, 0.156, 1.706), "brow_in": (0.022, 0.156, 1.704), "brow_out": (0.106, 0.078, 1.716),
    "eye_in": (0.026, 0.130, 1.662), "eye_top": (0.062, 0.126, 1.694), "eye_out": (0.104, 0.074, 1.668), "eye_low": (0.062, 0.118, 1.640),
    "bridge": (0.000, 0.160, 1.672), "nose": (0.000, 0.206, 1.566), "nostril": (0.025, 0.150, 1.556),
    "cheekbone": (0.080, 0.118, 1.600), "hollow": (0.066, 0.096, 1.510),
    "lip_top": (0.000, 0.164, 1.520), "lip_corner": (0.036, 0.130, 1.490), "mouth": (0.000, 0.150, 1.494),
    "lip_low": (0.000, 0.158, 1.466), "chin_front": (0.000, 0.156, 1.404),
}
PLATES = [
    ("peak", "forehead", "brow_top"), ("brow_top", "forehead", "fore_side"), ("brow_top", "fore_side", "temple"),
    ("forehead", "brow_mid", "brow_in"), ("forehead", "brow_in", "fore_side"), ("fore_side", "brow_in", "brow_out"),
    ("fore_side", "brow_out", "temple"), ("temple", "brow_out", "cheek_out"),
    ("brow_mid", "bridge", "brow_in"), ("bridge", "eye_in", "brow_in"), ("brow_in", "eye_in", "eye_top"),
    ("brow_in", "eye_top", "brow_out"), ("eye_top", "eye_out", "brow_out"), ("brow_out", "eye_out", "cheek_out"),
    ("bridge", "nose", "nostril"), ("bridge", "nostril", "eye_in"), ("eye_in", "nostril", "cheekbone"),
    ("eye_in", "cheekbone", "eye_low"), ("eye_low", "cheekbone", "eye_out"), ("eye_out", "cheekbone", "cheek_out"),
    ("cheekbone", "hollow", "cheek_out"), ("cheek_out", "hollow", "jaw_out"), ("nostril", "hollow", "cheekbone"),
    ("nostril", "lip_corner", "hollow"), ("nose", "lip_top", "nostril"), ("nostril", "lip_top", "lip_corner"),
    ("lip_top", "mouth", "lip_corner"), ("mouth", "lip_low", "lip_corner"), ("lip_low", "chin_front", "lip_corner"),
    ("lip_corner", "chin_front", "jaw_low"), ("lip_corner", "jaw_low", "hollow"), ("hollow", "jaw_low", "jaw_out"),
    ("chin_front", "chin", "jaw_low"),
]
EDGE = ["peak", "brow_top", "temple", "cheek_out", "jaw_out", "jaw_low", "chin"]
EYE = ["eye_top", "eye_in", "eye_low", "eye_out"]

# Splinters behind the upper edge: degrees from upright (left is positive), length, half width.
# No two are alike, and one is broken off.
CROWN = [(-62, 0.110, 0.030), (-38, 0.210, 0.036), (-14, 0.330, 0.042), (12, 0.225, 0.040), (33, 0.265, 0.036), (58, 0.075, 0.034)]
# Shorter ones of dark stone in the gaps.
STONES = [(-50, 0.165, 0.028), (-26, 0.225, 0.030), (0, 0.245, 0.032), (22, 0.190, 0.030), (46, 0.170, 0.028)]


def _facing(triangle, away_from):
    """The triangle with its front side away from a place. In (side, forward, up) the front runs with
    the clock, because Blender's axes mirror it."""
    a, b, c = triangle
    outwards = np.cross(b - a, c - a) @ ((a + b + c) / 3 - away_from)
    return [a, b, c] if outwards < 0 else [b, a, c]


def _both(half):
    half = np.array(half, float)
    return np.concatenate([half, half[:, ::-1] * [-1, 1, 1]])


def _at(name):
    return np.array(POINTS[name], float)


def plates():
    """Triangles by kind: front, back with the rim, and eyes."""
    front = [_facing([_at(name) for name in plate], INSIDE) for plate in PLATES]
    behind = {}
    for name in POINTS:
        way = INSIDE + [0, 0, 0.35 * (POINTS[name][2] - INSIDE[2])] - _at(name)
        behind[name] = _at(name) + way / np.linalg.norm(way) * THICK
    back = [_facing([behind[name] for name in plate], np.array([0, 1.0, 1.6])) for plate in PLATES]
    middle = np.array([0, 0.09, 1.59])
    for a, b in zip(EDGE, EDGE[1:]):
        back += [_facing([_at(a), _at(b), behind[a]], middle), _facing([_at(b), behind[b], behind[a]], middle)]
    centre = sum(_at(name) for name in EYE) / 4
    deep = {name: centre + (_at(name) - centre) * 0.94 + np.array([-0.06, -1, 0]) * EYE_DEPTH for name in EYE}
    for a, b in zip(EYE, EYE[1:] + EYE[:1]):
        # The walls of the hollow face its middle.
        hollow = centre + np.array([0, -EYE_DEPTH / 2, 0])
        for wall in ([_at(a), _at(b), deep[b]], [_at(a), deep[b], deep[a]]):
            p, q, r = _facing(wall, hollow)
            back.append([p, r, q])
    top, inner, low, outer = (deep[name] for name in EYE)
    eyes = [_facing(plate, INSIDE) for plate in ([top, inner, low], [top, low, outer])]
    return _both(front), _both(back), _both(eyes)


def splinter(base, tip, half, thick, side, broken=False):
    """A sliver with four edges, widest at a quarter of its length. Eight triangles."""
    base, tip, side = (np.asarray(x, float) for x in (base, tip, side))
    way = (tip - base) / np.linalg.norm(tip - base)
    side = side - way * (side @ way)
    side = side / np.linalg.norm(side)
    third = np.cross(way, side)
    belly = base + (tip - base) * (0.62 if broken else 0.26)
    ring = [belly + side * half, belly + third * thick, belly - side * half * 0.85, belly - third * thick]
    end = tip + side * half * 0.5 if broken else tip
    middle = belly
    rows = []
    for a, b in zip(ring, ring[1:] + ring[:1]):
        rows += [_facing([a, b, end], middle), _facing([a, b, base], middle)]
    return rows


STRIP = (0.030, 0.30)                    # metres of the picture: how wide one side of a splinter is, and how long


def strip(count):
    """Where on their strip the triangles of splinters lie: each of the four sides has its own, from
    the root at 0 to the tip."""
    rows = []
    for number in range(count):
        side, to_tip = number % 8 // 2, number % 2 == 0
        a, b, middle = side * STRIP[0], (side + 1) * STRIP[0], (side + 0.5) * STRIP[0]
        belly = STRIP[1] * 0.26
        rows.append([(a, belly), (b, belly), (middle, STRIP[1] if to_tip else 0.0)])
    return np.array(rows)


def crown():
    """Bone and stone splinters, as two lists of triangles that follow the mask."""
    def fan(rows, back):
        result = []
        for angle, length, half in rows:
            turn = np.radians(angle)
            way = np.array([np.sin(0.72 * turn), -0.16, np.cos(0.72 * turn)])
            # They stand behind the upper edge of the mask.
            root = np.array([0.105 * np.sin(turn), 0.066 - 0.050 * np.sin(turn) ** 2 - back, 1.742 + 0.082 * np.cos(turn)])
            result += splinter(root - way * 0.02, root + way * length, half, half * 0.36, (np.cos(turn), 0, -np.sin(turn)), length < 0.1)
        return np.array(result)
    return fan(CROWN, 0.0), fan(STONES, 0.020)


# Each finger: where it begins at the palm, which way it goes (side, forward, down), the lengths of its two bones.
FINGERS = [((0.314, 0.170, 0.455), (-0.16, 0.22, -1), 0.092, 0.120), ((0.342, 0.158, 0.441), (-0.03, 0.16, -1), 0.108, 0.140),
           ((0.372, 0.130, 0.451), (0.13, 0.05, -1), 0.090, 0.116)]


def hand():
    """The left hand by bone. Between the splinters there is nothing. Three fingers and a
    thumb, thick enough to be seen from where the player stands."""
    unit = lambda way: np.array(way, float) / np.linalg.norm(way)
    outer = np.array([0.55, -0.83, 0])
    palm, fingers, thumb = [], [], []
    wrist = np.array(joints.HAND)
    for (root, _, _, _), half in zip(FINGERS, (0.017, 0.020, 0.017)):
        root = np.array(root)
        palm += splinter(wrist + (root - wrist) * 0.05 + [0, 0, 0.03], root + (root - wrist) * 0.02, half, half * 0.6, outer)
    for (root, way, first, second), half in zip(FINGERS, (0.015, 0.0165, 0.0145)):
        root, way = np.array(root), unit(way)
        bend = unit(way + np.array([-0.05, 0.28, 0]))
        fingers += splinter(root - way * 0.004, root + way * first, half, half * 0.8, outer)
        knuckle = root + way * (first + 0.006)
        fingers += splinter(knuckle, knuckle + bend * second, half * 0.85, half * 0.65, outer)
    root, way = np.array(joints.THUMB), unit((-0.55, 0.45, -0.75))
    thumb += splinter(root, root + way * 0.074, 0.015, 0.011, outer)
    thumb += splinter(root + way * 0.076, root + way * 0.076 + unit((-0.30, 0.55, -0.85)) * 0.095, 0.013, 0.009, outer)
    return {"hand": np.array(palm), "fingers": np.array(fingers), "thumb": np.array(thumb)}
