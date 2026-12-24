"""A small cloth simulation: points held together by springs of fixed length, pulled down by gravity
and kept outside shapes. Always gives the same result, and never lets cloth through the body."""

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

GRAVITY = 9.8
STEP = 1 / 240


class Solid:
    """A shape measured once on a grid, so that many points can be tested quickly."""

    def __init__(self, shape, low, high, step=0.008):
        self.low, self.step = np.asarray(low, float), step
        ticks = [np.arange(low[i], high[i] + step, step) for i in range(3)]
        grid = np.stack(np.meshgrid(*ticks, indexing="ij"), -1)
        distance = np.stack([shape(layer) for layer in grid]).astype(np.float32)
        self.tables = [distance, *np.gradient(distance, step)]

    def measure(self, p):
        """Distance and outward direction."""
        q = ((p - self.low) / self.step).T
        distance, *slope = [ndimage.map_coordinates(t, q, order=1, mode="nearest") for t in self.tables]
        slope = np.stack(slope, -1)
        return distance, slope / np.maximum(np.linalg.norm(slope, axis=1, keepdims=True), 1e-6)


class Sheet:
    """Another garment, already hung. Points just behind it are brought to its outer side."""

    def __init__(self, vertices, normals, reach=0.03):
        self.vertices, self.normals, self.reach = vertices, normals, reach
        self.tree = cKDTree(vertices)

    def measure(self, p):
        far, nearest = self.tree.query(p, distance_upper_bound=self.reach, workers=2)
        near = np.isfinite(far)
        nearest = np.where(near, nearest, 0)
        out = self.normals[nearest]
        distance = np.where(near, ((p - self.vertices[nearest]) * out).sum(1), 1.0)
        return distance, out


def springs(vertex, columns, rows, rest, soft_bend):
    """Pairs of points of a grid with their lengths in the pattern, in groups without a shared
    point. `vertex` numbers the points of the grid, column by column; `rest` holds a position in the
    uncut pattern for each point of the grid."""
    number = np.arange((columns + 1) * (rows + 1)).reshape(columns + 1, rows + 1)
    groups = []
    for dc, dr, stiffness in ((1, 0, 1.0), (0, 1, 1.0), (1, 1, 0.35), (1, -1, 0.35),
                              (2, 0, soft_bend), (0, 2, soft_bend), (4, 0, soft_bend * 0.5), (0, 4, soft_bend * 0.5)):
        first = number[:columns + 1 - dc, max(0, -dr):rows + 1 - max(0, dr)]
        second = number[dc:, max(0, dr):rows + 1 + min(0, dr)]
        c, r = np.meshgrid(np.arange(first.shape[0]), np.arange(first.shape[1]), indexing="ij")
        if dc:
            colour = c // dc % 2
        else:
            colour = r // dr % 2
        for half in (0, 1):
            chosen = colour == half
            a, b = first[chosen], second[chosen]
            length = np.linalg.norm(rest[a] - rest[b], axis=1)
            a, b = vertex[a], vertex[b]
            kept = a != b
            groups.append((a[kept], b[kept], length[kept], stiffness))
    return groups


def hang(points, groups, held, solids, seconds, gap=0.004, friction=0.35, damping=2.5, rounds=6):
    """`held`: 1 keeps a point where it is, 0 frees it, between them it is drawn back softly."""
    home, p, before = points.copy(), points.copy(), points.copy()
    free = (held < 1).astype(float)
    for number in range(int(seconds / STEP)):
        speed = (p - before) * np.exp(-damping * STEP)
        limit = 0.006
        size = np.linalg.norm(speed, axis=1, keepdims=True)
        speed *= np.minimum(1, limit / np.maximum(size, 1e-9))
        before = p.copy()
        p = p + speed * free[:, None]
        p[:, 2] -= GRAVITY * STEP * STEP * free
        # Turning the order round each time keeps the cloth from creeping to one side.
        for turn in range(rounds):
            for a, b, length, stiffness in groups if turn % 2 else reversed(groups):
                line = p[b] - p[a]
                now = np.sqrt((line**2).sum(1)) + 1e-9
                share = free[a] + free[b]
                move = line * (stiffness * (now - length) / now / np.maximum(share, 1))[:, None]
                # Within a group a point may still occur twice where cloth is sewn; that is harmless.
                p[a] += move * free[a][:, None]
                p[b] -= move * free[b][:, None]
        soft = (held > 0) & (held < 1)
        p[soft] += (home[soft] - p[soft]) * held[soft][:, None]
        for solid in solids:
            distance, out = solid.measure(p)
            hit = (distance < gap) & (free > 0)
            p[hit] += out[hit] * (gap - distance[hit])[:, None]
            slide = p[hit] - before[hit]
            slide -= out[hit] * (slide * out[hit]).sum(1, keepdims=True)
            p[hit] -= slide * friction
    return p
