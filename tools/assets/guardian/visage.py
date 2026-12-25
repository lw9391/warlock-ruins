"""The mask of bone that has grown over the face. It is a sheet over the plane (side, up): flat
triangles say how far forward it lies, an outline where it ends, and it thins out to a sharp edge.
It has broken into three plates, and more cracks wait inside of it."""

import numpy as np

from face import EYE
from rock import along, line, noise, outline, smoothstep

THICK, THIN = 0.085, 0.022
THINS_OVER = 0.13                   # metres from its edge inwards
GAP = 0.016                         # between two plates

POINTS = {
    "crown": (0.00, 1.00, 2.68), "crown_notch": (0.20, 0.96, 2.40), "brow_spike": (0.64, 0.66, 2.84),
    "brow_notch": (0.80, 0.68, 2.32), "cheek_spike": (1.30, 0.26, 2.12), "cheek_step": (0.92, 0.56, 1.88),
    "low_spike": (1.16, 0.34, 1.56), "cheek_notch": (0.78, 0.68, 1.50), "jaw_spike": (0.86, 0.60, 1.08),
    "lip_corner": (0.54, 0.92, 1.40), "fang": (0.37, 1.13, 0.94), "lip_front": (0.21, 1.16, 1.33),
    "lip_middle": (0.00, 1.23, 1.20),
    "brow": (0.00, 1.18, 2.10), "nose": (0.00, 1.45, 1.55), "nostril": (0.19, 1.20, 1.47),
    "eye_near": (0.17, 1.05, 1.86), "eye_top": (0.21, 1.13, 2.01), "eye_far": (0.71, 0.84, 2.17),
    "eye_low": (0.56, 0.95, 1.80), "cheekbone": (0.50, 1.09, 1.66),
}
PLATES = [
    ("crown", "brow", "crown_notch"), ("brow", "eye_top", "crown_notch"), ("crown_notch", "eye_top", "brow_spike"),
    ("brow_spike", "eye_top", "eye_far"), ("brow_spike", "eye_far", "brow_notch"), ("brow_notch", "eye_far", "cheek_spike"),
    ("eye_far", "cheek_step", "cheek_spike"), ("eye_far", "eye_low", "cheek_step"), ("eye_low", "cheekbone", "cheek_step"),
    ("cheek_step", "cheekbone", "low_spike"), ("low_spike", "cheekbone", "cheek_notch"), ("cheekbone", "lip_corner", "cheek_notch"),
    ("cheek_notch", "lip_corner", "jaw_spike"), ("brow", "nose", "nostril"), ("brow", "nostril", "eye_near"),
    ("brow", "eye_near", "eye_top"), ("eye_near", "nostril", "cheekbone"), ("eye_near", "cheekbone", "eye_low"),
    ("nose", "lip_middle", "lip_front"), ("nose", "lip_front", "nostril"), ("nostril", "lip_front", "lip_corner"),
    ("nostril", "lip_corner", "cheekbone"), ("lip_front", "fang", "lip_corner"),
    # The eye, only so that the sheet has a height there.
    ("eye_near", "eye_low", "eye_far"), ("eye_near", "eye_far", "eye_top"),
]
_EDGE = ["crown", "crown_notch", "brow_spike", "brow_notch", "cheek_spike", "cheek_step", "low_spike", "cheek_notch",
         "jaw_spike", "lip_corner", "fang", "lip_front", "lip_middle"]
LEFT = [(POINTS[name][0], POINTS[name][2]) for name in _EDGE]
# On the right a spike of the cheek and the tip of one over the eye have broken off.
RIGHT = [(0.00, 2.68), (0.20, 2.40), (0.53, 2.66), (0.60, 2.61), (0.69, 2.64), (0.80, 2.32), (0.95, 2.26), (0.93, 2.17), (1.01, 2.10),
         (0.96, 1.99), (0.92, 1.88), (1.16, 1.56), (0.78, 1.50), (0.80, 1.24), (0.75, 1.22), (0.70, 1.29), (0.54, 1.40), (0.37, 0.94), (0.21, 1.33), (0.00, 1.20)]

# Where the plates have broken apart: the brow from the cheeks, as (side, up), and left from right.
ACROSS = [(-1.5, 2.34), (-0.84, 2.30), (-0.71, 2.17), (-0.20, 1.95), (-0.10, 2.02), (-0.03, 1.90), (0.07, 1.99), (0.19, 1.93),
          (0.71, 2.17), (0.82, 2.30), (1.5, 2.34)]
DOWN = [(-0.05, 2.10), (-0.05, 1.92), (-0.13, 1.76), (-0.07, 1.66), (-0.17, 1.50), (-0.09, 1.38), (-0.12, 1.22), (-0.05, 1.05), (-0.05, 0.5)]

# These open when it is half beaten: (side, up).
CRACKS = {
    "crack_brow": [[(0.05, 1.99), (0.12, 2.14), (0.05, 2.24), (0.17, 2.36), (0.12, 2.50)], [(0.05, 2.24), (-0.10, 2.32), (-0.13, 2.46)],
                   [(-0.40, 2.10), (-0.45, 2.27), (-0.37, 2.36), (-0.50, 2.55)]],
    "crack_l": [[(0.42, 1.80), (0.47, 1.68), (0.37, 1.58), (0.43, 1.44), (0.36, 1.20)], [(0.47, 1.68), (0.65, 1.66), (0.76, 1.74), (0.95, 1.68)],
                [(0.64, 1.98), (0.80, 2.01), (0.90, 1.95), (1.02, 2.03)]],
    "crack_r": [[(-0.30, 1.80), (-0.27, 1.64), (-0.39, 1.55), (-0.33, 1.40), (-0.42, 1.24)], [(-0.39, 1.55), (-0.58, 1.60), (-0.70, 1.52)],
                [(-0.58, 1.82), (-0.74, 1.76), (-0.86, 1.84)]],
}
CRACK_WIDTH = 0.052
RAISED = 0.005
# How far inside of the mask they lie at rest. The movement lifts them (render/characters/guardian).
SUNK = 0.045

_triangles = np.array([[POINTS[name] for name in plate] for plate in PLATES], float)


def _planes():
    a, b, c = _triangles[:, 0], _triangles[:, 1], _triangles[:, 2]
    rows = np.stack([np.stack([t[:, 0], t[:, 2], np.ones(len(t))], -1) for t in (a, b, c)], 1)
    return np.linalg.solve(rows, _triangles[:, :, 1:2])[..., 0]


_plane = _planes()


def sheet(flat):
    """How far forward the front of the mask lies over (side, up), and how much it leans."""
    q = np.stack([np.abs(flat[:, 0]), flat[:, 1]], -1)
    best, which = np.full(len(q), -np.inf), np.zeros(len(q), int)
    for number, corners in enumerate(_triangles[:, :, [0, 2]]):
        a, b, c = corners
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        s = ((q[:, 0] - a[0]) * (c[1] - a[1]) - (q[:, 1] - a[1]) * (c[0] - a[0])) / area
        t = ((b[0] - a[0]) * (q[:, 1] - a[1]) - (b[1] - a[1]) * (q[:, 0] - a[0])) / area
        worst = np.minimum(np.minimum(s, t), 1 - s - t) * np.sqrt(abs(area))
        closer = worst > best
        best[closer], which[closer] = worst[closer], number
    plane = _plane[which]
    return (plane[:, :2] * q).sum(1) + plane[:, 2], 1 / np.sqrt(1 + (plane[:, :2] ** 2).sum(1))


def border(flat):
    """Signed distance to the edge of the whole mask, holes of the eyes included."""
    side = flat[:, 0]
    q = np.stack([np.abs(side), flat[:, 1]], -1)
    # Closed along the middle, so that each half ends there; the two are joined again below.
    left, right = (outline(q, [(-0.3, 2.68)] + half + [(-0.3, 1.20)]) for half in (LEFT, RIGHT))
    return np.maximum(np.where(side >= 0, left, right), -outline(q, EYE))


def plate(name):
    """One of the three: mask_brow, mask_l or mask_r."""
    def shape(p):
        side, forward, up = p.T
        flat = np.stack([side, up], -1)
        front, lean = sheet(flat)
        edge = border(flat) + 0.012 * np.maximum(noise(p, 0.10, 2) - 0.1, 0)
        over = up - np.interp(side, *zip(*ACROSS))
        right = np.interp(up, *zip(*[(b, a) for a, b in reversed(DOWN)])) - side
        if name == "mask_brow":
            edge = np.maximum(edge, -over * 0.75 + GAP / 2)
        else:
            edge = np.maximum(edge, np.maximum(over * 0.75, (right if name == "mask_l" else -right) * 0.85) + GAP / 2)
        inwards = smoothstep(0, THINS_OVER, -edge)
        front = front - 0.030 * (1 - smoothstep(0, 0.045, -edge)) + 0.006 * noise(p, 0.16, 3)
        back = front - THIN - (THICK - THIN) * inwards
        return np.maximum(np.maximum((forward - front) * lean, (back - forward) * lean), edge)

    return shape


def cracks(name):
    """Dark ribbons with sharp ends, just above the plate; they are sunk into it afterwards."""
    rows = []
    for path in CRACKS[name]:
        path = np.array(path, float)
        # Straight pieces would dip under the edges between two triangles of the sheet.
        fine = [path[0]]
        for a, b in zip(path, path[1:]):
            count = max(1, round(np.linalg.norm(b - a) / 0.11))
            fine += [a + (b - a) * i / count for i in range(1, count + 1)]
        fine = np.array(fine)
        way = np.gradient(fine, axis=0)
        way /= np.linalg.norm(way, axis=1, keepdims=True)
        across = np.stack([-way[:, 1], way[:, 0]], -1)
        wide = CRACK_WIDTH / 2 * np.linspace(1, 0.45, len(fine))
        wide[-1] = 0.001
        sides = [fine + across * wide[:, None], fine - across * wide[:, None]]
        left, right = (np.insert(side, 1, sheet(side)[0] + RAISED, axis=1) for side in sides)
        for i in range(len(fine) - 1):
            rows += [[left[i], right[i], right[i + 1]], [left[i], right[i + 1], left[i + 1]]]
    return np.array(rows)


# Carved into the left half, on the right in the mirror: (side, up). Steps and angles, no circles.
CARVED = [
    [(0.000, 2.56), (0.075, 2.48), (0.075, 2.38), (0.140, 2.38), (0.140, 2.26)],
    [(0.62, 2.70), (0.58, 2.52), (0.66, 2.52), (0.66, 2.38), (0.53, 2.38), (0.53, 2.24), (0.40, 2.18)],
    [(1.17, 2.09), (1.00, 2.10), (1.00, 2.18), (0.86, 2.20)],
    [(1.07, 1.60), (0.94, 1.66), (0.94, 1.74), (0.80, 1.74), (0.80, 1.63), (0.70, 1.63)],
    [(0.79, 1.10), (0.77, 1.22), (0.70, 1.22), (0.70, 1.36)],
    [(0.36, 0.98), (0.36, 1.12), (0.42, 1.12), (0.42, 1.28)],
    [(0.03, 1.82), (0.12, 1.74), (0.12, 1.64)], [(0.03, 1.72), (0.15, 1.60), (0.15, 1.53)],
    [(0.27, 1.60), (0.27, 1.46), (0.34, 1.46), (0.34, 1.34)],
]


def carved(p):
    """Distance to the nearest carved line."""
    flat = np.stack([np.abs(p[:, 0]), p[:, 2]], -1)
    near = np.full(len(p), 9.0)
    for path in CARVED:
        near = np.minimum(near, line(flat, path))
    return near


def ridge(p):
    """Distance to the nearest edge between two flat triangles of the sheet."""
    flat = np.stack([np.abs(p[:, 0]), p[:, 2]], -1)
    near = np.full(len(p), 9.0)
    for corners in _triangles[:-2][:, :, [0, 2]]:
        for a, b in zip(corners, np.roll(corners, -1, 0)):
            near = np.minimum(near, along(flat, a, b)[1])
    return near
