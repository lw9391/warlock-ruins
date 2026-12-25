"""The sentinel stone by stone. Places are (side, forward, up) in metres, its left being positive;
sizes are half of a stone's width, depth and height. Parts of one bone overlap, and round stones
sit in every joint, so that nothing opens when it turns."""

import numpy as np

from joints import LEAN, MIDDLE, place
from stones import Stone, chipped, hull_planes, turned, unit

# What a stone is made of. How each of them glows is in build.py.
BASALT, GLASS, SOCKET, CARVED, CORE, BONE, INSIDE, EYE = range(8)

CHEST = np.array(MIDDLE["chest"][1], float)
FRONT, BACK, ABOVE = (0, -1, 0), (0, 1, 0), (0, 0, 1)


def torso(side, ahead, up):
    """From places along the leaning slab of the torso, seen from the joint of the chest."""
    sin, cos = np.sin(LEAN), np.cos(LEAN)
    return np.array([side, CHEST[1] + up * sin + ahead * cos, CHEST[2] + up * cos - ahead * sin])


class Yard:
    """Where the stones are cut. The same seed gives the same stones."""

    def __init__(self, detail):
        self.detail, self.stones = detail, []

    def _rng(self):
        return np.random.default_rng(1000 + len(self.stones))

    def block(self, bone, kind, centre, half, *, pitch=0.0, yaw=0.0, roll=0.0, top=(1, 1), bottom=(1, 1),
              shift=(0, 0), carved=None, still=(), finer=1.0, **wear):
        """A block, narrower at one end by the shares `top` or `bottom`; `shift` moves its top."""
        axes = turned(pitch, yaw, roll)
        half = np.asarray(half, float)
        points = []
        for up, (across, deep), slide in ((-1, bottom, (0, 0)), (1, top, shift)):
            for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                points.append([x * half[0] * across + slide[0], y * half[1] * deep - slide[1], up * half[2]])
        size = half.min()
        wear = {"bevel": min(0.026, size * 0.17), "chip": min(0.075, size * 0.42), "chips": 5, **wear}
        self._add(bone, kind, place(*centre), axes, np.array(points) @ axes, carved,
                  [np.array(way, float) @ axes for way in still], finer, wear)

    def hull(self, bone, kind, points, *, carved=None, finer=1.0, **wear):
        """The body around some places, for blades and wedges."""
        points = np.array([place(*point) for point in points])
        centre = points.mean(0)
        wear = {"bevel": 0.006, "chip": 0.012, "chips": 2, "knap": 0.0, **wear}
        self._add(bone, kind, centre, np.eye(3), points - centre, carved, [], finer, wear)

    def ball(self, bone, centre, radius, *, squash=(1, 1, 1), kind=SOCKET):
        """A rough round stone in a joint."""
        rng = self._rng()
        count = 26 if self.detail > 0.6 else 18
        turn = np.arange(count) * np.pi * (3 - 5**0.5)
        high = 1 - (np.arange(count) + 0.5) * 2 / count
        ways = np.stack([np.cos(turn) * np.sqrt(1 - high**2), np.sin(turn) * np.sqrt(1 - high**2), high], -1)
        ways = unit(ways + rng.normal(0, 0.10, ways.shape))
        middle = place(*centre)
        planes = np.append(ways, (ways @ middle + radius * rng.uniform(0.93, 1.0, count))[:, None], 1)
        scale = np.array([squash[0], squash[1], squash[2]], float)
        if (scale != 1).any():
            normals = unit(ways / scale)
            reach = radius / np.linalg.norm(ways / scale, axis=1)
            planes = np.append(normals, (normals @ middle + reach)[:, None], 1)
        self.stones.append(Stone(bone, kind, middle, np.eye(3), planes, finer=0.6))

    def blade(self, bone, root, tip, half, *, thick=0.03, across=(0, 0, 1)):
        """A knapped triangle of black glass, set into a stone: from the middle of its root to its
        tip. `half` its root is as wide along `across`."""
        root, tip, across = (np.asarray(x, float) for x in (root, tip, across))
        way = unit(tip - root)
        across = unit(across - way * (across @ way))
        third = np.cross(way, across) * thick
        middle = root * 0.55 + tip * 0.45
        sunk = root - way * 0.05
        self.hull(bone, GLASS, [sunk + across * half, sunk - across * half, tip, tip - way * 0.02 + across * 0.006,
                                middle + third, middle - third, sunk + third * 0.8, sunk - third * 0.8], finer=1.2)

    def _add(self, bone, kind, centre, axes, points, carved, still, finer, wear):
        planes = hull_planes(points + centre)
        planes = chipped(planes, centre, self._rng(), detail=self.detail, still=still, **wear)
        self.stones.append(Stone(bone, kind, centre, axes, planes, carved, finer))


def pairs():
    return ("l", 1), ("r", -1)


def torso_of(yard):
    lean = {"pitch": LEAN}
    yard.block("chest", BASALT, torso(0, 0.00, 0.34), (0.47, 0.21, 0.42), bottom=(0.82, 0.85), **lean)
    yard.block("chest", BASALT, torso(0, -0.08, 0.76), (0.40, 0.13, 0.15), top=(0.85, 0.8), **lean)
    yard.block("chest", BASALT, torso(0, -0.27, -0.06), (0.20, 0.13, 0.13), bottom=(0.55, 0.8), top=(1, 1), carved="band", **lean)
    yard.ball("chest", torso(0, 0.13, 0.62), 0.17)
    for letter, sign in pairs():
        # In front two slabs that meet in a wedge.
        yard.block(f"ribs_{letter}", BASALT, torso(sign * 0.235, 0.215, 0.27), (0.225, 0.095, 0.27), roll=sign * 0.10, yaw=sign * 0.16,
                   bottom=(0.52, 0.8), shift=(sign * 0.02, 0), carved="band", **lean)
        yard.block(f"ribs_{letter}", GLASS, torso(sign * 0.20, 0.225, -0.02), (0.15, 0.075, 0.13), roll=sign * 0.24, yaw=sign * 0.16,
                   bottom=(0.5, 0.7), **lean)
        yard.block("chest", BASALT, torso(sign * 0.42, 0.02, 0.17), (0.11, 0.18, 0.23), roll=sign * 0.16, bottom=(0.8, 0.8), **lean)
        # Behind, two high ones with the core between them.
        yard.block(f"slab_{letter}", BASALT, torso(sign * 0.385, -0.245, 0.42), (0.185, 0.145, 0.47), roll=sign * 0.05,
                   bottom=(0.80, 0.8), top=(0.9, 0.8), carved="border", **lean)
        yard.block(f"slab_{letter}", BASALT, torso(sign * 0.250, -0.255, 0.10), (0.085, 0.120, 0.15), **lean)
        yard.block(f"slab_{letter}", BASALT, torso(sign * 0.250, -0.250, 0.74), (0.085, 0.115, 0.14), **lean)
        # Blades of glass down the sides of the back, the longest above.
        yard.blade(f"slab_{letter}", torso(sign * 0.44, -0.27, 0.82), torso(sign * 0.60, -0.42, 1.09), 0.13, thick=0.06, across=(1, 0, 0))
        yard.blade(f"slab_{letter}", torso(sign * 0.50, -0.30, 0.46), torso(sign * 0.70, -0.52, 0.62), 0.14, thick=0.05)
        yard.blade(f"slab_{letter}", torso(sign * 0.48, -0.30, 0.15), torso(sign * 0.62, -0.47, 0.26), 0.12, thick=0.05)
    yard.block("crest", BASALT, torso(0, -0.21, 0.875), (0.33, 0.115, 0.095), top=(0.75, 0.8), carved="band", **lean)
    yard.block("crest", GLASS, torso(0, -0.20, 0.99), (0.19, 0.085, 0.06), top=(0.75, 0.8), **lean)
    for side, tip, wide in ((0.0, 1.16, 0.11), (0.19, 1.08, 0.085), (-0.19, 1.07, 0.085)):
        yard.blade("crest", torso(side, -0.21, tip - 0.20), torso(side * 1.25, -0.25, tip), wide, thick=0.045, across=(1, 0, 0))


def core_of(yard):
    """The weak spot: a pale crystal, longer than wide, that stands out between the slabs."""
    at = lambda *p: torso(*p)
    middle = 0.42
    points = [at(0, -0.30, middle + 0.27), at(0, -0.30, middle - 0.29)]
    for side in (-1, 1):
        points += [at(side * 0.165, -0.29, middle + 0.05), at(side * 0.150, -0.30, middle - 0.07),
                   at(side * 0.075, -0.445, middle + 0.07), at(side * 0.060, -0.455, middle - 0.08),
                   at(side * 0.11, -0.10, middle)]
    points += [at(0, -0.47, middle + 0.10), at(0.01, -0.475, middle - 0.06)]
    yard.hull("core", CORE, points, finer=1.9, bevel=0.010, chips=7, chip=0.018, knap=0.12)
    for side, up, reach, high in ((0.13, 0.20, 0.42, 0.10), (-0.12, 0.62, 0.41, 0.09), (0.11, 0.63, 0.40, 0.08), (-0.13, 0.21, 0.40, 0.08)):
        yard.hull("core", CORE, [at(side, -0.20, up - high), at(side * 1.5, -0.20, up), at(side, -0.20, up + high),
                                 at(side * 0.5, -0.20, up), at(side * 1.05, -reach, up + 0.01)], finer=1.5)


def hips(yard):
    yard.ball("waist", (0, 0.03, 1.25), 0.24, squash=(1.15, 0.85, 0.8))
    yard.block("waist", BASALT, (0, 0.13, 1.31), (0.25, 0.165, 0.13), pitch=0.15, top=(0.9, 0.9), carved="band")
    yard.block("waist", BASALT, (0, 0.04, 1.19), (0.36, 0.235, 0.105), top=(0.95, 0.95), bottom=(0.85, 0.9))
    yard.block("pelvis", BASALT, (0, 0.0, 1.03), (0.37, 0.235, 0.11), bottom=(0.8, 0.8), carved="band")
    yard.block("pelvis", BASALT, (0, 0.0, 0.93), (0.17, 0.17, 0.10), bottom=(0.6, 0.7))
    # A loincloth of stone, in front and behind: stepped, and pointed below.
    for ahead, long in ((0.215, 0.0), (-0.215, -0.02)):
        yard.block("pelvis", CARVED, (0, ahead, 0.90), (0.145, 0.045, 0.17), pitch=-0.06 * np.sign(ahead), carved="band")
        yard.hull("pelvis", GLASS, [(0.10, ahead - 0.025, 0.76), (-0.10, ahead - 0.025, 0.76), (0.10, ahead + 0.025, 0.76),
                                    (-0.10, ahead + 0.025, 0.76), (0, ahead, 0.60 + long)], finer=1.2)
    for letter, sign in pairs():
        yard.block(f"tasset_{letter}", BASALT, (sign * 0.365, 0.0, 0.925), (0.075, 0.205, 0.155), roll=sign * -0.16,
                   bottom=(0.8, 0.75), carved="band")
        yard.blade(f"tasset_{letter}", (sign * 0.40, 0.0, 0.80), (sign * 0.425, 0.0, 0.64), 0.12, thick=0.03, across=(0, 1, 0))


def head(yard):
    yard.block("head", BASALT, (0, 0.395, 1.900), (0.135, 0.125, 0.165), top=(0.85, 0.8), bottom=(0.8, 0.8), finer=0.7)
    yard.block("head", BASALT, (0, 0.33, 2.050), (0.10, 0.10, 0.06), top=(0.7, 0.7), finer=0.7)


def arms(yard):
    for letter, sign in pairs():
        bone = f"shoulder_{letter}"
        yard.block(bone, BASALT, (sign * 0.645, 0.10, 2.045), (0.205, 0.235, 0.105), roll=sign * 0.20, pitch=0.10, top=(0.85, 0.85),
                   carved="band")
        yard.block(bone, GLASS, (sign * 0.625, 0.09, 2.165), (0.135, 0.160, 0.065), roll=sign * 0.20, pitch=0.10, top=(0.8, 0.8))
        yard.blade(bone, (sign * 0.78, 0.08, 2.03), (sign * 1.01, 0.02, 2.14), 0.17, thick=0.055, across=(0, 1, 0))
        yard.ball(f"upperarm_{letter}", (sign * 0.62, 0.13, 1.86), 0.180)
    # The left one is thinner and mostly hidden: it only holds the shield.
    yard.block("upperarm_l", BASALT, (0.69, 0.10, 1.62), (0.140, 0.150, 0.25), roll=-0.28, pitch=-0.12, bottom=(0.85, 0.85))
    yard.ball("forearm_l", (0.760, 0.070, 1.380), 0.130)
    yard.hull("forearm_l", BASALT, _beam((0.76, 0.07, 1.38), (0.46, 0.43, 1.285), 0.130, 0.150, 0.11), bevel=0.018, chips=4, chip=0.03, knap=0.10)
    # The right one grows heavier towards the fist.
    yard.block("upperarm_r", BASALT, (-0.70, 0.105, 1.56), (0.175, 0.190, 0.275), roll=0.25, pitch=-0.10, top=(0.9, 0.9), bottom=(0.9, 0.9), carved="band")
    yard.ball("forearm_r", (-0.780, 0.070, 1.240), 0.165)
    yard.block("forearm_r", BASALT, (-0.77, 0.130, 0.965), (0.235, 0.245, 0.270), pitch=-0.20, top=(0.72, 0.74), carved="border")
    yard.blade("forearm_r", (-0.92, 0.06, 0.98), (-1.12, -0.09, 1.14), 0.16, thick=0.05)
    yard.ball("fist", (-0.76, 0.20, 0.64), 0.170)
    fist(yard)


def _beam(a, b, wide, high, end):
    """The corners of a beam from a to b."""
    a, b = np.array(a), np.array(b)
    across = unit(np.cross(b - a, [0, 0, 1]))
    above = unit(np.cross(across, b - a))
    return [at + across * x * w + above * y * h for at, w, h in ((a, wide, high), (b, end, end)) for x in (-1, 1) for y in (-1, 1)]


def fist(yard):
    """A closed fist, cut like a hammer. Its knuckles are below, where it strikes."""
    yard.block("fist", BASALT, (-0.76, 0.22, 0.395), (0.250, 0.250, 0.235), top=(0.86, 0.86), carved="border", chips=8)
    for i, side in enumerate((-0.18, -0.06, 0.06, 0.18)):
        low = 0.012 * abs(i - 1.5)
        yard.block("fist", BASALT, (-0.76 + side, 0.345, 0.255 + low), (0.054, 0.165, 0.125), top=(0.95, 0.8), chips=2, bevel=0.016, knap=0.0)
        yard.block("fist", BASALT, (-0.76 + side, 0.130, 0.215 + low), (0.052, 0.115, 0.075), chips=1, bevel=0.014, knap=0.0)
        yard.hull("fist", GLASS, [(-0.76 + side - 0.035, 0.46, 0.20 + low), (-0.76 + side + 0.035, 0.46, 0.20 + low),
                                  (-0.76 + side - 0.03, 0.46, 0.32 + low), (-0.76 + side + 0.03, 0.46, 0.32 + low),
                                  (-0.76 + side, 0.575, 0.225 + low)])
    yard.block("fist", BASALT, (-0.51, 0.27, 0.36), (0.055, 0.16, 0.08), pitch=0.25, chips=3)


# The lines on the shield, metres to its left and up: two square spirals joined by steps.
_SPIRAL = [(0.065, 0.035), (-0.31, 0.035), (-0.31, 0.50), (0.075, 0.50), (0.075, 0.135), (-0.205, 0.135), (-0.205, 0.39),
           (-0.045, 0.39), (-0.045, 0.255)]
_STEPS = [(0.315, 0.10), (0.225, 0.10), (0.225, 0.235), (0.145, 0.235), (0.145, 0.50)]
_NOTCH = [(0.325, 0.50), (0.325, 0.335), (0.235, 0.335), (0.235, 0.50)]
FRETS = [_SPIRAL, _STEPS, _NOTCH]
SHIELD = np.array([0.20, 0.800, 0.945])
SHIELD_FRONT = 0.125
BAR, PROUD = 0.024, 0.024           # half the width of the raised lines, and their height


def shield(yard):
    """A block with steps for corners: a tall plate, a wide one, and the carved one in front."""
    x, f, u = SHIELD
    front = (FRONT,)
    yard.block("shield", BASALT, (x, f - 0.015, u), (0.265, 0.105, 0.755), top=(0.93, 0.8), bottom=(0.85, 0.8), chips=7)
    yard.block("shield", BASALT, (x, f - 0.015, u + 0.01), (0.560, 0.095, 0.400), top=(0.97, 0.9), bottom=(0.95, 0.9), chips=9)
    yard.block("shield", BASALT, (x, f + 0.010, u), (0.405, 0.115, 0.585), bevel=0.024, chips=8, still=front, finer=1.15)
    # The grip and the brace behind it.
    yard.block("shield", BASALT, (x + 0.16, f - 0.17, u + 0.27), (0.10, 0.10, 0.10))
    yard.ball("shield", (0.44, 0.50, 1.275), 0.135)
    for sign in (1, -1):
        for line in FRETS:
            for a, b in zip(line, line[1:]):
                _bar(yard, np.array(a) * sign, np.array(b) * sign)
        # Its narrow sides are set with blades, edge to edge.
        for up in (-0.25, 0.0, 0.25):
            yard.blade("shield", (x + sign * 0.53, f - 0.015, u + up), (x + sign * 0.685, f - 0.005, u + up - 0.03), 0.125, thick=0.04)


def _bar(yard, a, b):
    """A raised line of the carving, a little uneven, and here and there broken off."""
    rng = yard._rng()
    way = unit(np.append(b - a, 0))[:2]
    across = np.array([-way[1], way[0]])
    long = np.linalg.norm(b - a)
    ends = [BAR, long + BAR]
    if long > 0.25 and rng.random() < 0.45:
        ends[1] -= rng.uniform(0.06, 0.11)
    a, long = a - way * BAR, ends[1]
    high = PROUD * rng.uniform(0.75, 1.1)
    points = []
    for along in (0, long):
        inner = along + (0.010 if along == 0 else -0.010)
        for sign in (-1, 1):
            low = a + way * along + across * sign * BAR
            top = a + way * inner + across * sign * (BAR - 0.009)
            for (side, up), ahead in ((low, -0.02), (low, 0.004), (top, high + rng.uniform(-0.003, 0.003))):
                points.append((SHIELD[0] + side, SHIELD[1] + SHIELD_FRONT + ahead, SHIELD[2] + up))
    points = np.array([place(*point) for point in points])
    centre = points.mean(0)
    yard.stones.append(Stone("shield", CARVED, centre, np.eye(3), hull_planes(points), finer=1.1))


def legs(yard):
    for letter, sign in pairs():
        yard.ball(f"thigh_{letter}", (sign * 0.25, 0.0, 0.98), 0.18)
        yard.block(f"thigh_{letter}", BASALT, (sign * 0.265, 0.060, 0.775), (0.185, 0.195, 0.215), pitch=0.28, bottom=(0.88, 0.88))
        yard.ball(f"shin_{letter}", (sign * 0.28, 0.125, 0.555), 0.150)
        yard.block(f"shin_{letter}", BASALT, (sign * 0.285, 0.065, 0.335), (0.180, 0.185, 0.200), pitch=-0.24, top=(0.82, 0.82), carved="band")
        # A wedge over the knee and shin.
        yard.hull(f"shin_{letter}", GLASS, [(sign * 0.18, 0.225, 0.52), (sign * 0.385, 0.225, 0.52), (sign * 0.28, 0.17, 0.72), (sign * 0.28, 0.335, 0.60),
                                            (sign * 0.28, 0.22, 0.30), (sign * 0.20, 0.13, 0.50), (sign * 0.36, 0.13, 0.50)],
                  bevel=0.010, chips=4, chip=0.015, knap=0.10)
        yard.ball(f"foot_{letter}", (sign * 0.29, 0.0, 0.155), 0.125)
        yard.block(f"foot_{letter}", BASALT, (sign * 0.295, 0.030, 0.095), (0.185, 0.240, 0.095), top=(0.78, 0.72), shift=(0, -0.03), still=((0, 0, -1),))
        for i, side in enumerate((-0.115, 0.0, 0.115)):
            long = 0.02 if i == 1 else 0.0
            yard.block(f"foot_{letter}", BASALT, (sign * (0.295 + side), 0.285 + long, 0.058), (0.054, 0.090, 0.058), top=(0.85, 0.6), shift=(0, -0.02),
                       still=((0, 0, -1),), chips=3)


def sentinel(detail=1.0):
    yard = Yard(detail)
    for part in (torso_of, core_of, hips, head, arms, shield, legs):
        part(yard)
    return yard.stones
