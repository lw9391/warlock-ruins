"""The bones of the Mask Wraith at rest, in metres, as (side, forward, up); its left is positive.

There is no body, so there is no chain of limbs either: every bone hangs by itself in the space of
the whole figure, and the code of the game says where each one is. Most of them are the points of a
net that the cloth is stretched over: COLUMNS around, from the right of the back over the front to
the left of the back, and ROWS down from the hood to the tips.
"""

import numpy as np

COLUMNS, ROWS = 10, 9
# Degrees around the figure of each column, 0 in front. Between the last and the first is the back,
# torn open from the hood down to the row OPEN.
ANGLES = np.array([-162, -126, -90, -54, -18, 18, 54, 90, 126, 162], float)
OPEN = 3

# For each row the left half, from the front (18 degrees) to the back (162).
NET = [
    # The edge of the hood: chin, cheek, temple, top, and the edge of the tear at the back.
    [(0.050, 0.066, 1.372), (0.122, 0.020, 1.530), (0.140, -0.035, 1.765), (0.060, -0.140, 1.800), (0.112, -0.215, 1.585)],
    # The neck.
    [(0.054, 0.080, 1.290), (0.128, 0.046, 1.372), (0.152, -0.040, 1.478), (0.140, -0.155, 1.500), (0.102, -0.220, 1.400)],
    # The shoulders, drawn out to points.
    [(0.070, 0.108, 1.185), (0.172, 0.082, 1.232), (0.318, -0.045, 1.372), (0.215, -0.165, 1.340), (0.080, -0.215, 1.215)],
    [(0.072, 0.122, 1.010), (0.180, 0.086, 1.030), (0.228, -0.040, 1.085), (0.172, -0.165, 1.060), (0.064, -0.212, 1.015)],
    [(0.062, 0.104, 0.830), (0.150, 0.066, 0.850), (0.188, -0.045, 0.880), (0.144, -0.165, 0.860), (0.056, -0.218, 0.820)],
    [(0.054, 0.066, 0.660), (0.126, 0.030, 0.700), (0.150, -0.072, 0.720), (0.120, -0.186, 0.670), (0.049, -0.240, 0.620)],
    [(0.047, 0.018, 0.500), (0.106, -0.012, 0.570), (0.124, -0.102, 0.600), (0.100, -0.214, 0.490), (0.042, -0.272, 0.420)],
    [(0.042, -0.030, 0.310), (0.096, -0.055, 0.400), (0.112, -0.132, 0.450), (0.088, -0.252, 0.285), (0.038, -0.318, 0.210)],
    [(0.036, -0.076, 0.120), (0.082, -0.095, 0.245), (0.098, -0.165, 0.315), (0.072, -0.292, 0.090), (0.031, -0.372, 0.020)],
]
# Tips that are longer or shorter than their twin on the other side, in metres upwards.
UNEVEN = {(0, 8): 0.055, (2, 8): -0.060, (3, 8): 0.050, (5, 8): 0.060, (7, 8): 0.035, (8, 8): -0.045, (9, 8): -0.020}

MASK = (0, 0.020, 1.600)
# The left arm: shoulder to wrist, the hand, and the rag that hangs from the sleeve.
ARM = [(0.232, -0.040, 1.265), (0.300, -0.055, 1.090), (0.345, -0.025, 0.900), (0.360, 0.040, 0.710)]
HAND = (0.352, 0.105, 0.540)
FINGERS = (0.344, 0.140, 0.445)
THUMB = (0.318, 0.140, 0.510)
FLAP = [(0.376, 0.010, 0.595), (0.392, -0.040, 0.400)]
FLAP_END = (0.396, -0.075, 0.190)


def place(at):
    """In Blender's axes, where the figure faces -Y."""
    side, forward, up = at
    return np.array([side, -forward, up], float)


def net():
    """The points of the net in Blender's axes: columns x rows x 3."""
    points = np.empty((COLUMNS, ROWS, 3))
    for row, half in enumerate(NET):
        for i, (side, forward, up) in enumerate(half):
            points[5 + i, row] = place((side, forward, up))
            points[4 - i, row] = place((-side, forward, up))
    for (column, row), up in UNEVEN.items():
        points[column, row, 2] += up
        points[column, row - 1, 2] += up / 2
    return points


def cloth(column, row):
    return f"cloth_{column}_{row}"


def bones():
    """(name, place) of every bone."""
    rows = [("mask", place(MASK))]
    for letter, sign in (("l", 1), ("r", -1)):
        flip = np.array([sign, 1, 1])
        rows += [(f"arm_{letter}_{i}", place(at) * flip) for i, at in enumerate(ARM)]
        rows += [(f"{name}_{letter}", place(at) * flip) for name, at in (("hand", HAND), ("fingers", FINGERS), ("thumb", THUMB))]
        rows += [(f"flap_{letter}_{i}", place(at) * flip) for i, at in enumerate(FLAP)]
    points = net()
    rows += [(cloth(c, r), points[c, r]) for c in range(COLUMNS) for r in range(ROWS)]
    return rows
