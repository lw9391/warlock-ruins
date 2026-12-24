"""The mask of bone: sharp plates, spikes and fangs, bound over the face. Also the lower jaw, the
eyes in the depth of the mask, and the claws. Places are (side, forward, up); only the left half of
the mask is written down."""

import numpy as np

from fields import bump, capsule, ellipsoid, flat_capsule, join, smoothstep
from skeleton import SIDE

THICK = 0.014
EYE_DEPTH = 0.024

POINTS = {
    # The edge, from the crown down to the lip.
    "crown": (0.000, 0.812, 0.880), "crown_notch": (0.040, 0.838, 0.838),
    "brow_spike": (0.092, 0.752, 0.958), "brow_notch": (0.112, 0.826, 0.812),
    "cheek_spike": (0.196, 0.668, 0.742), "cheek_notch": (0.128, 0.816, 0.668),
    "jaw_spike": (0.138, 0.752, 0.560), "lip_corner": (0.088, 0.872, 0.618),
    "lip_side": (0.063, 0.962, 0.600), "fang": (0.052, 0.984, 0.500),
    "lip_front": (0.030, 1.012, 0.604), "lip_middle": (0.000, 1.020, 0.618),
    # Inside.
    "brow": (0.000, 0.918, 0.788), "nose": (0.000, 1.034, 0.680), "nostril": (0.040, 1.006, 0.676),
    "eye_top": (0.036, 0.938, 0.758), "eye_far": (0.114, 0.856, 0.796), "eye_near": (0.034, 0.944, 0.724),
    "eye_low": (0.092, 0.886, 0.730), "cheekbone": (0.092, 0.916, 0.690),
}
PLATES = [
    ("crown", "brow", "crown_notch"), ("brow", "eye_top", "crown_notch"), ("crown_notch", "eye_top", "brow_spike"),
    ("brow_spike", "eye_top", "eye_far"), ("brow_spike", "eye_far", "brow_notch"),
    ("brow_notch", "eye_far", "cheek_spike"), ("eye_far", "eye_low", "cheek_spike"),
    ("eye_low", "cheekbone", "cheek_spike"), ("cheek_spike", "cheekbone", "cheek_notch"),
    ("cheekbone", "lip_corner", "cheek_notch"), ("cheek_notch", "lip_corner", "jaw_spike"),
    ("brow", "nose", "nostril"), ("brow", "nostril", "eye_near"), ("brow", "eye_near", "eye_top"),
    ("eye_near", "nostril", "cheekbone"), ("eye_near", "cheekbone", "eye_low"),
    ("nose", "lip_middle", "lip_front"), ("nose", "lip_front", "nostril"), ("nostril", "lip_front", "lip_side"),
    ("nostril", "lip_side", "cheekbone"), ("cheekbone", "lip_side", "lip_corner"), ("lip_front", "fang", "lip_side"),
]
EDGE = ["crown", "crown_notch", "brow_spike", "brow_notch", "cheek_spike", "cheek_notch",
        "jaw_spike", "lip_corner", "lip_side", "fang", "lip_front", "lip_middle"]
EYE = ["eye_top", "eye_near", "eye_low", "eye_far"]


def _at(name):
    return np.array(POINTS[name], float)


def _inwards(point):
    """From a point of the mask towards the middle of the head."""
    way = np.array([0, 0.80, 0.70]) - point
    way = way * [0.8, 1.0, 0.35]
    return way / np.linalg.norm(way)


def plates():
    """Triangles as arrays of three corners, by kind: front, back (with the rim) and eyes."""
    front = [[_at(name) for name in plate] for plate in PLATES]
    behind = {name: _at(name) + _inwards(_at(name)) * THICK for name in POINTS}
    # The inside is simpler: nobody looks at it for long.
    back = [[behind[name] for name in reversed(plate)] for plate in PLATES]
    for a, b in zip(EDGE, EDGE[1:]):
        back += [[_at(b), _at(a), behind[a]], [_at(b), behind[a], behind[b]]]
    middle = sum(_at(name) for name in EYE) / len(EYE)
    deep = {name: middle + (_at(name) - middle) * 0.86 + np.array([-0.10, -1, 0]) * EYE_DEPTH for name in EYE}
    for a, b in zip(EYE, EYE[1:] + EYE[:1]):
        back += [[_at(a), _at(b), deep[b]], [_at(a), deep[b], deep[a]]]
    top, near, low, far = (deep[name] for name in EYE)
    eyes = [[top, near, low], [top, low, far]]
    return tuple(_outwards(np.array(kind)) for kind in (front, back, eyes))


def _outwards(half):
    """Adds the right half. Corners run so that a plate's normal points out of the mask."""
    right = half[:, ::-1] * [-1, 1, 1]
    return np.concatenate([half, right])


def jaw(p):
    """The lower jaw, inside the fangs: dark, with a row of teeth of the mask's bone."""
    q = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], -1)
    d = flat_capsule(q, np.array([0.058, 0.775, 0.618]), np.array([0.020, 0.955, 0.575]), 0.030, 0.021, np.array([1, 0.2, 0]), 1.3)
    d = join(d, ellipsoid(q, np.array([0, 0.890, 0.580]), (0.040, 0.085, 0.024)), 0.024)
    # The hollow for the tongue.
    return join(d, ellipsoid(q, np.array([0, 0.962, 0.572]), (0.026, 0.020, 0.020)), 0.016)


# Teeth of the lower jaw: place, height, half width.
TEETH = (((0.024, 0.960, 0.588), 0.036, 0.009), ((0.009, 0.972, 0.588), 0.014, 0.006), ((0.034, 0.925, 0.592), 0.016, 0.008))


def spike(base, tip, half, side):
    """A thin pyramid with three sides."""
    base, tip, side = (np.asarray(x, float) for x in (base, tip, side))
    way = (tip - base) / np.linalg.norm(tip - base)
    side = side - way * (side @ way)
    side = side / np.linalg.norm(side) * half
    third = np.cross(way, side)
    ring = [base + side, base - side * 0.5 + third * 0.87, base - side * 0.5 - third * 0.87]
    return [[ring[i], ring[(i + 1) % 3], tip] for i in range(3)]


def teeth():
    rows = []
    for (side, forward, up), height, half in TEETH:
        rows += spike((side, forward, up), (side * 1.05, forward + 0.006, up + height), half, (0, -1, 0))
    return _outwards(np.array(rows))


def claws(foot):
    """Four hooks at the ends of the toes of the left `foot`, "fingers" or "toes"."""
    from anatomy import PAWS, TOES
    size = PAWS[{"fingers": "front", "toes": "hind"}[foot]]
    ball = SIDE[foot][1]
    rows = []
    for side, reach, turn in TOES:
        way = np.array([np.sin(turn), np.cos(turn), 0])
        root = np.array([ball[0], ball[1], 0]) + (np.array([side, 0.004, 0.024]) + way * (reach + 0.010)) * size
        rows += spike(root, root + way * 0.026 + np.array([0, 0, -0.018]), 0.0065, (0, 0, 1))
    return np.array(rows)
