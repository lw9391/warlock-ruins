"""Shapes for cut stone, as distance fields: flat faces that meet in sharp edges. Places are written
(side, forward, up) in metres, the guardian's left being the positive side. The softer tools are
those of the sculpted warlock (../heroes/own/shape.py) and of the jaguar (../beast)."""

import os
import sys

FOLDER = os.path.dirname(os.path.abspath(__file__))
for _other in ("../heroes/own", "../beast"):
    sys.path.append(os.path.join(FOLDER, _other))

import numpy as np
from shape import along, box, bump, cut, gradient, join, mesh_of, noise, smoothstep  # noqa: F401


def unit(way):
    way = np.asarray(way, float)
    return way / np.linalg.norm(way)


def faces(p, *rows):
    """What lies behind every one of some planes. A plane: the way it looks, and how far out it is,
    measured along a way of any length."""
    distance = np.full(len(p), -np.inf)
    for way, out in rows:
        size = np.linalg.norm(way)
        distance = np.maximum(distance, (p @ np.asarray(way, float) - out) / size)
    return distance


def both(p):
    """The same point on the left half."""
    return np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], -1)


def block(p, centre, half, turn=0.0, chamfer=0.03):
    """A box with its edges cut off, turned about the upright axis."""
    q = p - np.asarray(centre, float)
    c, s = np.cos(turn), np.sin(turn)
    q = np.abs(np.stack([q[:, 0] * c + q[:, 1] * s, q[:, 1] * c - q[:, 0] * s, q[:, 2]], -1)) - np.asarray(half, float)
    x, y, z = q.T
    corner = np.maximum(np.maximum(x + y, y + z), x + z)
    return np.maximum(q.max(1), (corner + chamfer) / np.sqrt(2))


def beam(p, a, b, thick_a, thick_b, up=(0, 0, 1)):
    """A bar with a square section that stands on its edge."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    way = unit(b - a)
    first = unit(np.cross(way, up))
    second = np.cross(first, way)
    t, _ = along(p, a, b)
    away = p - a - t[:, None] * (b - a)
    thick = thick_a + (thick_b - thick_a) * t
    side = (np.abs(away @ first) + np.abs(away @ second) - thick) / np.sqrt(2)
    return np.maximum(side, np.abs(away @ way) - 0.01)


def spike(p, base, tip, wide, thick, faces_to=(0, 1, 0)):
    """A flat pyramid with four sides, a ridge in front and behind."""
    base, tip = np.asarray(base, float), np.asarray(tip, float)
    way = tip - base
    length = np.linalg.norm(way)
    way = way / length
    front = np.asarray(faces_to, float)
    front = unit(front - way * (front @ way))
    side = np.cross(way, front)
    q = p - base
    t = q @ way
    slope = np.abs(q @ side) / wide + np.abs(q @ front) / thick + np.maximum(t, 0) / length - 1
    slope = slope / np.sqrt(1 / wide**2 + 1 / thick**2 + 1 / length**2)
    return np.maximum(slope, -t - 0.12)


def outline(flat, corners):
    """Signed distance from points in a plane to a polygon, negative inside."""
    corners = np.asarray(corners, float)
    nearest = np.full(len(flat), np.inf)
    inside = np.zeros(len(flat), bool)
    x, y = flat.T
    for a, b in zip(corners, np.roll(corners, -1, 0)):
        nearest = np.minimum(nearest, along(flat, a, b)[1])
        crosses = (a[1] > y) != (b[1] > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            inside ^= crosses & (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])
    return np.where(inside, -nearest, nearest)


def line(flat, points):
    """Distance from points in a plane to a line with corners."""
    nearest = np.full(len(flat), 9.0)
    for a, b in zip(points, points[1:]):
        nearest = np.minimum(nearest, along(flat, np.array(a, float), np.array(b, float))[1])
    return nearest


def worn(distance, p, amount=0.010, size=0.22):
    """Dents and chipped edges, too large for the pictures."""
    dents = noise(p, size, 3)
    chips = np.maximum(noise(p + 7.7, size * 0.45, 2) - 0.45, 0)
    return distance + amount * dents + 2.4 * amount * chips
