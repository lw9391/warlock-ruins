"""The cloth: the long mantle, the short cape over it and the two sleeves. Each is a sheet with a
number `u` across and `v` along, laid over the net of `joints.py`, and cut to points at its end.

Every sheet is a grid of corners, so a lighter one is only a coarser grid, and folds, tatters and the
place of a stitch in the picture are all said in the same two numbers.
"""

from dataclasses import dataclass

import numpy as np
from scipy.interpolate import CubicSpline

import joints
from fields import noise, smoothstep

AROUND = 360.0
STEP = AROUND / joints.COLUMNS            # degrees between two columns of the net
BACK = 180 - STEP / 2                     # where the last column lies
FOLD, CURL = 0.026, 0.20                  # how deep the folds are (m), how much a rag bends along its middle
CAPE_OUT = 0.020                          # metres that the cape lies outside of the mantle
SEED = 5
RNG = np.random.default_rng(SEED)


def start_afresh():
    """The same tears again, however often the cloth has been cut before."""
    global RNG
    RNG = np.random.default_rng(SEED)


@dataclass
class Sheet:
    """Corners are (across x along)."""

    points: np.ndarray                    # x 3
    u: np.ndarray
    v: np.ndarray
    s: np.ndarray                         # metres across and along the cloth, for paint and for its patch
    t: np.ndarray
    follow: dict                          # share of each bone
    rim: np.ndarray                       # the cut end as a line of (s, t)

    def triangles(self):
        """Numbers of corners, three for each triangle, seen from outside against the clock."""
        across, along = self.u.shape
        number = np.arange(across * along).reshape(across, along)
        a, b, c, d = number[:-1, :-1], number[1:, :-1], number[1:, 1:], number[:-1, 1:]
        # The shorter way across each square, so that folds run along edges and not over them.
        p = self.points.reshape(-1, 3)
        flip = np.linalg.norm(p[a] - p[c], axis=-1) > np.linalg.norm(p[b] - p[d], axis=-1)
        first = np.where(flip[..., None], np.stack([a, d, b], -1), np.stack([a, c, b], -1))
        second = np.where(flip[..., None], np.stack([b, d, c], -1), np.stack([a, d, c], -1))
        rows = np.concatenate([first.reshape(-1, 3), second.reshape(-1, 3)])
        size = np.linalg.norm(np.cross(p[rows[:, 1]] - p[rows[:, 0]], p[rows[:, 2]] - p[rows[:, 0]]), axis=1)
        return rows[size > 1e-7]


def torn(v):
    """How far the back is open at a row, from 1 at the hood to 0."""
    return 1 - smoothstep(0.6, joints.OPEN, v)


def bent(u, v):
    """Where on the net a place of the cloth lies: at the tear the cloth ends at the last column."""
    beyond = np.maximum(np.abs(u) - BACK, 0)
    return np.sign(u) * (np.minimum(np.abs(u), BACK) + beyond * (1 - 0.92 * torn(v)))


class Surface:
    """A smooth skin through the points of the net."""

    def __init__(self):
        net = joints.net()
        closed = np.concatenate([net, net[:1]])
        angles = np.append(joints.ANGLES, joints.ANGLES[0] + AROUND)
        rows = np.arange(joints.ROWS)
        self.down = CubicSpline(rows, np.moveaxis(net, 1, 0), bc_type="natural")
        self.angles, self.closed = angles, closed

    def at(self, u, v):
        """Smooth both ways: first along each column, then around."""
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        flat_u, flat_v = bent(u, v).ravel(), v.ravel()
        columns = self.down(flat_v)                                          # places x columns x 3
        place = np.mod(flat_u - joints.ANGLES[0], AROUND) / STEP
        first = np.floor(place).astype(int) % joints.COLUMNS
        share = (place - np.floor(place))[:, None]
        take = lambda i: columns[np.arange(len(flat_u)), (first + i) % joints.COLUMNS]
        a, b, c, d = take(-1), take(0), take(1), take(2)
        # Corners at the shoulders and at the tear are meant: tighter than a usual smooth line.
        tight = 0.36
        m1, m2 = (c - a) * tight, (d - b) * tight
        q, w = share, share * share
        cube = w * share
        result = b * (2 * cube - 3 * w + 1) + m1 * (cube - 2 * w + q) + c * (3 * w - 2 * cube) + m2 * (cube - w)
        return result.reshape(*u.shape, 3)

    def outwards(self, u, v, step=1.5):
        across = self.at(np.asarray(u) + step, v) - self.at(np.asarray(u) - step, v)
        along = self.at(u, np.asarray(v) + 0.05) - self.at(u, np.asarray(v) - 0.05)
        normal = np.cross(along, across)
        return normal / np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-9)


SURFACE = Surface()


def folds(u, v):
    """Metres outwards: sharp ridges that begin at the shoulders and run down, wider and narrower."""
    turn = np.radians(u)
    drift = 0.35 * np.sin(1.7 * v + 2 * turn) + 0.12 * v
    wave = np.sin(9 * turn + drift) * 0.6 + np.sin(14 * turn - 1.4 * drift + 1.3) * 0.4
    ridge = 1 - 2 * np.abs(wave) ** 0.8
    deep = smoothstep(1.6, 4.0, v) * (1 - 0.55 * smoothstep(5.0, 7.5, v))
    return FOLD * ridge * deep


def shares(u, v, cut):
    """The four points of the net around a place, and how much it follows each. Below `cut` a rag
    follows its own column alone."""
    place = np.mod(bent(u, v) - joints.ANGLES[0], AROUND) / STEP
    column = np.floor(place).astype(int)
    across = place - column
    alone = smoothstep(cut - 0.3, cut + 0.9, v)
    across = across * (1 - alone) + (across > 0.5) * alone
    row = np.minimum(np.floor(v).astype(int), joints.ROWS - 2)
    along = v - row
    row, along = np.maximum(row, 0), np.where(row < 0, 0, along)
    follow = {}
    for dc, weight in ((0, 1 - across), (1, across)):
        for dr, more in ((0, 1 - along), (1, along)):
            for c in range(joints.COLUMNS):
                for r in range(joints.ROWS):
                    here = ((column + dc) % joints.COLUMNS == c) & (row + dr == r)
                    if here.any():
                        name = joints.cloth(c, r)
                        follow[name] = follow.get(name, 0) + here * weight * more
    return follow


def metres(u, v):
    """Metres across and along, of the cloth lying flat: as wide everywhere as at the waist."""
    round_it = np.linspace(-180, 180, 181)
    waist = SURFACE.at(round_it, 3.5)
    across = np.append(0, np.cumsum(np.linalg.norm(np.diff(waist, axis=0), axis=1)))
    rows = np.linspace(0, joints.ROWS - 1, 60)
    front = SURFACE.at(18.0, rows)
    along_it = np.append(0, np.cumsum(np.linalg.norm(np.diff(front, axis=0), axis=1)))
    return np.interp(u, round_it, across), np.interp(v, rows, along_it)


def cut_line(across, tips, valleys, rough):
    """Where the cloth ends at each corner across: long points between the columns' valleys."""
    ends = np.empty(across * len(tips) + 1)
    for i, tip in enumerate(tips):
        left, right = valleys[i], valleys[(i + 1) % len(valleys)]
        for k in range(across):
            x = k / across
            straight = left + (tip - left) * x / 0.5 if x < 0.5 else tip + (right - tip) * (x - 0.5) / 0.5
            ragged = RNG.uniform(-rough, rough) if 0 < x and abs(x - 0.5) > 1e-6 else 0
            ends[i * across + k] = straight + ragged * abs(tip - left)
    ends[-1] = ends[0]
    return ends


def mantle(fine):
    """`fine`: 1 for the file of the game, less for a coarser grid."""
    across = 2 * max(1, round(3 * fine))                # corners between two columns
    along = round(28 * fine)
    count = across * joints.COLUMNS
    tips = np.full(joints.COLUMNS, 8.0)
    valleys = np.array([5.1, 6.0, 5.3, 6.4, 5.0, 5.9, 5.2, 6.3, 5.5, 6.1])
    ends = cut_line(across, tips, valleys, 0.10)
    u = np.linspace(-180, 180, count + 1)
    share = np.linspace(0, 1, along + 1)
    # The torn edge of the hood is ragged too.
    starts = np.where(np.abs(u) > 80, RNG.uniform(-0.30, 0.10, count + 1), RNG.uniform(0, 0.55, count + 1))
    starts[0] = starts[-1]
    u, v = np.broadcast_to(u[:, None], (count + 1, along + 1)).copy(), starts[:, None] + (ends - starts)[:, None] * share
    points = SURFACE.at(u, v)
    normal = SURFACE.outwards(u, v)
    off = (np.mod(u + 180, STEP) / STEP - 0.5) * 2      # across a rag, -1 to 1
    rag = smoothstep(5.0, 6.5, v)
    points = points + normal * (folds(u, v) * (1 - 0.6 * rag) - CURL * 0.12 * rag * (np.abs(off) - 0.4))[..., None]
    index = np.floor(np.mod(u + 180, AROUND) / STEP).astype(int) % joints.COLUMNS
    near = np.where(off < 0, valleys[index], valleys[(index + 1) % joints.COLUMNS])
    s, t = metres(u, v)
    return Sheet(points, u, v, s, t, shares(u, v, near), np.stack([s[:, -1], t[:, -1]], -1))


def cape(fine):
    """A short second layer over the shoulders, cut to sharp triangles: the shape of its family."""
    across = 2 * max(1, round(2 * fine))
    along = max(3, round(6 * fine))
    count = across * joints.COLUMNS
    top, tips = 0.75, np.array([4.0, 3.4, 3.45, 3.5, 4.5, 3.8, 3.9, 3.3, 3.6, 3.7])
    valleys = np.array([2.5, 2.45, 2.30, 2.30, 2.55, 2.75, 2.5, 2.3, 2.3, 2.45])
    ends = cut_line(across, tips, valleys, 0.06)
    u = np.linspace(-179.9, 179.9, count + 1)
    share = np.linspace(0, 1, along + 1)
    u = np.broadcast_to(u[:, None], (count + 1, along + 1)).copy()
    v = top + (ends[:, None] - top) * share
    lift = CAPE_OUT * (0.15 + 0.85 * smoothstep(0, 0.5, share)) + 0.5 * folds(u, v)
    # At the sides it hangs over the arms and goes with them.
    over = np.exp(-(((np.abs(u) - 92) / 24) ** 2)) * smoothstep(2.05, 2.7, v)
    points = SURFACE.at(u, v) + SURFACE.outwards(u, v) * np.maximum(lift, folds(u, v) + 0.008)[..., None]
    arms = np.abs(joints.place(joints.ARM[1])[0]) + 0.050
    # The shoulders end in stiff peaks, higher than what they lie on.
    peak = np.exp(-(((np.abs(u) - 90) / 9) ** 2)) * np.exp(-(((v - 1.98) / 0.26) ** 2))
    points += peak[..., None] * np.stack([0.095 * np.sign(u), np.zeros(u.shape), np.full(u.shape, 0.105)], -1)
    points[..., 0] += np.sign(u) * over * np.maximum(arms - np.abs(points[..., 0]), 0)
    follow = shares(u, v, np.full(u.shape, 9.0))
    follow = {name: share * (1 - over) for name, share in follow.items()}
    further = smoothstep(2.4, 3.6, v)
    for letter, sign in (("l", 1), ("r", -1)):
        near = over * (np.sign(u) == sign)
        follow[f"arm_{letter}_0"], follow[f"arm_{letter}_1"] = near * (1 - further), near * further
    s, t = metres(u, v)
    return Sheet(points, u, v, s, t, follow, np.stack([s[:, -1], t[:, -1]], -1))


SLEEVE_RADII = [0.074, 0.060, 0.056, 0.074, 0.108]


def sleeve(fine, sign):
    """A tube over the arm. On its lower side it goes on as a long rag."""
    count, along = 2 * max(3, round(5 * fine)), max(6, round(13 * fine))
    middle = [joints.place(at) for at in (*joints.ARM, joints.HAND)]
    line = CubicSpline(range(5), middle, bc_type="natural")
    turn = np.linspace(-np.pi, np.pi, count + 1)        # 0 is the lower side, away from the front
    # The rag takes the lower third; the rest ends around the wrist in torn points.
    ends = 3.75 + 0.50 * np.cos(np.arange(count + 1) * np.pi)
    lower = np.clip(1 - np.abs(turn) / 1.35, 0, 1)
    ends = ends + 2.6 * lower
    u = np.broadcast_to(turn[:, None], (count + 1, along + 1)).copy()
    v = -0.35 + (ends[:, None] + 0.35) * np.linspace(0, 1, along + 1)
    arm = np.minimum(v, 4.0)
    way = line(arm, 1)
    way /= np.linalg.norm(way, axis=-1, keepdims=True)
    back = np.array([0.25, 0.80, -0.55])
    low = back - way * (way @ back)[..., None]
    low /= np.linalg.norm(low, axis=-1, keepdims=True)
    side = np.cross(way, low)
    radius = np.interp(arm, range(5), SLEEVE_RADII) * (1 + 0.20 * np.sin(5 * u + 1.3 * v) * smoothstep(0.3, 2, v))
    points = line(arm) + low * (np.cos(u) * radius)[..., None] + side * (np.sin(u) * radius)[..., None]
    # Along the rag it leaves the tube and hangs down.
    hang = np.maximum(v - 4.0, 0)
    chain = CubicSpline([0, 1, 2.6], [middle[4] * 0 + joints.place(joints.FLAP[0]), joints.place(joints.FLAP[1]), joints.place(joints.FLAP_END)])
    shift = chain(np.minimum(hang, 2.6)) - chain(0)
    narrow = 1 - 0.85 * hang / 2.6
    points = np.where(hang[..., None] > 0, line(4.0) + low * (np.cos(u) * radius * narrow)[..., None] + side * (np.sin(u) * radius * narrow)[..., None] + shift, points)
    letter = "l" if sign > 0 else "r"
    follow = {}
    names = [f"arm_{letter}_{i}" for i in range(4)] + [f"hand_{letter}"]
    # Halfway to each neighbour a ring follows both bones alike.
    place = np.clip(arm - 0.0, 0, 4)
    flap = smoothstep(3.1, 4.2, v) * lower[:, None] ** 0.5
    second = smoothstep(4.2, 5.6, v)
    for i, name in enumerate(names):
        follow[name] = np.clip(1 - np.abs(place - i), 0, 1) * (1 - flap)
    follow[f"flap_{letter}_0"] = flap * (1 - second)
    follow[f"flap_{letter}_1"] = flap * second
    points = points * [sign, 1, 1]
    long = np.append(0, np.cumsum(np.linalg.norm(np.diff(line(np.linspace(-0.35, 4, 50)), axis=0), axis=1)))
    t = np.interp(arm, np.linspace(-0.35, 4, 50), long) + hang * 0.14
    s = np.broadcast_to((turn * 0.085 * sign)[:, None], u.shape)
    return Sheet(points, u, v, s, t, follow, np.stack([s[:, -1], t[:, -1]], -1))
