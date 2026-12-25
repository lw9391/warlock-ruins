"""The head as distance fields: skull, jaw, headdress, the stones of the neck, the bowls of fire, and
what is flat: eyes, lids, teeth and flames."""

import numpy as np

from bones import BOWL, FLAMES
from rock import beam, block, both, cut, faces, join, noise, outline, smoothstep, spike, worn

EYE = [(0.17, 1.86), (0.21, 2.01), (0.71, 2.17), (0.56, 1.80)]     # (side, up), the hole in the mask
CORE = [(0.00, 2.42), (0.30, 2.26), (0.24, 1.98), (0.16, 1.62), (0.00, 1.44)]


def skull(p):
    q = both(p)
    side, forward, up = q.T
    d = faces(q, ((1, 0, -0.10), 0.62), ((1, 0, -0.35), 0.19), ((0.42, 0.907, 0), 0.86), ((0, 0.88, 0.48), 1.868),
              ((0, -1, 0.12), 0.98), ((0, 0, 1), 2.60), ((0, 0, -1), -1.24), ((0.6, -0.8, 0), 0.98), ((0, -0.8, 0.6), 2.10))
    nape = block(q, (0, -0.44, 0.99), (0.52, 0.36, 0.335), chamfer=0.07)
    d = np.minimum(d, nape)
    # The heavy brow, and the cheekbones under the eyes.
    d = np.minimum(d, beam(q, (-0.02, 0.92, 2.04), (0.93, 0.50, 2.33), 0.17, 0.13))
    d = np.minimum(d, beam(q, (0.16, 0.86, 1.56), (0.84, 0.42, 1.76), 0.10, 0.11))
    hole = np.stack([side, up], -1)
    socket = np.maximum(outline(hole, EYE) - 0.05, 0.52 - 0.25 * side - forward)
    d = cut(d, socket, 0.02)
    mouth = block(q, (0, 0.30, 1.20), (0.40, 0.42, 0.17), chamfer=0.08)
    d = cut(d, mouth, 0.02)
    # What the mask covers has rotted away into a hollow with a paler core.
    d = join(d, np.maximum(outline(hole, CORE) + 0.02, np.abs(forward - 0.86) - 0.09), 0.05)
    # Nobody ever finished the back of it.
    rough = smoothstep(-0.25, -0.75, forward)
    return worn(d, p, 0.012) + rough * 0.05 * noise(p, 0.33, 3)


def jaw(p):
    q = both(p)
    side, forward, up = q.T
    d = faces(q, ((1, 0, -0.30), 0.270), ((0.46, 0.888, 0), 0.86), ((0, 1, -0.10), 0.86), ((0, -0.28, -1), -0.915),
              ((0, 0, 1), 1.185), ((0, -1, 0), 0.02), ((0.60, 0.40, -0.69), 0.10))
    chin = faces(q, ((1, 0.55, 0), 0.74), ((0, 1, 0), 1.06), ((0, 0.45, 1), 1.50), ((0, -1, 0), -0.55), ((0, 0.10, -1), -0.60),
                 ((0.7, 0, -0.7), -0.33))
    d = np.minimum(d, chin)
    ramus = block(q, (0.635, -0.02, 1.24), (0.075, 0.24, 0.27), chamfer=0.05)
    d = np.minimum(d, ramus)
    d = cut(d, block(q, (0, 0.28, 1.20), (0.36, 0.36, 0.22), chamfer=0.10), 0.02)
    return worn(d, p, 0.009)


def crown(p):
    """The steps of the headdress."""
    q = both(p)
    d = np.full(len(p), 9.0)
    for low, high, wide, front, back in ((2.36, 2.62, 1.05, 0.83, 0.93), (2.62, 2.86, 0.86, 0.66, 0.76), (2.86, 3.06, 0.60, 0.42, 0.54)):
        d = np.minimum(d, faces(q, ((0, 0, 1), high), ((0, 0, -1), -low), ((1, 0, 0), wide), ((0.42, 0.907, 0), front),
                                ((0, -1, 0), back), ((0.7, -0.7, 0), (wide + back) * 0.63), ((1, 0, 1), wide + high - 0.035),
                                ((0.42, 0.907, 1), front + high - 0.03)))
    # A corner of it has come down.
    d = np.maximum(d, (p @ np.array([-0.75, 0.25, 0.75]) - 2.50 + 0.06 * noise(p, 0.2, 2)) / 1.09)
    return worn(d, p, 0.011)


SPIKES = {
    # foot, tip, half width, half thickness
    "crest_1": ((0, 0.54, 2.74), (0.02, 0.76, 3.74), 0.40, 0.15),
    "crest_2": ((0.42, 0.40, 2.74), (0.70, 0.54, 3.52), 0.33, 0.13),
    "crest_3": ((-0.42, 0.40, 2.74), (-0.70, 0.54, 3.52), 0.33, 0.13),
    "crest_4": ((0.80, 0.14, 2.62), (1.34, 0.22, 3.16), 0.30, 0.12),
    "crest_5": ((-0.80, 0.14, 2.62), (-1.34, 0.22, 3.16), 0.30, 0.12),
    "crest_6": ((0.95, -0.22, 2.40), (1.62, -0.30, 2.62), 0.25, 0.11),
    "crest_7": ((-0.95, -0.22, 2.40), (-1.62, -0.30, 2.62), 0.25, 0.11),
}


def crest(name):
    foot, tip, wide, thick = SPIKES[name]

    def shape(p):
        d = spike(p, foot, tip, wide, thick)
        if name == "crest_3":                                     # broken off
            d = np.maximum(d, (p @ np.array([0.45, 0.2, 0.87]) - 2.60 + 0.05 * noise(p, 0.12, 2)))
        if name == "crest_6":
            d = np.maximum(d, (p @ np.array([0.95, 0.0, 0.3]) - 2.06 + 0.05 * noise(p, 0.12, 2)))
        return worn(d, p, 0.0035, 0.16)

    return shape


EAR = [(-0.34, 1.52), (-0.34, 2.28), (0.16, 2.28), (0.16, 2.05), (0.10, 2.05), (0.10, 1.70), (0.02, 1.70), (0.02, 1.50),
       (-0.08, 1.50), (-0.08, 1.30), (-0.22, 1.30), (-0.22, 1.52)]


def ear(p):
    """A slab with steps on each side of the head."""
    q = both(p)
    edge = outline(q[:, 1:], EAR)
    lean = q[:, 0] - 0.10 * (q[:, 2] - 1.8)
    d = np.maximum(edge, np.abs(lean - 0.90) - 0.115)
    return worn(np.maximum(d, (edge + np.abs(lean - 0.90) - 0.09) / np.sqrt(2)), p, 0.008)


# Where the stones of a layer meet, as (side, lean), and which corners of it are gone.
JOINTS = (((-0.42, 0.10), (0.55, -0.16)), ((0.05, 0.12),), ((-0.25, 0.10),))
GONE = ((((1, 1), 1.62),), (((-1, 1), 1.22),), ())


def course(number):
    """One layer of the neck. The parts of it have moved against each other."""
    centre, half, turn = (
        ((0, -0.30, 0.125), (1.25, 1.00, 0.125), 0.00),
        ((0.03, -0.31, 0.360), (1.00, 0.78, 0.095), 0.06),
        ((-0.03, -0.29, 0.555), (0.76, 0.58, 0.095), -0.07),
    )[number]

    def shape(p):
        whole = d = block(p, centre, half, turn, 0.045)
        side, forward, _ = p.T
        for place, tilt in JOINTS[number]:
            d = cut(d, np.maximum(np.abs(side - place - tilt * forward) - 0.014, -whole - 0.07), 0.01)
        for (x, y), out in GONE[number]:
            d = np.maximum(d, (x * side + y * forward - out + 0.10 * noise(p, 0.3, 2)) / np.hypot(x, y))
        return worn(d, p, 0.012)

    return shape


def bowl(sign):
    """A stepped, square bowl at one of the front corners of the plinth."""
    side, forward, _ = BOWL * [sign, 1, 1]

    def shape(p):
        d = block(p, (side, forward, 0.065), (0.37, 0.37, 0.075), chamfer=0.03)
        d = np.minimum(d, block(p, (side, forward, 0.20), (0.25, 0.25, 0.09), chamfer=0.03))
        d = np.minimum(d, block(p, (side, forward, 0.355), (0.38, 0.38, 0.085), chamfer=0.045))
        d = np.maximum(d, -block(p, (side, forward, 0.50), (0.27, 0.27, 0.135), chamfer=0.03))
        return worn(d, p, 0.010, 0.18)

    return shape


# ---------------------------------------------------------------------------------- flat things


def eyes():
    """A dark stone with a ridge in the depth of each socket, larger than the hole before it."""
    middle = np.array([0.42, 0.72, 1.955])
    ring = [np.array([side, 0.665 - 0.16 * (side - 0.42), up]) for side, up in
            ((0.10, 1.80), (0.13, 2.08), (0.78, 2.26), (0.62, 1.70))]
    return pairs([[ring[i], ring[(i + 1) % 4], middle] for i in range(4)])


def lids():
    """A shutter before each eye. It slides up behind the brow."""
    def at(side, up, out):
        return np.array([side, 0.875 - 0.42 * (side - 0.17) + out, up])
    ring = [(0.11, 1.80), (0.14, 2.10), (0.80, 2.28), (0.62, 1.74)]
    front = [at(*place, 0) for place in ring]
    low = at(0.38, 1.90, 0.045)
    rows = [[front[i], front[(i + 1) % 4], low] for i in range(4)]
    back = [at(*place, -0.05) for place in ring]
    rows += [[back[0], back[2], back[1]], [back[0], back[3], back[2]]]
    for i in range(4):
        j = (i + 1) % 4
        rows += [[front[j], front[i], back[i]], [front[j], back[i], back[j]]]
    return pairs(rows)


TEETH = (((0.10, 0.76), 0.17, 0.062), ((0.27, 0.68), 0.13, 0.055), ((0.42, 0.56), 0.20, 0.062), ((0.485, 0.38), 0.12, 0.05))


def teeth():
    """The row of the lower jaw."""
    rows = []
    for (side, forward), high, half in TEETH:
        foot, tip = np.array([side, forward, 1.14]), np.array([side * 1.03, forward + 0.03, 1.17 + high])
        ring = [foot + np.array([np.cos(a), np.sin(a), 0]) * half for a in (0.5 * np.pi, 0.5 * np.pi + 2.09, 0.5 * np.pi + 4.19)]
        rows += [[ring[i], ring[(i + 1) % 3], tip] for i in range(3)]
    return pairs(rows)


def embers():
    """What burns in the bowls, and how brightly each corner of it does, 0 to 1."""
    middle, half, high = BOWL, 0.275, (0.02, 0.07, 0.015, 0.06)
    ring = [middle + [x * half, y * half, z] for (x, y), z in zip(((-1, -1), (1, -1), (1, 1), (-1, 1)), high)]
    rows = [[ring[i], ring[(i + 1) % 4], middle + [0.03, -0.02, 0.085]] for i in range(4)]
    return pairs(rows), np.tile([0.10, 0.22, 0.42], (4, 1))


def flame(name):
    """A crooked spike with four sides, bright at its foot."""
    foot, tip, wide = FLAMES[name]
    foot = BOWL + foot
    tip = np.array(tip)
    turn = 0.5 + 1.1 * len(tip) * wide
    def ring(share, size):
        around = [turn + i * np.pi / 2 for i in range(4)]
        return [foot + tip * share + np.array([np.cos(a), np.sin(a), 0]) * size * wide for a in around]
    low, belly, neck = ring(0, 0.62), ring(0.26, 1.0), ring(0.62, 0.55)
    belly, neck = [p + [0.02, 0.01, 0] for p in belly], [p + [-0.03, 0.0, 0] for p in neck]
    rows, glow = [], []
    for (a, bright), (b, dim) in zip(((low, 0.80), (belly, 1.00)), ((belly, 1.00), (neck, 0.62))):
        for i in range(4):
            j = (i + 1) % 4
            rows += [[a[i], a[j], b[j]], [a[i], b[j], b[i]]]
            glow += [[bright, bright, dim], [bright, dim, dim]]
    for i in range(4):
        rows.append([neck[i], neck[(i + 1) % 4], foot + tip])
        glow.append([0.62, 0.62, 0.22])
    return pairs(rows), np.array(glow)


def pairs(left):
    """Both sides: (left, right)."""
    left = np.array(left, float)
    return left, left[:, ::-1] * [-1, 1, 1]
