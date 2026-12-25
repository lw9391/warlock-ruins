"""The left hand as distance fields, lying flat: a palm in two parts, a broken wrist, and three
stones for each finger. The right one is its mirror image, but for one broken fingertip."""

import numpy as np

import bones
from rock import block, cut, faces, noise, smoothstep, worn

SPLIT = [(-0.60, 0.17), (-0.22, 0.12), (-0.08, 0.20), (0.10, 0.13), (0.24, 0.20), (0.60, 0.18)]     # (forward, side)
GAP = 0.018


def _palm(p):
    q = p - bones.PALM
    side, forward, up = q.T
    wide = np.stack([np.abs(side), forward, up], -1)
    d = faces(wide, ((1, -0.12, 0), 0.350), ((0, 1, 0), 0.365), ((0, -1, 0), 0.350), ((0.30, 0, 1), 0.165), ((0, 0.45, 1), 0.270),
              ((0, 0, -1), 0.125), ((1, 0, -1), 0.440), ((0, 1, -1), 0.435), ((0.8, -0.8, 0), 0.53))
    # The ball of the thumb.
    c, s = np.cos(0.75), np.sin(0.75)
    turned = np.stack([(side + 0.27) * c - (forward + 0.13) * s, (side + 0.27) * s + (forward + 0.13) * c, up + 0.035], -1)
    d = np.minimum(d, block(turned, (0, 0, 0), (0.22, 0.13, 0.10), chamfer=0.05))
    # Hollow inside, and a notch between two knuckles.
    hollow = np.linalg.norm((q - [0.02, 0.0, -0.20]) / [0.26, 0.30, 0.13], axis=1) - 1
    d = cut(d, hollow * 0.13, 0.03)
    for at in (-0.19, 0.0, 0.19):
        d = np.maximum(d, -(np.abs(side - at) + (0.29 - forward) * 0.45) / 1.1)
    return d


def palm(p):
    q = p - bones.PALM
    over = q[:, 0] - np.interp(q[:, 1], *zip(*SPLIT))
    return worn(np.maximum(_palm(p), over * 0.9 + GAP / 2), p, 0.007, 0.16)


def edge(p):
    q = p - bones.PALM
    over = q[:, 0] - np.interp(q[:, 1], *zip(*SPLIT))
    return worn(np.maximum(_palm(p), -over * 0.9 + GAP / 2), p, 0.007, 0.16)


def wrist(p):
    q = p - bones.PALM
    d = block(q, (0.0, -0.50, -0.005), (0.25, 0.13, 0.105), chamfer=0.05)
    # Here it broke off its arm.
    d = np.maximum(d, -q[:, 1] - 0.535 - 0.05 * noise(p, 0.12, 2) - 0.10 * q[:, 0])
    return worn(d, p, 0.008, 0.16)


def stone(name, number, broken=False):
    """One joint of a finger, `number` 1 to 3 from the palm."""
    places, way = bones.finger(name)
    start, length = places[number - 1], bones.FINGERS[name][2][number - 1]
    half = bones.FINGERS[name][3] * (1.0, 0.93, 0.86)[number - 1]
    side = np.array([way[1], -way[0], 0])

    def shape(p):
        q = p - start
        x, y, z = np.abs(q @ side), q @ way, q[:, 2]
        flat = np.stack([x, y, z], -1)
        gap = 0.010
        if number < 3:
            shaft = faces(flat, ((1, 0.06, 0), half * 0.93), ((0.55, 0, 1), half * 1.10), ((0, 0, -1), half * 0.80), ((1, 0, -1), half * 1.42),
                          ((0, 1, 0), length - gap), ((0, -1, 0), -gap), ((1, 1, 0), half * 0.93 + length - 0.045), ((0, 1, 1), half * 1.05 + length - 0.035))
            collar = faces(flat, ((1, 0, 0), half * 1.06), ((0.55, 0, 1), half * 1.30), ((0, 0, -1), half * 0.92), ((1, 0, -1), half * 1.62),
                           ((0, 1, 0.2), length * 0.30), ((0, -1, 0), -gap), ((1, -1, 0), half * 0.90 - gap), ((0, -1, 1), half * 1.0 - gap))
            d = np.minimum(shaft, collar)
        else:
            # A claw of three planes.
            d = faces(flat, ((1, 0.30, 0), half * 1.10), ((0.75, 0.42, 1), half * 1.28 + 0.03), ((0, -0.12, -1), half * 0.78),
                      ((1, 0.95, 0), half * 0.35 + length * 0.95), ((0, -1, 0), -gap), ((1, 0, -1), half * 1.5),
                      ((0, 1, 1.1), length + 0.01), ((0, -1, 1), half * 0.95 - gap))
        if broken:
            d = np.maximum(d, y - length * 0.42 - 0.25 * z + 0.05 * noise(p, 0.07, 2))
        return worn(d, p, 0.0045, 0.12)

    return shape


def nail(p, name, broken=False):
    """How far a claw is overgrown with bone, 0 to 1."""
    places, way = bones.finger(name)
    y = (p - places[2]) @ way / bones.FINGERS[name][2][2]
    return smoothstep(0.30, 0.38, y + 0.16 * noise(p, 0.07, 2)) * (0 if broken else 1)
