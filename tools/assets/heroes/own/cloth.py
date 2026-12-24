"""The clothes. Each garment is a grid cut to a pattern, hung on the body by a cloth simulation.
The mesh of the game is a coarse grid of the same pattern, fitted to the simulated one, so the two
share their texture coordinates exactly."""

import numpy as np
from scipy import interpolate, sparse
from scipy.sparse.linalg import splu

from body import body, torso
from hang import Sheet, Solid, hang, springs
from shape import HEAD, capsule, join, normals_of, push_out, smoothstep, unit

WAIST = 1.055                       # height of the belt
WAIST_RADII = (0.152, 0.120)        # sideways, front to back
WAIST_Y = 0.006


class Pattern:
    """A grid of `columns` x `rows` cells for the game and a finer one, `fine` cells in each, for
    the simulation. `welds` gives, for a (column, row) in cells, the one it is sewn to."""

    def __init__(self, columns, rows, fine, weld=lambda c, r: (c, r)):
        self.columns, self.rows, self.fine, self.weld = columns, rows, fine, weld

    def grid(self, fine):
        """Points as (column, row) in cells, each point's vertex, and the quads as grid points."""
        nc, nr = self.columns * fine, self.rows * fine
        c, r = np.meshgrid(np.arange(nc + 1), np.arange(nr + 1), indexing="ij")
        points = np.stack([c.ravel(), r.ravel()], -1) / fine
        sewn = np.stack(self.weld(points[:, 0].copy(), points[:, 1].copy()), -1)
        key = np.rint(sewn * fine).astype(int)
        key = key[:, 0] * (nr + 1) + key[:, 1]
        kept, vertex = np.unique(key, return_inverse=True)
        i = (np.arange(nc)[:, None] * (nr + 1) + np.arange(nr)).ravel()
        quads = np.stack([i, i + 1, i + nr + 2, i + nr + 1], -1)  # facing outwards
        return points, vertex, quads, kept

    def parts(self, fine):
        return [(self, self.grid(fine)[1])]

    def at(self, function, fine):
        """Vertices of a grid from a function of (column, row)."""
        points, _, _, kept = self.grid(fine)
        return function(points[kept, 0], points[kept, 1])

    def spread(self, coarse_fine, fine):
        """The matrix that takes vertices of a coarser grid to those of a finer one."""
        _, coarse_vertex, _, _ = self.grid(coarse_fine)
        points, _, _, kept = self.grid(fine)
        position = points[kept] * coarse_fine
        limit = np.array([self.columns, self.rows]) * coarse_fine
        cell = np.minimum(position.astype(int), limit - 1)
        t = position - cell
        stride = limit[1] + 1
        rows, columns, values = [], [], []
        for dc in (0, 1):
            for dr in (0, 1):
                weight = np.abs(1 - dc - t[:, 0]) * np.abs(1 - dr - t[:, 1])
                rows.append(np.arange(len(kept)))
                columns.append(coarse_vertex[(cell[:, 0] + dc) * stride + cell[:, 1] + dr])
                values.append(weight)
        shape = (len(kept), coarse_vertex.max() + 1)
        return sparse.csr_matrix((np.concatenate(values), (np.concatenate(rows), np.concatenate(columns))), shape)

    def fit(self, fine_vertices):
        """The coarse grid that lies closest to a finer one."""
        spread = self.spread(1, self.fine)
        own = spread.T @ spread
        smooth = own + 0.02 * sparse.eye(own.shape[0]) * own.diagonal().mean()
        start = spread.T @ fine_vertices / np.asarray(spread.sum(0)).T
        right = spread.T @ fine_vertices + 0.02 * own.diagonal().mean() * start
        return splu(smooth.tocsc()).solve(right)

    def finer(self, vertices, times):
        """A smoothly rounded grid with `times` as many cells as the simulated one."""
        _, vertex, _, _ = self.grid(self.fine)
        nc, nr = self.columns * self.fine, self.rows * self.fine
        table = vertices[vertex].reshape(nc + 1, nr + 1, 3)
        curve = interpolate.RegularGridInterpolator((np.arange(nc + 1), np.arange(nr + 1)), table, method="cubic")
        points, _, _, kept = self.grid(self.fine * times)
        return curve(points[kept] * self.fine)


def tube(columns):
    return lambda c, r: (c % columns, r)


def simulate(pattern, start, rest, held, solids, seconds, bend=0.10, **others):
    """Hangs a garment. `rest`: a position in the uncut pattern for each vertex."""
    groups = []
    for part, vertex in pattern.parts(pattern.fine):
        groups += springs(vertex, part.columns * part.fine, part.rows * part.fine, rest[vertex], bend)
    return hang(start, groups, held, solids, seconds, **others)


def quads_as_triangles(pattern, fine):
    _, vertex, quads, _ = pattern.grid(fine)
    quads = vertex[quads]
    return np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])


def ragged(columns, seed, depth, tears, smooth=0.35):
    """How much shorter the cloth is at each column: a torn edge, straight between columns."""
    random = np.random.default_rng(seed)
    short = random.random(columns) ** 2 * depth
    for _ in range(tears):
        at = random.integers(columns)
        short[at] += depth * random.uniform(1.0, 2.2)
        short[(at + 1) % columns] += depth * random.uniform(0, 0.8)
    short = short * (1 - smooth) + smooth * (np.roll(short, 1) + np.roll(short, -1)) / 2
    return lambda c: np.interp(c, np.arange(columns + 1), np.append(short, short[0]))


# --- Robe ------------------------------------------------------------------------------------------

ROBE = Pattern(56, 26, 5, tube(56))
CHEST_ROWS = 9                                   # rows of cells above the belt
ROBE_TOP, ROBE_HEM = 1.46, 0.118
ROBE_AROUND = ((1.46, 0.95), (1.30, 1.12), (WAIST, 1.14), (0.94, 1.32), (0.52, 1.72), (0.08, 2.15))
CHEST_SLACK = 1.07                               # the chest is cut longer, to sag over the belt
HEM_TEARS = ragged(56, 5, 0.032, 10)


def _ellipse(angle, a, b, y=WAIST_Y):
    """Angle 0 is his front (-Y), a quarter turn his left (+X)."""
    return np.stack([a * np.sin(angle), y - b * np.cos(angle)], -1)


def robe_height(c, r):
    chest = np.clip(r / CHEST_ROWS, 0, 1)
    skirt = np.clip((r - CHEST_ROWS) / (ROBE.rows - CHEST_ROWS), 0, 1)
    long_skirt = WAIST - ROBE_HEM - HEM_TEARS(c)
    return np.where(r <= CHEST_ROWS, ROBE_TOP + (WAIST - ROBE_TOP) * chest, WAIST - long_skirt * skirt)


def _petticoat(p):
    """Keeps the skirt as wide as the bones that swing it, with room for the legs."""
    z = p[..., 2]
    a = np.interp(z, [0.0, 0.12, 0.52, 0.94, 1.0], [0.262, 0.252, 0.210, 0.170, 0.150])
    b = np.interp(z, [0.0, 0.12, 0.52, 0.94, 1.0], [0.222, 0.212, 0.168, 0.125, 0.110])
    angle = np.arctan2(p[..., 0] / a, -(p[..., 1] - 0.0) / b)
    uneven = 1 + 0.035 * np.sin(3 * angle + 0.8) + 0.02 * np.sin(5 * angle + 2)
    d = (np.hypot(p[..., 0] / a, p[..., 1] / b) - uneven) * b
    return np.maximum(np.maximum(d, z - 1.0), -z - 0.05)


def make_robe():
    angle = lambda c: c / ROBE.columns * 2 * np.pi

    def rest(c, r):
        z = robe_height(c, r)
        around = np.interp(-z, [-h for h, _ in ROBE_AROUND], [w for _, w in ROBE_AROUND]) / (2 * np.pi)
        z = np.where(z > WAIST, WAIST + (z - WAIST) * CHEST_SLACK, z)
        return np.concatenate([_ellipse(angle(c), around, around), z[:, None]], 1)

    def start(c, r):
        z = robe_height(c, r)
        t = angle(c)
        a = np.interp(z, [0.08, 0.52, 0.94, WAIST, 1.18, 1.32, ROBE_TOP], [0.30, 0.250, 0.194, WAIST_RADII[0], 0.185, 0.195, 0.135])
        b = np.interp(z, [0.08, 0.52, 0.94, WAIST, 1.18, 1.32, ROBE_TOP], [0.26, 0.208, 0.150, WAIST_RADII[1], 0.145, 0.150, 0.088])
        folds = np.sin(13 * t + 1.6 * np.sin(2 * t + 1) + 0.6 * np.sin(5 * t)) + 0.5 * np.sin(23 * t + 2 * np.sin(3 * t))
        size = 0.026 * smoothstep(WAIST - 0.02, 0.2, z) + 0.004 * smoothstep(0.0, 0.05, np.abs(z - WAIST))
        return np.concatenate([_ellipse(t, a + folds * size, b + folds * size), z[:, None]], 1)

    first = ROBE.at(start, ROBE.fine)
    height = ROBE.at(lambda c, r: np.abs(robe_height(c, r) - WAIST), ROBE.fine)
    row = ROBE.at(lambda c, r: r, ROBE.fine)
    pins = ((height < 0.017) | (row < 0.5)).astype(float)
    chest = lambda p: np.minimum(torso(p), _petticoat(p))
    solid = Solid(chest, (-0.36, -0.32, 0.0), (0.36, 0.32, 1.52))
    first = np.where(pins[:, None] > 0, first, push_out(first, chest, 0.008))
    return simulate(ROBE, first, ROBE.at(rest, ROBE.fine), pins, [solid], 1.2)


# --- Sleeves ---------------------------------------------------------------------------------------

SLEEVE = Pattern(24, 14, 6, tube(24))
SLEEVE_LENGTH = 0.535
SLEEVE_AROUND = ((0.0, 0.50), (0.12, 0.43), (0.45, 0.42), (0.72, 0.50), (1.0, 0.72))
CUFF_DROP = 0.075                                # how much longer the underside is
SLEEVE_SLACK = 1.09                              # longer than the arm, so that it wrinkles
CUFF_TEARS = {"l": ragged(24, 21, 0.018, 3), "r": ragged(24, 8, 0.018, 4)}


def sleeve_length(side, c):
    under = (0.5 + 0.5 * np.cos(c / SLEEVE.columns * 2 * np.pi)) ** 1.5
    return SLEEVE_LENGTH + CUFF_DROP * under - CUFF_TEARS[side](c)


def make_sleeve(side):
    a, b, w = HEAD[f"upperarm_{side}"], HEAD[f"lowerarm_{side}"], HEAD[f"hand_{side}"]
    a = a - unit(b - a) * 0.035
    upper, lower = np.linalg.norm(b - a), np.linalg.norm(w - b)
    # Column 0 is the seam below the arm.
    angle = lambda c: -c / SLEEVE.columns * 2 * np.pi

    def length(c, r):
        return r / SLEEVE.rows * sleeve_length(side, c)

    around = lambda s: np.interp(s / SLEEVE_LENGTH, *zip(*SLEEVE_AROUND)) / (2 * np.pi)

    def rest(c, r):
        s = length(c, r)
        radius = around(s)
        return np.stack([radius * np.sin(angle(c)), -radius * np.cos(angle(c)), s * SLEEVE_SLACK], -1)

    def start(c, r):
        s = length(c, r)
        radius = around(s) * 0.97
        bend = smoothstep(upper - 0.07, upper + 0.07, s)[:, None]
        way = unit(b - a) * (1 - bend) + unit(w - b) * bend
        way = way / np.linalg.norm(way, axis=1, keepdims=True)
        on_upper = a + unit(b - a) * np.minimum(s, upper)[:, None]
        centre = on_upper + unit(w - b) * np.maximum(s - upper, 0)[:, None]
        down = np.array([0, 0, -1.0]) - way * -way[:, 2:3]
        down /= np.linalg.norm(down, axis=1, keepdims=True)
        across = np.cross(way, down)
        centre = centre + down * np.maximum(radius - 0.052, 0)[:, None]
        t = angle(c)[:, None]
        return centre + radius[:, None] * (np.cos(t) * down + np.sin(t) * across)

    arms = lambda p: join(capsule(p, a, b, 0.058, 0.046), capsule(p, b, w, 0.046, 0.032), 0.02)
    first = SLEEVE.at(start, SLEEVE.fine)
    # Held at the shoulder, and softly on top of the wrist, where friction would hold it.
    on_wrist = lambda c, r: 0.03 * smoothstep(0.75, 1.0, r / SLEEVE.rows) * smoothstep(-0.5, -0.9, np.cos(angle(c)))
    pins = SLEEVE.at(lambda c, r: np.where(r < 1.1, 1.0, on_wrist(c, r)), SLEEVE.fine)
    first = np.where(pins[:, None] == 1, first, push_out(first, arms, 0.007))
    low, high = np.minimum(np.minimum(a, b), w) - 0.13, np.maximum(np.maximum(a, b), w) + 0.13
    return simulate(SLEEVE, first, SLEEVE.at(rest, SLEEVE.fine), pins, [Solid(arms, low, high)], 1.0, bend=0.06)


# --- Hood with its cape ----------------------------------------------------------------------------

ARCH, DEEP, CAPE_ROWS = 26, 18, 9    # cells over the head, from the rim to the back, down the cape
SEWN_FRONT = 2                       # rows of the cape closed at the throat


def _sew_hood(c, r):
    c = np.where((r >= DEEP) & (c > ARCH / 2), ARCH - c, c)
    return c, r


HOOD = Pattern(ARCH, DEEP, 6, _sew_hood)


def _sew_cape(c, r):
    c = np.where((r <= SEWN_FRONT) & (c >= 2 * DEEP), 0, c)
    return c, r


CAPE = Pattern(2 * DEEP, CAPE_ROWS, 6, _sew_cape)
CAPE_TEARS = ragged(2 * DEEP + 1, 12, 0.032, 8, 0.25)
# Half of the rim, from the throat to the top, and the seam behind, from the neck to the peak.
RIM = [(0, -0.110, 1.482), (0.050, -0.124, 1.505), (0.090, -0.140, 1.570), (0.107, -0.152, 1.665),
       (0.101, -0.162, 1.760), (0.058, -0.174, 1.842), (0, -0.184, 1.884)]
SEAM = [(0, 0.085, 1.530), (0, 0.100, 1.600), (0, 0.130, 1.685), (0, 0.168, 1.775)]


def _curve(points):
    points = np.array(points, float)
    way = np.append(0, np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1)))
    return interpolate.PchipInterpolator(way / way[-1], points)


_rim, _seam = _curve(RIM), _curve(SEAM)


def _neckline(s):
    """From the throat (0) round his left to the back of the neck (1)."""
    t = np.pi * s
    y = -0.0125 - 0.0975 * np.cos(t)
    return np.stack([0.098 * np.sin(t) ** 0.9, y, 1.482 + 0.048 * (1 - np.cos(t)) / 2 + 0.010 * np.sin(t)], -1)


def hood_start(c, r):
    s = r / DEEP
    up = 1 - np.abs(1 - 2 * c / ARCH)
    left = np.where(c <= ARCH / 2, 1.0, -1.0)
    rim, seam = _rim(up), _seam(up)
    turn = s * np.pi / 2
    x = rim[:, 0] * np.cos(turn) ** 0.75 + 0.02 * np.sin(2 * turn) * np.sin(np.pi * np.clip(up, 0, 1))
    y = rim[:, 1] + (seam[:, 1] - rim[:, 1]) * np.sin(turn)
    z = rim[:, 2] + (seam[:, 2] - rim[:, 2]) * s ** 1.3
    p = np.stack([x, y, z], -1)
    base = np.stack([np.zeros_like(s), RIM[0][1] + (SEAM[0][1] - RIM[0][1]) * np.sin(turn),
                     RIM[0][2] + (SEAM[0][2] - RIM[0][2]) * s ** 1.3], -1)
    p += (_neckline(s) - base) * (1 - smoothstep(0, 0.40, up))[:, None]
    p[:, 0] *= left
    return p


def cape_length(c, r):
    behind = (1 - np.cos(c / DEEP * np.pi)) / 2
    whole = 0.285 + 0.125 * behind ** 1.5 - CAPE_TEARS(c)
    return r / CAPE_ROWS * whole


def cape_start(c, r):
    s = 1 - np.abs(1 - c / DEEP)
    left = np.where(c <= DEEP, 1.0, -1.0)
    neck = _neckline(s)
    t = np.pi * s
    length = cape_length(c, r)
    slope = 0.86
    out = np.stack([np.sin(t) * 1.02, -np.cos(t) * 0.62], -1) * slope
    p = neck.copy()
    p[:, :2] += out * length[:, None]
    p[:, 2] -= length * np.sqrt(1 - np.clip((out**2).sum(1), 0, 0.95)) * 0.8
    folds = np.sin(9 * t + 1.1) + 0.6 * np.sin(17 * t)
    p[:, 2] += 0.010 * folds * smoothstep(0.03, 0.2, length)
    p[:, 0] *= left
    p[:, 0] += left * 0.004 * smoothstep(0, 0.1, length)
    return p


def make_hood(others):
    """The hood and the cape are one piece of cloth: hood first, then the rows of the cape."""
    both = Joined(HOOD, CAPE)
    start = both.at(hood_start, cape_start, HOOD.fine)
    swollen = lambda p: body(p) - 0.012
    start = push_out(start, swollen, 0.008, 12)
    solids = [Solid(swollen, (-0.50, -0.36, 1.00), (0.50, 0.26, 1.92))]
    solids += [Sheet(vertices, normals_of(vertices, faces)) for vertices, faces in others]
    at_neck = lambda c: smoothstep(1.2, 0, np.minimum(c, ARCH - c))
    # The rim is stiff, and the back is stiff enough to keep its peak and not to heap up on the nape.
    pins = both.at(lambda c, r: np.maximum(0.10 * smoothstep(4, 0, r) + 0.006 * smoothstep(6, 11, r), at_neck(c))[:, None],
                   lambda c, r: smoothstep(1.2, 0, r)[:, None], HOOD.fine)[:, 0]
    return simulate(both, start, start, pins, solids, 1.0, bend=0.45)


class Joined:
    """Two patterns sewn together along the neck, seen as one."""

    def __init__(self, hood, cape):
        self.hood, self.cape, self.fine = hood, cape, hood.fine

    def grid(self, fine):
        hood_points, hood_vertex, hood_quads, hood_kept = self.hood.grid(fine)
        cape_points, cape_vertex, cape_quads, cape_kept = self.cape.grid(fine)
        number = np.full(cape_vertex.max() + 1, -1)
        # The first row of the cape is the lower edge of the hood, left half and then right half.
        for column in range(2 * DEEP * fine + 1):
            depth = column if column <= DEEP * fine else 2 * DEEP * fine - column
            arch = 0 if column <= DEEP * fine else ARCH * fine
            number[cape_vertex[column * (CAPE_ROWS * fine + 1)]] = hood_vertex[arch * (DEEP * fine + 1) + depth]
        free = number < 0
        number[free] = hood_vertex.max() + 1 + np.arange(free.sum())
        self.free = free
        points = np.concatenate([hood_points, cape_points])
        vertex = np.concatenate([hood_vertex, number[cape_vertex]])
        quads = np.concatenate([hood_quads, cape_quads + len(hood_points)])
        return points, vertex, quads, (hood_kept, cape_kept)

    def parts(self, fine):
        _, vertex, _, _ = self.grid(fine)
        end = (self.hood.columns * fine + 1) * (self.hood.rows * fine + 1)
        return [(self.hood, vertex[:end]), (self.cape, vertex[end:])]

    def at(self, hood_function, cape_function, fine):
        self.grid(fine)
        cape = self.cape.at(cape_function, fine)
        return np.concatenate([self.hood.at(hood_function, fine), cape[self.free]])

    def split(self, vertices, fine):
        """The vertices as the hood's own and the cape's own."""
        _, vertex, _, _ = self.grid(fine)
        parts, start = [], 0
        for pattern in (self.hood, self.cape):
            _, own, _, _ = pattern.grid(fine)
            part = np.empty((own.max() + 1, vertices.shape[1]))
            part[own] = vertices[vertex[start:start + len(own)]]
            parts.append(part)
            start += len(own)
        return parts
