"""The bones of the sentinel in its resting pose, metres. Every bone carries whole stones, and no
bone is turned at rest, so the code of the game only ever deals with turns seen from the body.

Places are written (side, forward, up), its left being the positive side. `place` turns them into
Blender's axes, where it faces -Y."""

import numpy as np

# The torso is a slab that leans ahead by so many radians.
LEAN = 0.30

MIDDLE = {
    "pelvis": (None, (0, 0.00, 1.000)),
    "waist": ("pelvis", (0, 0.01, 1.140)),
    "chest": ("waist", (0, 0.05, 1.340)),
    "head": ("chest", (0, 0.330, 1.900)),
    "core": ("chest", (0, -0.110, 1.800)),
    "crest": ("chest", (0, 0.080, 2.110)),
}
SIDE = {
    # Slabs of the torso that only settle a little while it lives, and part when it dies.
    "slab": ("chest", (0.390, -0.100, 1.760)),
    "ribs": ("chest", (0.260, 0.320, 1.580)),
    "shoulder": ("chest", (0.560, 0.130, 1.930)),
    "upperarm": ("chest", (0.620, 0.130, 1.860)),
    "tasset": ("pelvis", (0.330, 0.000, 1.030)),
    "thigh": ("pelvis", (0.250, 0.000, 0.980)),
    "shin": ("thigh", (0.280, 0.130, 0.555)),
    "foot": ("shin", (0.290, 0.000, 0.150)),
}
# Its arms differ: the left one holds the shield, the right one ends in a fist of stone.
ARMS = {
    "forearm_l": ("upperarm_l", (0.760, 0.070, 1.380)),
    "shield": ("forearm_l", (0.420, 0.480, 1.270)),
    "forearm_r": ("upperarm_r", (-0.780, 0.070, 1.240)),
    "fist": ("forearm_r", (-0.760, 0.200, 0.640)),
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
    return rows + [(name, parent, place(*at)) for name, (parent, at) in ARMS.items()]


JOINT = {name: at for name, _, at in bones()}
