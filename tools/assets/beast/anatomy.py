"""The jaguar under its mask as a distance field: a heavy cat, starved. Only its left half is
described, and the right one mirrors it. Places are (side, forward, up), as in skeleton.py."""

import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator

from fields import bump, capsule, cut, ellipsoid, flat_capsule, join, smoothstep, unit
from skeleton import ENDS, MIDDLE, SIDE

# The trunk and neck, cut across at places from rump to skull: top, bottom, half of the width.
TRUNK = np.array([
    # forward  top    bottom  half width
    (-0.745, 0.640, 0.575, 0.024),
    (-0.700, 0.688, 0.525, 0.060),
    (-0.600, 0.724, 0.462, 0.096),
    (-0.500, 0.727, 0.425, 0.108),
    (-0.380, 0.714, 0.398, 0.104),
    (-0.250, 0.703, 0.362, 0.112),
    (-0.100, 0.698, 0.327, 0.140),
    (0.050, 0.703, 0.308, 0.157),
    (0.200, 0.722, 0.298, 0.155),
    (0.330, 0.744, 0.310, 0.140),
    (0.430, 0.748, 0.350, 0.132),
    (0.520, 0.750, 0.415, 0.126),
    (0.620, 0.764, 0.485, 0.118),
    (0.720, 0.780, 0.545, 0.108),
    (0.790, 0.775, 0.590, 0.090),
])
_profile = [PchipInterpolator(TRUNK[:, 0], TRUNK[:, i], extrapolate=True) for i in (1, 2, 3)]


def joint(name):
    return np.array(SIDE[name][1])


def v(*numbers):
    return np.array(numbers, float)


def trunk(p):
    side, forward, up = p.T
    f = np.clip(forward, TRUNK[0, 0], TRUNK[-1, 0])
    top, bottom, width = (line(f) for line in _profile)
    # The chest is widest above its middle, the belly hangs below it.
    middle = bottom + (top - bottom) * (0.52 + 0.06 * smoothstep(-0.2, 0.2, f))
    height = np.where(up > middle, top - middle, middle - bottom)
    q = np.stack([side / width, (up - middle) / height], -1)
    k0 = np.linalg.norm(q, axis=-1)
    k1 = np.linalg.norm(q / np.stack([width, height], -1), axis=-1)
    across = np.where(k1 > 1e-6, k0 * (k0 - 1) / np.maximum(k1, 1e-6), -width)
    beyond = np.abs(forward - f)
    return np.where(beyond > 0, np.hypot(np.maximum(across, 0), beyond) + np.minimum(across, 0) * 0, across)


# How big the paws are. Jaguars have the heaviest of all cats, in front above all.
PAWS = {"front": 1.33, "hind": 1.16}


def front_leg(p):
    top, shoulder, elbow, wrist, ball = (joint(n) for n in ("scapula", "upperarm", "forearm", "hand", "fingers"))
    out = v(1, 0, 0)
    # The blade: a flat fan from the withers to the point of the shoulder, with its ridge.
    d = flat_capsule(p, v(0.066, 0.300, 0.690), v(0.110, 0.440, 0.500), 0.088, 0.062, v(1, 0, 0.3), 2.0)
    d = join(d, capsule(p, v(0.092, 0.315, 0.700), v(0.138, 0.440, 0.520), 0.016, 0.022), 0.050)
    # The point of the shoulder, the upper arm, and the big muscle that fills the corner behind it.
    d = join(d, ellipsoid(p, shoulder + v(0.002, -0.008, -0.005), (0.054, 0.060, 0.078)), 0.060)
    d = join(d, capsule(p, shoulder, elbow, 0.058, 0.052), 0.050)
    d = join(d, flat_capsule(p, v(0.112, 0.270, 0.550), elbow + v(0.000, 0.000, 0.030), 0.084, 0.058, out, 1.50), 0.055)
    # The elbow's point.
    d = join(d, ellipsoid(p, elbow + v(0.002, -0.032, 0.012), (0.030, 0.028, 0.038)), 0.030)
    # The forearm: heavy above, sinewy below.
    d = join(d, flat_capsule(p, elbow + v(0, 0.022, -0.005), wrist, 0.071, 0.047, out, 1.10), 0.040)
    d = join(d, ellipsoid(p, elbow + v(0.004, 0.034, -0.045), (0.050, 0.036, 0.070)), 0.040)
    d = join(d, ellipsoid(p, wrist + v(0, -0.026, 0.004), (0.022, 0.020, 0.024)), 0.022)
    d = join(d, flat_capsule(p, wrist, ball + v(0, -0.002, 0.014), 0.046, 0.051, v(0, 1, 0.2), 1.10), 0.014)
    return join(d, paw(p, ball, PAWS["front"]), 0.026)


def hind_leg(p):
    hip, knee, hock, ball = (joint(n) for n in ("thigh", "shin", "foot", "toes"))
    out = v(1, 0, 0)
    # The thigh: buttock and back of the leg reach far down, the front edge runs to the knee.
    d = flat_capsule(p, hip + v(0.010, 0.030, 0.010), knee + v(-0.006, -0.030, 0.012), 0.112, 0.066, out, 1.45)
    d = join(d, flat_capsule(p, hip + v(0.010, -0.075, 0.010), v(0.114, -0.490, 0.345), 0.086, 0.052, out, 1.30), 0.070)
    d = join(d, ellipsoid(p, v(0.086, -0.480, 0.640), (0.050, 0.110, 0.062)), 0.060)
    d = join(d, ellipsoid(p, knee + v(0.000, 0.000, 0.000), (0.038, 0.040, 0.050)), 0.045)
    # The calf ends in a tendon with a hollow in front of it.
    calf = knee + (hock - knee) * 0.65
    d = join(d, flat_capsule(p, knee + v(0, -0.040, 0.000), calf, 0.066, 0.040, out, 1.18), 0.045)
    d = join(d, flat_capsule(p, calf, hock + v(0, 0.014, 0.000), 0.043, 0.038, out, 1.08), 0.018)
    d = join(d, capsule(p, v(0.114, -0.525, 0.330), hock + v(0, -0.024, 0.012), 0.026, 0.015), 0.026)
    # The heel, and the long foot down to the toes.
    d = join(d, ellipsoid(p, hock + v(0, -0.014, 0.004), (0.025, 0.028, 0.032)), 0.020)
    d = join(d, flat_capsule(p, hock + v(0, 0.004, -0.008), ball + v(0, 0.000, 0.014), 0.040, 0.045, out, 1.06), 0.018)
    return join(d, paw(p, ball, PAWS["hind"]), 0.024)


# Where each toe starts, how far it reaches, and how far it points outwards.
TOES = ((-0.032, 0.036, -0.14), (-0.0115, 0.050, -0.04), (0.0115, 0.050, 0.04), (0.032, 0.036, 0.14))


def paw(p, ball, size):
    """Broad and round, four toes that arch and touch the ground with their pads."""
    q = (p - v(ball[0], ball[1], 0)) / size
    d = ellipsoid(q, v(0, 0.006, 0.034), (0.046, 0.050, 0.034))
    for side, reach, turn in TOES:
        way = unit(v(np.sin(turn), np.cos(turn), 0))
        root = v(side * 0.80, 0.008, 0.036)
        knuckle = v(side, 0.004, 0.0375) + way * reach * 0.60
        tip = v(side, 0.004, 0.0185) + way * reach
        toe = join(capsule(q, root, knuckle, 0.0190, 0.0185), capsule(q, knuckle, tip, 0.0185, 0.0165), 0.010)
        d = join(d, toe, 0.0070)
    # Flat below, with the edge of the pads.
    return np.maximum(d, 0.0015 / size - q[..., 2]) * size


def tail(p):
    """One smooth line through the joints of the tail, thick at the root, blunt at the end."""
    line = [(0, -0.62, 0.665)] + [MIDDLE[f"tail_{i}"][1] for i in range(1, 6)] + [ENDS["tail_5"]]
    way = CubicSpline(np.linspace(0, 1, len(line)), np.array(line, float))
    radius = PchipInterpolator([0, 0.15, 0.4, 0.75, 1], [0.056, 0.042, 0.032, 0.030, 0.023])
    steps = np.linspace(0, 1, 25)
    pieces = [capsule(p, way(a), way(b), radius(a), radius(b)) for a, b in zip(steps, steps[1:])]
    return np.min(pieces, axis=0)


def skull(p):
    """What shows behind and below the mask: a broad head, cheeks, and round ears."""
    d = ellipsoid(p, v(0, 0.775, 0.715), (0.106, 0.115, 0.084))
    d = join(d, ellipsoid(p, v(0.048, 0.785, 0.665), (0.062, 0.085, 0.070)), 0.045)
    d = join(d, ellipsoid(p, v(0, 0.880, 0.668), (0.050, 0.075, 0.042)), 0.030)
    return d


def ear(p):
    """A round cup, open to the front and a little to the side."""
    q = p - v(0.104, 0.748, 0.812)
    axes = np.stack([unit(v(0.86, 0.10, -0.50)), unit(v(0.10, 0.97, 0.20)), unit(v(0.50, -0.22, 0.84))])
    d = ellipsoid(q @ axes.T, v(0, 0, 0), (0.046, 0.022, 0.056))
    return cut(d, ellipsoid(q @ axes.T, v(0, 0.020, 0.006), (0.034, 0.021, 0.045)), 0.006)


def jaguar(points):
    """The distance to the skin, for points in Blender's axes."""
    p = np.stack([np.abs(points[:, 0]), -points[:, 1], points[:, 2]], -1)
    d = trunk(p)
    d = join(d, skull(p), 0.050)
    d = join(d, front_leg(p), 0.048)
    d = join(d, hind_leg(p), 0.055)
    d = join(d, tail(p), 0.030)
    side, forward, up = p.T
    # The breast, between the points of the shoulders.
    d = join(d, ellipsoid(p, v(0, 0.430, 0.475), (0.110, 0.100, 0.110)), 0.080)
    # A fold of loose skin from the flank to the knee, and the belly's hanging edge.
    d = join(d, flat_capsule(p, v(0.095, -0.300, 0.440), v(0.112, -0.390, 0.395), 0.050, 0.030, v(1, 0, 0), 2.6), 0.060)
    d = join(d, flat_capsule(p, v(0, -0.330, 0.410), v(0, 0.020, 0.350), 0.030, 0.026, v(1, 0, 0), 1.5), 0.050)
    d = join(d, ear(p), 0.014)
    return d + starved(side, forward, up)


def starved(side, forward, up):
    """Bones that show through: ribs, spine and hips."""
    along = forward + 0.42 * (0.55 - up)            # ribs lean backwards on their way down
    wave = 0.5 - 0.5 * np.cos(2 * np.pi * (along - 0.02) / 0.043)
    where = smoothstep(-0.20, -0.08, along) * (1 - smoothstep(0.14, 0.22, forward))
    where = where * smoothstep(0.36, 0.42, up) * (1 - smoothstep(0.62, 0.68, up)) * smoothstep(0.07, 0.12, side)
    d = 0.0034 * wave * where
    # Hollows: behind the ribs, and above the hip.
    d = d + 0.010 * bump(forward + 0.29, 0.07) * bump(up - 0.56, 0.08) * smoothstep(0.05, 0.09, side)
    # The points of the backbone.
    knob = 0.5 + 0.5 * np.cos(2 * np.pi * forward / 0.046)
    back = bump(side, 0.013) * smoothstep(0.66, 0.70, up) * smoothstep(-0.66, -0.55, forward) * (1 - smoothstep(0.48, 0.56, forward))
    return d - 0.0030 * knob * back
