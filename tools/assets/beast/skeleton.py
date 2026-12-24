"""The bones of the jaguar in its resting pose: standing, metres.

Places are written (side, forward, up), its left being the positive side. `place` turns them into
Blender's axes, where the jaguar faces -Y.
"""

import numpy as np

MIDDLE = {
    "pelvis": (None, (0, -0.52, 0.640)),
    "spine_1": ("pelvis", (0, -0.36, 0.655)),
    "spine_2": ("spine_1", (0, -0.16, 0.650)),
    "spine_3": ("spine_2", (0, 0.05, 0.645)),
    "chest": ("spine_3", (0, 0.25, 0.640)),
    "neck_1": ("chest", (0, 0.46, 0.625)),
    "neck_2": ("neck_1", (0, 0.59, 0.655)),
    "head": ("neck_2", (0, 0.70, 0.690)),
    "jaw": ("head", (0, 0.760, 0.625)),
    # Two that carry no others: the first swells with each breath, the second hangs and swings.
    "ribs": ("spine_3", (0, 0.12, 0.560)),
    "belly": ("spine_2", (0, -0.16, 0.480)),
    "tail_1": ("pelvis", (0, -0.700, 0.630)),
    "tail_2": ("tail_1", (0, -0.800, 0.540)),
    "tail_3": ("tail_2", (0, -0.885, 0.435)),
    "tail_4": ("tail_3", (0, -0.985, 0.350)),
    "tail_5": ("tail_4", (0, -1.105, 0.305)),
}
SIDE = {
    "ear": ("head", (0.078, 0.775, 0.775)),
    "scapula": ("chest", (0.070, 0.340, 0.690)),
    "upperarm": ("scapula", (0.115, 0.475, 0.490)),
    "forearm": ("upperarm", (0.125, 0.300, 0.360)),
    "hand": ("forearm", (0.115, 0.345, 0.140)),
    "fingers": ("hand", (0.112, 0.375, 0.045)),
    "thigh": ("pelvis", (0.085, -0.530, 0.590)),
    "shin": ("thigh", (0.125, -0.375, 0.385)),
    "foot": ("shin", (0.110, -0.600, 0.205)),
    "toes": ("foot", (0.108, -0.545, 0.045)),
}
# Where chains without a next bone end.
ENDS = {
    "tail_5": (0, -1.235, 0.300), "head": (0, 0.955, 0.640), "jaw": (0, 0.930, 0.575),
    "fingers": (0.112, 0.480, 0.020), "toes": (0.108, -0.450, 0.020), "ear": (0.100, 0.765, 0.850),
}


def place(side, forward, up):
    return np.array([side, -forward, up], float)


def bones():
    """Every bone after its parent: (name, parent, place)."""
    rows = [(name, parent, place(*at)) for name, (parent, at) in MIDDLE.items()]
    for letter, sign in (("l", 1), ("r", -1)):
        for name, (parent, (side, forward, up)) in SIDE.items():
            parent = f"{parent}_{letter}" if parent in SIDE else parent
            rows.append((f"{name}_{letter}", parent, place(side * sign, forward, up)))
    return rows


HEAD = {name: at for name, _, at in bones()}


def end(name):
    """The far end of a bone of the left side or the middle."""
    side = name.removesuffix("_l")
    if side in ENDS:
        return place(*ENDS[side])
    following = {"chest": "neck_1", "pelvis": "spine_1", "spine_1": "spine_2", "spine_2": "spine_3", "spine_3": "chest",
                 "neck_1": "neck_2", "neck_2": "head", "tail_1": "tail_2", "tail_2": "tail_3", "tail_3": "tail_4",
                 "tail_4": "tail_5", "scapula": "upperarm_l", "upperarm": "forearm_l", "forearm": "hand_l", "hand": "fingers_l",
                 "thigh": "shin_l", "shin": "foot_l", "foot": "toes_l"}
    return HEAD[following[side]]
