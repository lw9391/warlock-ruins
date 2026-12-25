"""Stones as convex bodies: a list of planes, of which the chips and worn edges are planes too. What
is left between them are flat, sharp facets, as in knapped obsidian. Blender's axes."""

import numpy as np
from scipy.spatial import ConvexHull, HalfspaceIntersection

SMALLEST = 0.00012                  # square metres: facets below this are left out
SAME = 1e-6


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def turned(pitch=0.0, yaw=0.0, roll=0.0):
    """Rows are the stone's own axes: its left, its back and its top. It leans ahead by `pitch`,
    turns to its left by `yaw`, and leans over to its left by `roll`."""
    cos, sin = np.cos, np.sin
    x = np.array([[1, 0, 0], [0, cos(pitch), -sin(pitch)], [0, sin(pitch), cos(pitch)]])
    y = np.array([[cos(roll), 0, sin(roll)], [0, 1, 0], [-sin(roll), 0, cos(roll)]])
    z = np.array([[cos(yaw), -sin(yaw), 0], [sin(yaw), cos(yaw), 0], [0, 0, 1]])
    return (z @ x @ y).T


class Stone:
    """`planes`: rows of (normal, distance from the origin), the most important first."""

    def __init__(self, bone, kind, centre, axes, planes, carved=None, finer=1.0):
        self.bone, self.kind, self.centre, self.axes = bone, kind, np.asarray(centre, float), axes
        self.carved, self.finer = carved, finer
        self.planes, self.facets = _cleaned(np.asarray(planes, float), self.centre)

    def depth(self, p):
        """How far outside each point lies; negative inside."""
        return (p @ self.planes[:, :3].T - self.planes[:, 3]).max(-1)

    def local(self, p):
        """Metres from the stone's middle to its left, its back and its top."""
        return (p - self.centre) @ self.axes.T


def _facets(planes, inside):
    """The corners of each plane's facet, anticlockwise as seen from outside, or None."""
    corners = HalfspaceIntersection(np.append(planes[:, :3], -planes[:, 3:], 1), inside).intersections
    corners = corners[np.isfinite(corners).all(1)]
    _, first = np.unique(np.round(corners, 6), axis=0, return_index=True)
    corners = corners[first]
    rows = []
    for normal, distance in zip(planes[:, :3], planes[:, 3]):
        ring = corners[np.abs(corners @ normal - distance) < 2 * SAME]
        if len(ring) < 3:
            rows.append(None)
            continue
        right = unit(np.cross(normal, [0.123, 0.456, 0.789]))
        above = np.cross(normal, right)
        away = ring - ring.mean(0)
        rows.append(ring[np.argsort(np.arctan2(away @ above, away @ right))])
    return rows


def area(ring):
    return np.linalg.norm(np.cross(ring[1:-1] - ring[0], ring[2:] - ring[0]).sum(0)) / 2


def _cleaned(planes, inside):
    for _ in range(12):
        rings = _facets(planes, inside)
        keep = np.array([ring is not None and area(ring) > SMALLEST for ring in rings])
        if keep.all():
            break
        # The facets that cut the least go first, a few at a time, so that no gap opens.
        planes = planes[keep]
    return planes, [ring for ring in _facets(planes, inside)]


def hull_planes(points):
    """The planes around some points, each once."""
    rows = ConvexHull(points).equations
    planes = np.append(rows[:, :3], -rows[:, 3:], 1)
    _, first = np.unique(np.round(planes, 5), axis=0, return_index=True)
    return planes[np.sort(first)]


def chipped(planes, inside, rng, *, detail=1.0, bevel=0.014, chips=6, chip=0.03, knap=0.15, still=()):
    """Wears a stone down. `bevel`: metres cut from its edges; `chips`: how many corners are knocked
    off, `chip` deep; `knap`: radians by which pieces of its large faces are struck off askew;
    `still`: faces, given by their normal, that stay flat for a carving."""
    rings = _facets(planes, inside)
    whole = [i for i, ring in enumerate(rings) if ring is not None]
    cuts = []                       # (how much is lost without it, plane)

    def cut(normal, through, weight):
        normal = unit(normal)
        # Never so deep that little of the stone is left.
        if normal @ (through - inside) < 0.004:
            return
        cuts.append((weight * rng.uniform(0.7, 1.3), np.append(normal, normal @ through)))

    for i in whole:
        ring, normal = rings[i], planes[i, :3]
        flat = any(normal @ unit(way) > 0.97 for way in still)
        size = area(ring)
        if knap and not flat:
            middle = ring.mean(0)
            for _ in range(int(np.clip(round(size / 0.035 + 0.6), 0, 4))):
                corner = ring[rng.integers(len(ring))] * 0.6 + ring[rng.integers(len(ring))] * 0.4
                way = corner - middle
                angle = knap * rng.uniform(0.5, 1.5)
                cut(normal + unit(way) * np.tan(angle), middle + way * rng.uniform(0.05, 0.5), 4 + size * 60)
    for n, i in enumerate(whole):
        for j in whole[n + 1:]:
            shared = [a for a in rings[i] if np.linalg.norm(rings[j] - a, axis=1).min() < 1e-5]
            if len(shared) < 2:
                continue
            a, b = shared[0], shared[1]
            long = np.linalg.norm(b - a)
            first, second = planes[i, :3], planes[j, :3]
            if first @ second > 0.92:
                continue
            for part in range(2 if long > 0.45 else 1):
                share = rng.uniform(0.35, 0.65)
                normal = unit(first * share + second * (1 - share)) + unit(b - a) * rng.uniform(-0.05, 0.05)
                normal = unit(normal)
                at = a + (b - a) * (rng.uniform(0.2, 0.8) if part else 0.5)
                cut(normal, at - normal * bevel * rng.uniform(0.45, 1.35), 1 + long * 6 - part)
    corners = np.concatenate([rings[i] for i in whole])
    for _ in range(chips):
        at = corners[rng.integers(len(corners))]
        other = corners[rng.integers(len(corners))]
        if np.linalg.norm(other - at) < 0.5 and rng.random() < 0.5:
            at = at * 0.75 + other * 0.25
        way = unit(at - inside) + rng.normal(0, 0.28, 3)
        deep = chip * rng.uniform(0.4, 1.5)
        cut(way, at - unit(way) * deep, 1.2 + deep * 60)
    cuts.sort(key=lambda row: -row[0])
    kept = cuts[: int(round(len(cuts) * detail))]
    return np.concatenate([planes, np.array([plane for _, plane in kept]).reshape(-1, 4)])
