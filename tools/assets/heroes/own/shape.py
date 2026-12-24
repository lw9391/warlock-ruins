"""Moulding with distance fields: a shape is a function that gives, for points in space, the
distance to its surface, negative inside. Metres, Z up, facing -Y."""

import json
import os

import numpy as np
from scipy import ndimage
from skimage import measure

with open(os.path.join(os.path.dirname(__file__), "../skeleton.json"), encoding="utf8") as _file:
    _bones = json.load(_file)
HEAD = {bone["name"]: np.array(bone["head"]) for bone in _bones}
TAIL = {bone["name"]: np.array(bone["tail"]) for bone in _bones}


def unit(vector):
    return vector / np.linalg.norm(vector)


def smoothstep(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def join(a, b, k):
    """Union of two shapes with a soft seam about `k` wide."""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


def cut(a, b, k):
    """`a` without `b`, with a soft edge."""
    return -join(-a, b, k)


def along(p, a, b):
    """How far along the line from a to b each point lies, 0 to 1, and its distance from it."""
    line = b - a
    t = np.clip((p - a) @ line / (line @ line), 0, 1)
    return t, np.linalg.norm(p - a - t[..., None] * line, axis=-1)


def capsule(p, a, b, ra, rb):
    t, distance = along(p, np.asarray(a, float), np.asarray(b, float))
    return distance - (ra + (rb - ra) * t)


def flat_capsule(p, a, b, ra, rb, axis, squash):
    """A capsule made thinner (squash > 1) along `axis`."""
    axis = unit(np.asarray(axis, float))
    a, b = np.asarray(a, float), np.asarray(b, float)
    line = b - a
    t = np.clip((p - a) @ line / (line @ line), 0, 1)
    offset = p - a - t[..., None] * line
    offset = offset + ((offset @ axis) * (squash - 1))[..., None] * axis
    return (np.linalg.norm(offset, axis=-1) - (ra + (rb - ra) * t)) / max(1.0, squash**0.5)


def ellipsoid(p, centre, radii, axes=None):
    """`axes`: three unit vectors as rows, for a turned one."""
    q = p - np.asarray(centre, float)
    if axes is not None:
        q = q @ np.asarray(axes).T
    radii = np.asarray(radii, float)
    k0 = np.linalg.norm(q / radii, axis=-1)
    k1 = np.linalg.norm(q / radii**2, axis=-1)
    return np.where(k1 > 1e-9, k0 * (k0 - 1) / np.maximum(k1, 1e-9), -radii.min())


def box(p, centre, half, axes=None, rounding=0.0):
    q = p - np.asarray(centre, float)
    if axes is not None:
        q = q @ np.asarray(axes).T
    q = np.abs(q) - (np.asarray(half, float) - rounding)
    outside = np.linalg.norm(np.maximum(q, 0), axis=-1)
    return outside + np.minimum(q.max(axis=-1), 0) - rounding


def bump(distance, width):
    """1 on a line, fading to 0 at about `width` from it."""
    return np.exp(-((distance / width) ** 2))


_noise_grid = np.random.default_rng(7).random((64, 64, 64)).astype(np.float32)


def noise(p, size, octaves=3):
    """Smooth random numbers, about -1 to 1, with patches `size` metres wide."""
    total, amplitude, weight = 0.0, 1.0, 0.0
    for octave in range(octaves):
        q = np.moveaxis(np.asarray(p) / size * 2**octave + 11.3 * octave, -1, 0)
        total = total + amplitude * ndimage.map_coordinates(
            _noise_grid, q, order=1 if octaves > 3 else 2, mode="grid-wrap")
        weight += amplitude
        amplitude *= 0.5
    return (total / weight - 0.5) * 3


def mesh_of(shape, low, high, step, coarse=5):
    """The surface of a shape inside a box, as vertices and triangles facing outwards. Fine points
    are measured only where a coarse grid says the surface is near."""
    low, high = np.asarray(low, float), np.asarray(high, float)
    counts = np.ceil((high - low) / (step * coarse)).astype(int) * coarse + 1
    ticks = [low[i] + np.arange(counts[i]) * step for i in range(3)]
    rough = np.stack(np.meshgrid(*[t[::coarse] for t in ticks], indexing="ij"), -1)
    rough_distance = shape(rough.reshape(-1, 3)).reshape(rough.shape[:3])
    near = np.abs(rough_distance) < step * coarse * 1.9
    near = ndimage.binary_dilation(near, np.ones((3, 3, 3)))
    index = [np.minimum((np.arange(n) + coarse // 2) // coarse, near.shape[i] - 1)
             for i, n in enumerate(counts)]
    field = rough_distance[np.ix_(*index)].astype(np.float32)
    mask = near[np.ix_(*index)]
    where = np.nonzero(mask)
    points = np.stack([ticks[i][where[i]] for i in range(3)], -1)
    values = np.empty(len(points), np.float32)
    for start in range(0, len(points), 400_000):
        values[start:start + 400_000] = shape(points[start:start + 400_000])
    field[where] = values
    vertices, faces, _, _ = measure.marching_cubes(field, 0.0, spacing=(step,) * 3)
    return vertices + low, faces


def gradient(shape, p, step=0.002):
    parts = [shape(p + step * axis) - shape(p - step * axis) for axis in np.eye(3)]
    vectors = np.stack(parts, -1)
    return vectors / np.maximum(np.linalg.norm(vectors, axis=-1, keepdims=True), 1e-9)


def push_out(p, shape, gap, rounds=6):
    """Moves points that are inside a shape, or nearer than `gap`, out of it."""
    p = p.copy()
    for _ in range(rounds):
        distance = shape(p)
        inside = distance < gap
        if not inside.any():
            break
        p[inside] += gradient(shape, p[inside]) * (gap - distance[inside])[:, None]
    return p


def normals_of(vertices, faces):
    corners = vertices[faces]
    across = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    normals = np.zeros_like(vertices)
    for i in range(3):
        np.add.at(normals, faces[:, i], across)
    return normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
