"""What the stone looks like at a point: worn basalt, old bone grown over it, and lines carved into
both. Points are (side, forward, up). Every painter gives colours and a height for the picture of
normals. The two colours are those of ART_DIRECTION, section 1, a little lighter, since shade is
painted over them."""

import numpy as np
from scipy.spatial import cKDTree

import bones
import face
import hands
import visage
from rock import bump, line, noise, outline, smoothstep


def hexcolour(text):
    return np.array([int(text[i:i + 2], 16) for i in (1, 3, 5)]) / 255


BASALT, DEEP = hexcolour("#45434F"), hexcolour("#2B2A34")
WORN, DUST = hexcolour("#85808A"), hexcolour("#77694F")
CRACK, INLAY = hexcolour("#0E0D12"), hexcolour("#A3957A")
BONE, OLD = hexcolour("#E8DCC0"), hexcolour("#A8926C")
GROOVE, PALE = hexcolour("#463A2C"), hexcolour("#B8AC92")
WEAK = hexcolour("#FBF3E0")
DARK = hexcolour("#0B0A0E")

LINE, DEPTH = 0.026, 0.012          # metres: how wide and how deep a carved line is


def mix(a, b, share):
    share = np.clip(np.asarray(share), 0, 1)[..., None]
    return a * (1 - share) + b * share


# ------------------------------------------------------------------------------ carved lines


def spiral(side, up, size, turns=7, way=1):
    """A square spiral, open at both ends."""
    points, step = [np.array([side, up], float)], size / turns * 2
    steps = [(way, 0), (0, 1), (-way, 0), (0, -1)]
    for i in range(turns):
        points.append(points[-1] + np.array(steps[i % 4]) * step * (1 + i // 2))
    return [tuple(point) for point in points]


EAR_LINES = [spiral(-0.06, 2.00, 0.30), [(-0.27, 1.80), (-0.12, 1.80), (-0.12, 1.72), (-0.02, 1.72)],
             [(-0.27, 1.68), (-0.18, 1.68), (-0.18, 1.58), (-0.02, 1.58)], [(-0.15, 1.50), (-0.15, 1.36)]]
PALM_LINES = [spiral(0.00, -0.02, 0.30), [(-0.27, 0.05), (-0.27, 0.20), (-0.19, 0.20), (-0.19, 0.28)],
              [(0.28, -0.16), (0.28, 0.02), (0.22, 0.02), (0.22, 0.16), (0.28, 0.16), (0.28, 0.25)],
              [(-0.20, -0.30), (-0.08, -0.30), (-0.08, -0.23), (0.10, -0.23), (0.10, -0.30), (0.22, -0.30)]]
# In the hollow of the hand, over the bone there.
GRASP_LINES = [[(0.04 - y, x) for x, y in spiral(0.03, 0.03, 0.30, 10)], [(-0.21, 0.06), (-0.21, 0.19), (-0.13, 0.19), (-0.13, 0.25)],
               [(0.24, -0.22), (0.24, -0.10), (0.20, -0.10)]]
CHIN_LINES = [[(0.07, 1.12), (0.07, 0.94), (0.14, 0.94), (0.14, 0.70)], [(0.30, 1.10), (0.30, 0.98), (0.37, 0.98), (0.37, 0.86)]]
FRET = [(0.00, 0.02), (0.00, 0.98), (0.62, 0.98), (0.62, 0.40), (0.32, 0.40), (0.32, 0.66)]


def fret(along_it, up, low, high, period):
    """A stepped line that repeats along a band."""
    size = high - low
    flat = np.stack([np.mod(along_it, period) / size, (up - low) / size], -1)
    end = period / size
    run = [(x * end / 1.05 + 0.08, y) for x, y in FRET] + []
    near = np.minimum(line(flat, run), line(flat, [(run[2][0] + 0.16, 0.02), (run[2][0] + 0.16, 0.60)]))
    return near * size


def carved(name, p, normal):
    """Distance to the nearest line carved into a piece of basalt."""
    side, forward, up = p.T
    none = np.full(len(p), 9.0)
    front = np.abs(normal[:, 1]) > np.abs(normal[:, 0])
    level = np.abs(normal[:, 2]) < 0.6
    if name.startswith("ear"):
        return np.where(np.abs(normal[:, 0]) > 0.7, _all(np.stack([forward, up], -1), EAR_LINES), 9.0)
    if name == "crown":
        run = np.where(front, side, forward)
        near = np.where(up < 2.62, fret(run, up, 2.425, 2.575, 0.30), np.where(up < 2.86, fret(run + 0.1, up, 2.67, 2.80, 0.26), 9.0))
        return np.where(level, near, 9.0)
    if name == "course_0":
        return np.where(level, fret(np.where(front, side, forward), up, 0.06, 0.19, 0.27), 9.0)
    if name.startswith("bowl"):
        return np.where(level, fret(np.where(front, side, forward), up, 0.300, 0.408, 0.24), 9.0)
    if name == "jaw":
        return np.where(normal[:, 1] > 0.5, _all(np.stack([np.abs(side), up], -1), CHIN_LINES), 9.0)
    if name.startswith("crest"):
        foot, tip, wide, _ = face.SPIKES[name]
        way = np.array(tip) - foot
        length = np.linalg.norm(way)
        t = (p - foot) @ way / length
        across = np.linalg.norm((p - foot)[:, [0, 2]] - np.outer(t, way[[0, 2]] / length), axis=1)
        flat = np.stack([across / wide, t / length], -1)
        near = _all(flat, [[(0.0, 0.62), (0.20, 0.42), (0.20, 0.28), (0.42, 0.28), (0.42, 0.10)], [(0.0, 0.42), (0.0, 0.10)]]) * wide
        return np.where(np.abs(normal[:, 1]) > 0.4, near, 9.0)
    q = p - bones.PALM
    if name in ("palm_l", "edge_l"):
        outside = np.where(normal[:, 2] > 0.6, _all(q[:, :2], PALM_LINES), 9.0)
        return np.where(normal[:, 2] < -0.5, _all(q[:, :2], GRASP_LINES), outside)
    parts = name.split("_")
    if parts[0] in bones.FINGERS and parts[1] in "12":
        places, way = bones.finger(parts[0])
        length = bones.FINGERS[parts[0]][2][int(parts[1]) - 1]
        q = p - places[int(parts[1]) - 1]
        flat = np.stack([np.abs(q @ np.array([way[1], -way[0], 0])), q @ way], -1)
        top = 0.86 * length
        chevrons = [[(0.0, top), (0.055, top - 0.055), (0.055, top - 0.11)], [(0.0, top - 0.06), (0.0, top - 0.13)]]
        return np.where(normal[:, 2] > 0.2, _all(flat, chevrons), 9.0)
    return none


def _all(flat, lines):
    near = np.full(len(flat), 9.0)
    for points in lines:
        near = np.minimum(near, line(flat, points))
    return near


def groove(distance, p):
    """1 in a carved line, 0 outside of it. The lines are worn away in places."""
    wide = LINE / 2 + 0.004 * noise(p, 0.05, 2)
    faded = smoothstep(0.75, 0.35, noise(p + 3.1, 0.30, 2))
    return (1 - smoothstep(wide * 0.6, wide, distance)) * faded


# ------------------------------------------------------------------------------ cracks

_seeds = np.random.default_rng(5).uniform([-3.2, -1.8, -0.2], [3.4, 3.2, 4.0], (int(6.6 * 5.0 * 4.2 / 0.24**3), 3))
_tree = cKDTree(_seeds)


def split(p, warp=0.05, share=0.35):
    """Distance to the nearest of a net of cracks, of which only a `share` has opened."""
    q = p + warp * np.stack([noise(p, 0.13, 3), noise(p + 9, 0.13, 3), noise(p + 21, 0.13, 3)], -1)
    distance, _ = _tree.query(q, 2)
    away = (distance[:, 1] - distance[:, 0]) / 2
    return away + 0.05 * smoothstep(0.35, -0.05, noise(p + 4.4, 0.42, 2) + share - 0.5)


# ------------------------------------------------------------------------------ surfaces


def crust(name, p):
    """Where bone has spread over basalt, 0 to 1."""
    side, forward, up = p.T
    if name in ("skull", "jaw", "crown") or name.startswith("ear"):
        away = visage.border(np.stack([side, up], -1))
        grows = 0.055 - np.maximum(away, 0) + 0.13 * noise(p, 0.16, 3) - 0.10 * smoothstep(0.55, 0.15, forward)
        return smoothstep(0, 0.02, grows) * (forward > 0.05) * (name != "jaw")
    q = p - bones.PALM
    if name in ("palm_l", "edge_l"):
        near = np.abs(q[:, 1] - 0.30 + 0.05 * noise(p, 0.2, 2)) - 0.035 + 0.10 * noise(p + 2, 0.13, 3)
        # The hollow of the hand is overgrown: raised for a blow, it shows pale from afar.
        level = np.maximum(np.abs(q[:, 0]) - 0.31, np.abs(q[:, 1] - 0.01) - 0.31) + 0.12 * noise(p + 5, 0.15, 3)
        grasp = smoothstep(0.012, -0.012, level) * smoothstep(0.0, -0.05, q[:, 2])
        return np.maximum(smoothstep(0.012, -0.012, near) * smoothstep(-0.02, 0.05, q[:, 2]), grasp)
    parts = name.split("_")
    if parts[0] in bones.FINGERS:
        if parts[1] == "3":
            return hands.nail(p, parts[0], broken=parts[2] == "r")
        # So are the pads of the fingers.
        places, way = bones.finger(parts[0])
        number = int(parts[1]) - 1
        along = (p - places[number]) @ way / bones.FINGERS[parts[0]][2][number]
        pad = np.abs(along - 0.55) - 0.36 + 0.20 * noise(p, 0.10, 2)
        return smoothstep(0.05, -0.05, pad) * smoothstep(-0.01, -0.045, p[:, 2] - places[number][2])
    return np.zeros(len(p))


def core(name, p):
    """The pale, weak stone under the mask."""
    if name != "skull":
        return np.zeros(len(p))
    flat = np.stack([np.abs(p[:, 0]), p[:, 2]], -1)
    return smoothstep(0.06, -0.02, outline(flat, face.CORE) + 0.06 * noise(p, 0.12, 3)) * (p[:, 1] > 0.4)


def _grain(q):
    """Marks of the chisel, and pits."""
    slant = np.stack([q[:, 0] * 0.8 + q[:, 2] * 0.6, q[:, 1], (q[:, 2] * 0.8 - q[:, 0] * 0.6) * 0.18], -1)
    return noise(slant, 0.030, 2), smoothstep(0.55, 0.95, noise(q + 1.7, 0.022, 2))


def basalt(name, p, normal, edge, hollow):
    """`edge` and `hollow`: how sharply the surface bends outwards and inwards here, 0 to 1."""
    marks, pits = _grain(p)
    colour = mix(BASALT, DEEP, 0.5 + 0.6 * noise(p, 0.45, 3))
    colour = colour * (1 + 0.10 * marks + 0.09 * noise(p, 0.10, 3))[:, None]
    lit = smoothstep(0.25, 0.8, normal[:, 2])
    colour = mix(colour, DUST, lit * (0.28 + 0.30 * noise(p, 0.25, 3)))
    if name.split("_")[0] in ("palm", "edge", "wrist", *bones.FINGERS):
        # Its hands are worn bright, or they would be lost against a dark wall.
        colour = mix(colour, WORN * 1.12, smoothstep(0.0, 0.7, np.abs(normal[:, 2])) * (0.62 + 0.35 * noise(p, 0.16, 3)))
    if name.startswith("bowl"):
        inside = np.abs(p[:, :2] - bones.BOWL[:2] * [np.sign(p[0, 0]), 1]).max(1) < 0.275
        colour = mix(colour, DEEP * 0.45, inside * (p[:, 2] > 0.3) * 0.9)
    colour = mix(colour, DUST * 0.8, hollow * 0.35)
    colour = mix(colour, WORN, np.clip(edge * (0.85 + 0.5 * noise(p, 0.12, 3)), 0, 0.9))
    pale = core(name, p)
    bone = crust(name, p) * (1 - pale)
    colour = mix(colour, WEAK * (0.97 + 0.05 * noise(p, 0.07, 3))[:, None], pale)
    # Palest in the hollow of the hand, which is what is seen of a raised one.
    old = np.where(np.isin(name.split("_")[0], ("palm", "edge", *bones.FINGERS)), 0.10, 0.45)
    colour = mix(colour, mix(BONE, OLD, old + 0.4 * noise(p, 0.10, 3)) * 0.95, bone)
    lines = groove(carved(name, p, normal), p)
    colour = mix(colour, INLAY, lines * (1 - bone) * 0.85)
    # In bone they are dark, as in the mask. Elsewhere the bone has grown over them.
    colour = mix(colour, GROOVE, lines * bone * (normal[:, 2] < -0.5) * 0.92)
    colour = mix(colour, CRACK, pits * 0.35 * (1 - pale))
    opened = split(p)
    colour = mix(colour, CRACK, (1 - smoothstep(0.002, 0.0065, opened)) * (0.9 - 0.45 * pale))
    # The rim of a crack is chipped and lighter.
    colour = mix(colour, WORN, bump(opened - 0.011, 0.005) * 0.35 * (1 - bone))

    def height(q):
        marks, pits = _grain(q)
        opened = split(q)
        result = 0.0022 * marks - 0.0035 * pits + 0.006 * noise(q, 0.09, 3)
        result = result - 0.010 * (1 - smoothstep(0.001, 0.009, opened)) + 0.010 * crust(name, q)
        return result - DEPTH * groove(carved(name, q, normal), q)

    return np.clip(colour, 0, 1), height


def bone(p, normal, edge):
    """The mask."""
    border = -visage.border(np.stack([p[:, 0], p[:, 2]], -1))
    stain = smoothstep(-0.4, 1.0, noise(p, 0.38, 4)) * 0.55
    stain = np.maximum(stain, 0.75 * smoothstep(0.10, 0.0, border) * smoothstep(-0.6, 0.5, noise(p, 0.14, 3)))
    stain = np.maximum(stain, 0.55 * smoothstep(1.45, 0.95, p[:, 2]))
    colour = mix(BONE, OLD, stain)
    colour = colour * (1 + 0.05 * noise(p, 0.09, 3))[:, None]
    # Runs of dirt under the eyes and from the brow.
    run = noise(p * [1, 1, 0.12], 0.045, 2)
    colour = mix(colour, OLD * 0.55, smoothstep(0.25, 1.1, run) * 0.40)
    colour = mix(colour, BONE * 1.05, np.maximum(bump(visage.ridge(p), 0.016) * 0.7, edge * 0.5))
    pores = smoothstep(0.62, 0.95, noise(p, 0.030, 2))
    lines = groove(visage.carved(p), p)
    colour = mix(colour, GROOVE, lines * 0.92)
    colour = mix(colour, OLD * 0.6, pores * 0.25)
    opened = split(p, 0.07, 0.15)
    colour = mix(colour, GROOVE * 0.6, (1 - smoothstep(0.001, 0.0045, opened)) * 0.85)

    def height(q):
        pores = smoothstep(0.55, 0.9, noise(q, 0.030, 2))
        result = 0.0040 * noise(q, 0.12, 3) - 0.0022 * pores - DEPTH * groove(visage.carved(q), q)
        return result - 0.006 * (1 - smoothstep(0.001, 0.006, split(q, 0.07, 0.15)))

    return np.clip(colour, 0, 1), height
