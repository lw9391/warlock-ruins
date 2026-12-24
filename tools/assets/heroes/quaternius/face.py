"""Makes the pack's young hero old and gaunt, and pulls the ranger's hood into a peak."""

import numpy as np

import parts

# Soft pushes on the face, for his left side and mirrored: middle, reach and push, in centimetres.
# The middles are measured from between the eyes, on the skin: aside, forward, up.
EYES = np.array([0.0, -0.140, 1.711])
PUSHES = (
    # hollow cheeks
    ((4.6, 0.5, -5.0), (1.9, 2.6, 2.3), (-1.05, -0.5, 0.0)),
    # hollow temples
    ((6.0, 1.0, 2.0), (1.8, 2.5, 2.0), (-0.5, 0.0, 0.0)),
    # cheekbones
    ((5.0, 1.0, -1.9), (1.5, 1.8, 0.9), (0.35, 0.3, 0.0)),
    # sunken eyes
    ((3.2, 1.6, 0.1), (1.7, 1.5, 0.9), (0.0, -0.35, 0.0)),
    # heavy brow
    ((2.6, 2.0, 1.7), (2.0, 1.5, 0.7), (0.0, 0.35, -0.15)),
    # a longer nose with a hook
    ((0.0, 4.0, -3.9), (0.9, 1.8, 0.9), (0.0, 0.3, -0.45)),
    ((0.0, 3.0, -1.4), (0.7, 1.5, 0.9), (0.0, 0.4, 0.0)),
    # narrower jaw
    ((5.0, -1.0, -8.5), (2.5, 4.0, 2.5), (-0.6, 0.0, -0.2)),
)

# The beard is drawn out below this height, and gathered to a point.
BEARD_FROM = 1.628
BEARD_LONGER = 1.35
BEARD_NARROWER = 0.55
BEARD_FORWARD = 0.10

# Middle, reach and push. Each is smaller, so that the hood ends in a point that falls backwards.
HOOD_PEAKS = (
    ((0.0, 0.030, 1.810), (0.100, 0.095, 0.100), (0.0, 0.025, 0.080)),
    ((0.0, 0.060, 1.890), (0.050, 0.055, 0.050), (0.0, 0.050, 0.035)),
    # The nape, so that the back falls straight from the point to the shoulders.
    ((0.0, 0.110, 1.730), (0.085, 0.060, 0.070), (0.0, 0.034, 0.0)),
)
HOOD_RIM_Y = -0.10
# The brim hangs forward over the brow.
HOOD_RIM_FORWARD, HOOD_RIM_DOWN = 0.024, 0.012


def soft(points, middle, reach):
    return np.exp(-(((points - middle) / reach) ** 2).sum(1))


def age(points):
    """Moves points on or near the face as the flesh below them shrinks."""
    result = points.copy()
    to_world = np.array([1.0, -1.0, 1.0]) / 100
    for middle, reach, push in PUSHES:
        for side in (1.0, -1.0) if middle[0] else (1.0,):
            mirror = np.array([side, 1.0, 1.0])
            weight = soft(points, EYES + np.array(middle) * to_world * mirror, np.array(reach) / 100)
            result += weight[:, None] * np.array(push) * to_world * mirror
    return result


def grow_beard(mesh):
    points = parts.points_of(mesh)
    below = np.maximum(BEARD_FROM - points[:, 2], 0)
    low = below / below.max()
    points[:, 2] -= below * BEARD_LONGER
    points[:, 0] *= 1 - BEARD_NARROWER * low ** 1.5
    points[:, 1] -= below * BEARD_FORWARD
    parts.move_points(mesh, points)


def raise_hood(mesh):
    points = parts.points_of(mesh)
    rim = np.clip((HOOD_RIM_Y - points[:, 1]) / 0.08, 0, 1) * np.clip((points[:, 2] - 1.56) / 0.1, 0, 1)
    points[:, 1] -= rim * HOOD_RIM_FORWARD
    points[:, 2] -= rim * HOOD_RIM_DOWN * np.clip((points[:, 2] - 1.72) / 0.08, 0, 1)
    for middle, reach, push in HOOD_PEAKS:
        points += soft(points, np.array(middle), np.array(reach))[:, None] * np.array(push)
    parts.move_points(mesh, points)


def shape(worn):
    for name in ("head", "eyes", "brows", "beard"):
        parts.move_points(worn[name], age(parts.points_of(worn[name])))
    grow_beard(worn["beard"])
    raise_hood(worn["hood"])
