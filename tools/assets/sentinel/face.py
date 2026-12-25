"""The mask of bone, set low between the shoulders: heavy sharp plates, narrow eyes that slant down
to the nose, and a mouth of teeth cut into it. Places are (side, forward, up); only the left half
is written down."""

import numpy as np

from joints import place
from stones import unit

THICK = 0.035
EYE_DEPTH = 0.030

POINTS = {
    # The edge, from the crown down to the chin.
    "crown": (0.000, 0.560, 2.065), "crown_spike": (0.092, 0.490, 2.200), "crown_dip": (0.128, 0.510, 2.045),
    "temple_spike": (0.232, 0.410, 2.110), "temple_dip": (0.178, 0.475, 1.950), "cheek_spike": (0.262, 0.400, 1.858),
    "cheek_dip": (0.166, 0.520, 1.812), "jaw_spike": (0.178, 0.500, 1.662), "jaw_dip": (0.094, 0.600, 1.722), "chin": (0.000, 0.635, 1.600),
    # Inside.
    "brow": (0.000, 0.640, 1.985), "nose": (0.000, 0.722, 1.840), "nostril": (0.046, 0.668, 1.832),
    "eye_near_low": (0.036, 0.642, 1.888), "eye_near_high": (0.044, 0.626, 1.938), "eye_far_high": (0.156, 0.532, 1.998),
    "eye_far_low": (0.150, 0.553, 1.912), "cheekbone": (0.112, 0.610, 1.858),
    "lip": (0.000, 0.680, 1.778), "lip_side": (0.070, 0.640, 1.780),
}
PLATES = [
    ("crown", "brow", "eye_near_high"), ("crown", "eye_near_high", "crown_dip"), ("crown", "crown_dip", "crown_spike"),
    ("crown_dip", "eye_near_high", "eye_far_high"), ("crown_dip", "eye_far_high", "temple_spike"),
    ("temple_spike", "eye_far_high", "temple_dip"), ("temple_dip", "eye_far_high", "eye_far_low"),
    ("temple_dip", "eye_far_low", "cheek_spike"), ("cheek_spike", "eye_far_low", "cheekbone"), ("cheek_spike", "cheekbone", "cheek_dip"),
    ("cheek_dip", "cheekbone", "lip_side"), ("cheek_dip", "lip_side", "jaw_dip"), ("cheek_dip", "jaw_dip", "jaw_spike"),
    ("brow", "nose", "eye_near_low"), ("brow", "eye_near_low", "eye_near_high"), ("nose", "nostril", "eye_near_low"),
    ("eye_near_low", "nostril", "cheekbone"), ("eye_near_low", "cheekbone", "eye_far_low"),
    ("nose", "lip", "lip_side"), ("nose", "lip_side", "nostril"), ("nostril", "lip_side", "cheekbone"),
    ("lip", "chin", "lip_side"), ("lip_side", "chin", "jaw_dip"),
]
EDGE = ["crown", "crown_spike", "crown_dip", "temple_spike", "temple_dip", "cheek_spike", "cheek_dip", "jaw_spike", "jaw_dip", "chin"]
EYE = ["eye_near_low", "eye_near_high", "eye_far_high", "eye_far_low"]
CENTRE = np.array([0, 0.33, 1.90])
LIFT, AHEAD = 0.02, 0.015          # moves the whole mask

# Carved into the left half, (side, up): steps and angles, no circles. Then the mouth.
CARVED = [
    [(0.000, 2.040), (0.016, 2.022), (0.016, 2.000), (0.030, 2.000), (0.030, 1.975)],
    [(0.092, 2.150), (0.092, 2.110), (0.078, 2.110), (0.078, 2.070), (0.094, 2.070), (0.094, 2.030), (0.070, 1.995)],
    [(0.206, 2.070), (0.186, 2.050), (0.186, 2.025), (0.166, 2.025), (0.166, 2.000)],
    [(0.226, 1.868), (0.196, 1.880), (0.196, 1.898), (0.168, 1.898)], [(0.214, 1.848), (0.180, 1.848), (0.180, 1.868), (0.152, 1.868)],
    [(0.056, 1.812), (0.080, 1.822), (0.080, 1.842), (0.100, 1.842)], [(0.150, 1.700), (0.136, 1.720), (0.136, 1.744), (0.120, 1.760)],
    [(0.000, 1.660), (0.018, 1.674), (0.018, 1.692)],
]
MOUTH = [(0.000, 1.772), (0.016, 1.738), (0.032, 1.776), (0.049, 1.738), (0.066, 1.776), (0.082, 1.745), (0.100, 1.782), (0.122, 1.796)]


def plates():
    """Triangles as arrays of three corners in Blender's axes, by kind: front, back and eyes."""
    at = {name: np.array(point, float) + [0, AHEAD, LIFT] for name, point in POINTS.items()}
    behind = {name: point + unit((CENTRE - point) * [0.7, 1, 0.3]) * THICK for name, point in at.items()}
    front = [[at[name] for name in plate] for plate in PLATES]
    back = [[behind[name] for name in reversed(plate)] for plate in PLATES]
    for a, b in zip(EDGE, EDGE[1:]):
        back += [[at[b], at[a], behind[a]], [at[b], behind[a], behind[b]]]
    middle = sum(at[name] for name in EYE) / len(EYE)
    deep = {name: middle + (at[name] - middle) * 0.92 + np.array([-0.15, -1, 0]) * EYE_DEPTH for name in EYE}
    for a, b in zip(EYE, EYE[1:] + EYE[:1]):
        back += [[at[a], at[b], deep[b]], [at[a], deep[b], deep[a]]]
    a, b, c, d = (deep[name] for name in EYE)
    return tuple(_both(np.array(kind)) for kind in (front, back, [[a, c, b], [a, d, c]]))


def _both(half):
    """Adds the right half and goes over to Blender's axes; plates then face out of the mask."""
    right = half[:, ::-1] * [-1, 1, 1]
    whole = np.concatenate([half, right])
    return np.array([[place(*corner) for corner in plate] for plate in whole])
