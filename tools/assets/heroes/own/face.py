"""The head: a gaunt old man, bald, with a short grey beard and a scar. Moulded in centimetres around
his eyes (x to his left, y backwards, z up), one half of the face and its mirror image; the marks
that are not symmetrical come last."""

import numpy as np

from shape import along, capsule, cut, ellipsoid, join, mesh_of, noise, normals_of, smoothstep

EYE = np.array([3.15, -6.75, 0.0])
EYE_RADIUS, IRIS, PUPIL = 1.27, 0.56, 0.20
NECK_END = -16.4
LOW, HIGH = (-9.4, -13.4, NECK_END), (9.4, 11.4, 12.0)


def chain(p, points, k):
    """Capsules through points given as ((x, y, z), radius)."""
    d = None
    for (a, ra), (b, rb) in zip(points, points[1:]):
        piece = capsule(p, a, b, ra, rb)
        d = piece if d is None else join(d, piece, k)
    return d


def curve(points, steps=6):
    """A smooth line through the points."""
    p = [np.array(point, float) for point in points]
    p = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1:i + 3]
        for t in np.linspace(0, 1, steps, endpoint=False):
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return np.array([*out, p[-2]])


def to_line(p, line):
    return np.min([along(p, a, b)[1] for a, b in zip(line, line[1:])], axis=0)


def spot(p, centre, size):
    return np.exp(-(((p - np.array(centre)) / np.array(size)) ** 2).sum(-1))


def _skull(p):
    d = ellipsoid(p, (0, 1.2, 3.4), (7.2, 9.3, 7.4))
    d = join(d, ellipsoid(p, (0, -3.6, 4.6), (5.6, 4.9, 5.0)), 2.0)                # forehead
    d = cut(d, ellipsoid(p, (8.6, -4.6, 2.6), (2.2, 3.4, 3.2)), 2.0)               # temple
    d = join(d, ellipsoid(p, (0, -2.6, -2.5), (5.6, 6.1, 8.0)), 2.2)
    d = join(d, capsule(p, (4.9, 0.4, -6.0), (1.5, -6.8, -9.9), 1.1, 1.1), 2.0)    # jaw
    d = join(d, ellipsoid(p, (0, -7.5, -9.9), (1.9, 1.5, 1.35)), 1.4)              # chin
    d = join(d, ellipsoid(p, (4.15, -5.8, -2.5), (1.7, 1.6, 1.15)), 2.4)           # cheekbone
    d = join(d, capsule(p, (5.1, -4.6, -2.1), (6.1, 0.3, -0.8), 0.65, 0.45), 2.6)
    d = cut(d, ellipsoid(p, (6.8, -4.6, -6.6), (1.7, 3.1, 2.6)), 2.8)              # hollow cheek
    brow = [((0.9, -8.35, 1.75), 0.70), ((2.8, -7.9, 2.15), 0.62), ((4.6, -6.4, 1.75), 0.50), ((5.3, -5.3, 0.4), 0.45)]
    d = join(d, chain(p, brow, 0.5), 1.7)
    d = join(d, ellipsoid(p, (0, -7.9, 2.0), (1.5, 1.1, 1.0)), 1.4)
    return cut(d, ellipsoid(p, (2.9, -9.0, 0.15), (1.75, 1.6, 1.15)), 1.3)         # eye socket


def _neck(p, d):
    d = join(d, capsule(p, (0, 3.4, -4), (0, 4.6, -19), 4.5, 4.9), 2.2)
    d = join(d, capsule(p, (6.0, 2.6, -3.6), (1.2, -0.6, -18), 0.9, 0.85), 1.2)
    return join(d, ellipsoid(p, (0, -0.75, -13.2), (0.8, 0.75, 1.2)), 1.8)         # larynx


def _nose_and_mouth(p, d):
    d = join(d, ellipsoid(p, (0, -5.6, -6.7), (3.7, 3.45, 3.1)), 1.6)
    d = join(d, ellipsoid(p, (0, -8.5, -3.0), (1.75, 1.5, 1.7)), 1.3)
    d = join(d, chain(p, [((0, -8.3, 1.1), 0.6), ((0, -9.7, -0.9), 0.66), ((0, -10.6, -3.0), 0.62)], 0.6), 1.0)
    d = join(d, ellipsoid(p, (0, -10.75, -3.45), (0.98, 0.95, 0.82)), 0.6)
    d = join(d, ellipsoid(p, (1.15, -9.6, -3.75), (0.72, 1.1, 0.7)), 0.55)
    d = join(d, capsule(p, (0, -10.8, -4.0), (0, -9.0, -4.6), 0.36, 0.4), 0.45)
    d = cut(d, ellipsoid(p, (0.66, -10.0, -4.5), (0.36, 0.62, 0.42)), 0.25)        # nostril
    upper = [((0, -8.98, -6.2), 0.33), ((0.65, -8.98, -6.08), 0.35), ((1.6, -8.6, -6.4), 0.28), ((2.5, -8.0, -6.8), 0.1)]
    lower = [((0, -8.85, -7.2), 0.42), ((1.1, -8.68, -7.15), 0.37), ((2.4, -8.0, -6.9), 0.1)]
    d = join(d, chain(p, upper, 0.2), 0.5)
    d = join(d, chain(p, lower, 0.2), 0.5)
    gap = curve([(0, -9.4, -6.72), (1.3, -9.1, -6.68), (2.75, -7.95, -6.95)], 4)
    d = cut(d, to_line(p, gap) - 0.05, 0.28)
    return cut(d, ellipsoid(p, (0, -10.1, -8.35), (1.6, 1.1, 0.5)), 0.9)


def _eyelids(p, d):
    d = join(d, ellipsoid(p, EYE, (1.5, 1.5, 1.45)), 0.55)
    d = join(d, ellipsoid(p, (4.75, -6.0, -0.1), (0.7, 1.0, 0.7)), 0.8)            # corners
    d = join(d, ellipsoid(p, (1.75, -7.45, -0.15), (0.45, 0.6, 0.4)), 0.6)
    across = p[..., 0] - EYE[0]
    up = p[..., 2] - EYE[2] - 0.05 * across
    opening = np.maximum(np.hypot(across, up + 1.90) - 2.20, np.hypot(across, up - 1.83) - 2.2)
    return cut(d, np.maximum(opening, p[..., 1] - (EYE[1] - 0.15)), 0.09)


def _ear(p):
    turn, tilt = 0.5, 0.2
    q = p - np.array([6.75, 1.9, -1.2])
    back = q[..., 1] * np.cos(turn) + q[..., 0] * np.sin(turn)
    away = q[..., 0] * np.cos(turn) - q[..., 1] * np.sin(turn)
    back, up = back * np.cos(tilt) - q[..., 2] * np.sin(tilt), back * np.sin(tilt) + q[..., 2] * np.cos(tilt)
    q = np.stack([back, up, away], -1)
    rim = [(1.45 * np.cos(a), 2.75 * np.sin(a) + 0.1, 0.28) for a in np.linspace(-1.1, np.pi * 1.02, 14)]
    inner = np.array([(0.35, 2.0, 0.2), (0.75, 0.9, 0.32), (0.8, -0.3, 0.34), (0.35, -1.3, 0.3)])
    d = join(ellipsoid(q, (0, 0, 0), (1.55, 3.0, 0.38)), to_line(q, np.array(rim)) - 0.27, 0.25)
    d = join(d, to_line(q, inner) - 0.24, 0.35)
    d = cut(d, ellipsoid(q, (-0.3, -0.3, 0.62), (0.85, 1.15, 0.7)), 0.3)
    d = join(d, ellipsoid(q, (-1.15, -0.35, 0.3), (0.38, 0.5, 0.33)), 0.3)
    return join(d, ellipsoid(q, (-0.25, -2.55, 0.12), (0.8, 0.85, 0.36)), 0.5)     # lobe


def half(p):
    """The bare form without wrinkles or hair, for his left side."""
    d = _eyelids(p, _nose_and_mouth(p, _neck(p, _skull(p))))
    return join(d, _ear(p), 0.5)


def folded(p):
    return np.concatenate([np.abs(p[..., :1]), p[..., 1:]], -1)


def on_face(points):
    """Points given as (x, z) put on the front of the face."""
    depth = np.linspace(-13, -1, 240)
    result = []
    for x, z in points:
        line = np.stack([np.full(240, x), depth, np.full(240, z)], -1)
        result.append((x, depth[np.argmax(half(line) < 0)], z))
    return result


# Wrinkles as lines on the face: points (x, z), width, depth. A negative depth stands out.
WRINKLES = [
    ([(-0.3, 4.1), (1.4, 4.22), (2.9, 4.32), (4.3, 3.95)], 0.17, 0.11),            # forehead
    ([(-0.3, 5.1), (1.4, 5.22), (2.9, 5.32), (4.3, 4.95)], 0.17, 0.12),
    ([(-0.3, 6.2), (1.4, 6.32), (2.9, 6.42), (4.3, 6.05)], 0.17, 0.08),
    ([(0.4, 4.6), (1.8, 4.7), (3.3, 4.7)], 0.09, 0.03),
    ([(0.55, 1.4), (0.6, 2.2), (0.85, 3.1)], 0.16, 0.18),                          # frown
    ([(4.75, 0.14), (5.3, 0.38), (5.75, 1.5)], 0.10, 0.07),                        # corner of the eye
    ([(4.75, 0.0), (5.3, 0.1), (5.75, 0.75)], 0.10, 0.07),
    ([(4.75, -0.15), (5.3, -0.21), (5.75, -0.1)], 0.10, 0.07),
    ([(4.75, -0.31), (5.3, -0.52), (5.75, -1.0)], 0.10, 0.07),
    ([(1.95, 0.35), (2.6, 0.78), (3.5, 0.86), (4.5, 0.3)], 0.13, 0.13),            # fold of the lid
    ([(1.8, -0.75), (2.6, -1.35), (3.7, -1.4), (4.7, -0.8)], 0.20, 0.13),          # bags
    ([(2.1, -1.5), (3.0, -2.1), (4.0, -2.0)], 0.22, 0.09),
    ([(1.85, -3.3), (2.6, -4.6), (3.2, -6.2), (3.3, -7.4)], 0.28, 0.21),           # nose to mouth
    ([(1.75, -2.9), (2.05, -3.4), (2.0, -4.1), (1.6, -4.5)], 0.14, 0.13),          # wing of the nose
    ([(3.9, -4.6), (4.3, -6.0), (4.2, -7.6)], 0.25, 0.08),                         # cheek
    ([(4.5, -3.8), (4.3, -5.2), (4.0, -6.6)], 0.09, 0.03),
    ([(5.1, -4.2), (4.9, -5.2), (4.6, -6.6)], 0.09, 0.03),
]
_wrinkles = [(curve(on_face(points), 5), width, depth) for points, width, depth in WRINKLES]
_scars = [curve(on_face(points), 5) for points in ([(3.9, 3.6), (3.6, 2.4), (3.75, 1.2)], [(3.95, -1.7), (3.8, -2.9), (4.1, -4.1)])]
_eyebrow = curve(on_face([(1.0, 1.75), (2.5, 2.4), (3.8, 2.35), (4.9, 1.55)]))
_mouth = curve([(0, -9.1, -6.75), (1.3, -8.8, -6.7), (2.5, -8.0, -6.9)], 4)
_lips = curve([(0, -9.0, -6.75), (1.2, -8.8, -6.7), (2.4, -8.0, -6.9)], 4)


def wrinkles(p):
    total = np.zeros(len(p))
    for line, width, depth in _wrinkles:
        near = np.nonzero(((p > line.min(0) - 3 * width) & (p < line.max(0) + 3 * width)).all(1))[0]
        if not len(near):
            continue
        steps = [along(p[near], a, b) for a, b in zip(line, line[1:])]
        distance = np.stack([d for _, d in steps])
        nearest = distance.argmin(0)
        place = (nearest + np.take_along_axis(np.stack([t for t, _ in steps]), nearest[None], 0)[0]) / len(steps)
        fade = np.sin(np.pi * np.clip(place, 0.02, 0.98)) ** 0.6
        total[near] += depth * fade * np.exp(-(distance.min(0) / width) ** 2)
    return total


def to_scar(p):
    """Only on his left side."""
    return np.minimum(*[to_line(p, scar) for scar in _scars])


# --- Beard and brows -------------------------------------------------------------------------------


def beard(p):
    """How thickly the beard grows, 0 to 1, clear of the lips and of the lobes of the ears."""
    x, y, z = np.moveaxis(folded(p), -1, 0)
    mouth = to_line(folded(p), _mouth)
    edge = np.interp(y, [-9.5, -7.5, -5, -1.5, 1], [-7.6, -7.3, -5.8, -3.0, -1.0]) + 0.35 * noise(p, 0.9, 2)
    grown = smoothstep(0, 1.8, edge - z) * smoothstep(-12.4, -10.8, z)
    grown = grown * smoothstep(-0.2, -2.4, y) * smoothstep(0.50, 0.85, mouth)
    lip = smoothstep(-4.85, -5.45, z) * smoothstep(-9.3, -8.3, z) * smoothstep(3.9, 2.9, x)
    lip = lip * smoothstep(0.28, 0.55, mouth) * smoothstep(-6.5, -7.5, y)
    lip = lip * smoothstep(-6.7, -6.2, np.where(x < 2.3, z, -6))
    return np.maximum(grown, lip)


def eyebrows(p):
    return np.exp(-(to_line(folded(p), _eyebrow) / 0.30) ** 4)


def strands(p):
    """-1 to 1, long hairs lying one beside the other, down and a little outwards."""
    q = p - np.stack([0.10 * p[..., 0] * (p[..., 2] + 6) / 6, 0 * p[..., 0], 0 * p[..., 0]], -1)
    return np.clip(0.45 * noise(q * [1, 1, 0.08], 0.50, 2) + 0.75 * noise(q * [1, 1, 0.08] + 5, 0.20, 1), -1, 1)


def _hair(p, d):
    """The hair as a mass standing out from the skin."""
    grown = beard(p)
    chin = spot(folded(p), (0, -8.6, -10.2), (3.0, 2.4, 2.0))
    thick = grown * (0.26 + 0.75 * chin) + 0.10 * eyebrows(p)
    d = d - thick
    tuft = ellipsoid(folded(p), (0, -7.1, -10.9), (2.7, 2.2, 2.1))
    tuft = tuft + 0.45 * np.abs(noise(p * [1, 1, 0.08], 0.6, 2)) * smoothstep(-11, -13.5, p[..., 2])
    d = join(d, tuft, 2.2)
    d = join(d, chain(folded(p), [((0.5, -7.6, -11.6), 1.5), ((0.15, -8.0, -13.9), 0.35)], 0.5), 1.2)
    hairy = np.maximum(grown, smoothstep(-10.6, -11.4, p[..., 2]) * smoothstep(-4.5, -6.0, p[..., 1]))
    return d - 0.05 * strands(p) * hairy - 0.03 * strands(p[..., [2, 1, 0]]) * eyebrows(p)


def head(p):
    q = folded(p)
    d = _hair(p, half(q))
    near = np.abs(d) < 0.8
    if near.any():
        bare = 1 - np.clip(beard(p[near]), 0, 1)
        d[near] += (wrinkles(q[near]) * (1 + 0.25 * noise(p[near], 0.8, 2)) + 0.012 * noise(p[near], 0.7, 3)) * bare
        d[near] += 0.09 * np.exp(-((to_scar(p[near]) / 0.10) ** 2))
    return np.minimum(d, np.linalg.norm(q - EYE, axis=-1) - EYE_RADIUS)


def askew(p):
    """Nobody is symmetrical: the nose, the jaw and one brow are a little off."""
    p = p.copy()
    x, z = p[:, 0].copy(), p[:, 2].copy()
    front = np.clip((-p[:, 1] - 2) / 6, 0, 1)
    p[:, 0] += front * (0.16 * np.exp(-(((z + 2.2) / 1.7) ** 2) - (x / 2) ** 2) - 0.14 * np.exp(-(((z + 8) / 3) ** 2)))
    p[:, 2] += front * (0.05 * x * np.exp(-(((z + 7) / 1.6) ** 2)) - 0.16 * np.exp(-(((x - 3) / 1.8) ** 2) - (z - 2) ** 2)
                        + 0.05 * np.exp(-(((x + 3) / 2) ** 2) - ((z - 2) / 1.2) ** 2))
    return p


# --- Paint, in linear light ------------------------------------------------------------------------

SKIN, FLUSHED, AROUND_EYE = (0.47, 0.30, 0.215), (0.47, 0.165, 0.115), (0.24, 0.115, 0.115)
LIP, AGE_SPOT, SCAR = (0.31, 0.12, 0.105), (0.23, 0.12, 0.07), (0.55, 0.33, 0.28)
HAIR_DARK, HAIR, HAIR_LIGHT = (0.050, 0.042, 0.035), (0.155, 0.138, 0.118), (0.27, 0.25, 0.22)
IRIS_COLOUR, WHITE = (0.17, 0.22, 0.21), (0.36, 0.30, 0.25)


def mix(colour, to, share):
    share = np.asarray(share)[:, None]
    return colour * (1 - share) + np.array(to) * share


def paint(p, normals):
    q = folded(p)
    colour = np.tile(np.array(SKIN), (len(p), 1))
    red = 0.50 * spot(q, (0, -10.7, -3.6), (1.5, 1.7, 1.1)) + 0.33 * spot(q, (4, -7, -3), (1.7, 2, 1.3)) \
        + 0.45 * spot(q, (7.4, 2, -1), (1.4, 3, 3.4))
    colour = mix(colour, FLUSHED, np.clip(0.8 * red * (1 + 0.3 * noise(p, 0.5, 3)), 0, 1))
    colour = mix(colour, AROUND_EYE, 0.70 * spot(q, EYE, (1.9, 2.4, 1.3)))
    colour = mix(colour, LIP, 0.65 * np.exp(-((np.maximum(to_line(q, _lips) - 0.38, 0) / 0.12) ** 2)))
    colour = mix(colour, AGE_SPOT, 0.45 * smoothstep(0.85, 1.15, noise(p, 0.7, 2)) * (p[:, 2] > -4))
    depth = 0.35
    hollow = np.clip(1 - head(p + normals * depth) / depth, -0.4, 1)
    colour *= (1 - 0.6 * np.clip(hollow, 0, 1) - 0.2 * np.clip(hollow, -1, 0))[:, None]
    colour = mix(colour, SCAR, 0.6 * np.exp(-((to_scar(p) / 0.13) ** 2)))

    lying = strands(p)
    hair = mix(np.tile(np.array(HAIR), (len(p), 1)), HAIR_LIGHT, np.clip(0.35 + 0.9 * lying, 0, 1))
    hair = mix(hair, HAIR_DARK, np.clip(-0.2 - 1.1 * lying, 0, 0.85))
    thick = np.maximum(beard(p), smoothstep(-10.4, -11.2, p[:, 2]) * smoothstep(-4.0, -5.5, p[:, 1]))
    single = smoothstep(0.25, 0.75, 0.45 * lying + 0.5 + 1.0 * (thick - 0.42))        # thin at the edge: hair by hair
    share = (single * (thick > 0.02))[:, None]
    colour = colour * (1 - share) + hair * share
    brow = eyebrows(p) * smoothstep(-0.6, 0.2, strands(p[:, [2, 1, 0]]) + eyebrows(p) - 0.3) * (to_scar(p) > 0.16)
    colour = mix(colour, HAIR, 0.85 * brow)

    from_eye = np.linalg.norm(q - EYE, axis=1)
    eye = (from_eye < EYE_RADIUS + 0.03) & (q[:, 1] < EYE[1])
    gaze = np.hypot(q[:, 0] - EYE[0] - 0.03, q[:, 2] - EYE[2])
    ball = mix(np.tile(np.array(WHITE), (len(p), 1)), IRIS_COLOUR, smoothstep(IRIS + 0.04, IRIS - 0.04, gaze))
    ball *= (1 - 0.7 * np.exp(-(((gaze - IRIS) / 0.07) ** 2)))[:, None]
    ball = mix(ball, (0.004, 0.004, 0.004), smoothstep(PUPIL + 0.03, PUPIL - 0.03, gaze))
    colour[eye] = ball[eye]
    return np.clip(colour * (1 + 0.05 * noise(p, 0.9, 2))[:, None], 0.003, 1)


def sculpt(step=0.10):
    """Vertices, triangles and linear colours."""
    vertices, faces = mesh_of(head, LOW, HIGH, step)
    normals = normals_of(vertices, faces)
    return askew(vertices), faces, paint(vertices, normals)
