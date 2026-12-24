"""The look of the mask: old bone, cut into sharp plates, with stepped frets carved into it."""

import numpy as np

from coat import hexcolour, mix, split
from fields import along, bump, noise, smoothstep

BONE = hexcolour("#E8DCC0")
OLD = hexcolour("#A8926C")
GROOVE = hexcolour("#4A3D2E")
DARK = hexcolour("#15141B")
MOUTH = hexcolour("#1C1A22")

BEVEL = 0.0035
GROOVE_WIDTH, GROOVE_DEPTH = 0.0026, 0.0020

# Lines carved into the left half, seen from the front: (side, up). Steps and angles, no circles.
CARVED = [
    # A stepped line down the forehead.
    [(0.000, 0.862), (0.014, 0.846), (0.014, 0.828), (0.026, 0.828), (0.026, 0.810)],
    # Up the spike over the eye, and along the brow.
    [(0.086, 0.915), (0.080, 0.880), (0.092, 0.880), (0.092, 0.848), (0.074, 0.848), (0.074, 0.818), (0.056, 0.800)],
    # Stripes from the eye back along the cheek, each with one step.
    [(0.168, 0.742), (0.142, 0.748), (0.142, 0.762), (0.122, 0.766)],
    [(0.166, 0.722), (0.136, 0.716), (0.136, 0.702), (0.108, 0.702)],
    [(0.124, 0.634), (0.124, 0.612), (0.132, 0.612), (0.132, 0.590)],
    # Wrinkles of a snarl on both sides of the nose.
    [(0.006, 0.748), (0.022, 0.732), (0.022, 0.716)], [(0.006, 0.724), (0.028, 0.704), (0.028, 0.690)],
    [(0.052, 0.700), (0.052, 0.674), (0.064, 0.674), (0.064, 0.650)],
]
CRACKS = [        # these are only on one side
    [(-0.020, 0.866), (-0.034, 0.838), (-0.028, 0.815), (-0.052, 0.782)],
    [(0.128, 0.668), (0.120, 0.682), (0.100, 0.680), (0.092, 0.660)],
    [(-0.060, 0.640), (-0.044, 0.664), (-0.050, 0.690)],
]


def carved(p):
    """How deep the surface lies below its plate."""
    side, _, up = split(p)
    flat = np.stack([np.abs(side), up], -1)
    near = np.full(len(p), 1.0)
    for line in CARVED:
        for a, b in zip(line, line[1:]):
            near = np.minimum(near, along(flat, np.array(a), np.array(b))[1])
    deep = GROOVE_DEPTH * (1 - smoothstep(GROOVE_WIDTH * 0.5, GROOVE_WIDTH, near + 0.0005 * noise(p, 0.008, 2)))
    flat = np.stack([side, up], -1) + 0.0022 * np.stack([noise(p, 0.012, 2), noise(p + 5, 0.012, 2)], -1)
    split_line = np.full(len(p), 1.0)
    for line in CRACKS:
        for a, b in zip(line, line[1:]):
            split_line = np.minimum(split_line, along(flat, np.array(a), np.array(b))[1])
    return deep, 0.0025 * (1 - smoothstep(0.0004, 0.0018, split_line))


def bone(p, edge):
    """Colour and height. `edge`: metres to the nearest sharp edge between two plates."""
    side, forward, up = split(p)
    grooves, broken = carved(p)
    stain = smoothstep(-0.3, 0.9, noise(p, 0.055, 4)) * 0.45
    stain = np.maximum(stain, 0.55 * smoothstep(0.83, 0.74, forward))           # dirt near the fur
    stain = np.maximum(stain, 0.40 * smoothstep(0.64, 0.55, up))
    pores = smoothstep(0.62, 0.95, noise(p, 0.0060, 2))
    colour = mix(BONE, OLD, stain)
    colour = mix(colour, BONE * 1.04, bump(edge, 0.0040) * 0.7)                 # worn bright edges
    colour = colour * (1 + 0.05 * noise(p, 0.02, 3))[:, None]
    colour = mix(colour, GROOVE, np.clip(grooves / GROOVE_DEPTH, 0, 1) * 0.85)
    colour = mix(colour, GROOVE * 0.6, np.clip(broken / 0.0025, 0, 1) * 0.9)
    colour = mix(colour, OLD * 0.6, pores * 0.35)

    def height(q):
        grooves, broken = carved(q)
        return -grooves - broken + 0.0005 * noise(q, 0.018, 3) - 0.0004 * smoothstep(0.5, 0.9, noise(q, 0.006, 2))

    return np.clip(colour, 0, 1), height
