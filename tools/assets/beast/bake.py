"""Paints the two pictures. Every pixel is measured where it lies on the body, from the same
distance fields that the body was moulded with, so there is no second, detailed mesh."""

import numpy as np
from scipy import ndimage

import anatomy
import bone
import coat
import mask
from fields import along, gradient, smoothstep

SIZE = 1024
SPREAD = 12                         # pixels that colours run over the edge of their patch
RELIEF_STEP = 0.0011
SHADE = 0.75                        # how much of the shade in corners is painted in
SHADE_TINT = np.array([0.95, 0.96, 1.10])

FUR, BONE, INSIDE, EYE, JAW, TOOTH = range(6)


def pixels_of(uv):
    """For every pixel the face that covers it, or -1, and its three shares. `uv`: faces x 3 x 2."""
    face = np.full((SIZE, SIZE), -1)
    shares = np.zeros((SIZE, SIZE, 3))
    for number, corners in enumerate(uv * SIZE - 0.5):
        low = np.maximum(np.floor(corners.min(0)).astype(int), 0)
        high = np.minimum(np.ceil(corners.max(0)).astype(int) + 1, SIZE)
        x, y = np.meshgrid(np.arange(low[0], high[0]), np.arange(low[1], high[1]))
        (ax, ay), (bx, by), (cx, cy) = corners
        area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(area) < 1e-9:
            continue
        a = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / area
        b = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / area
        inside = (a >= -1e-6) & (b >= -1e-6) & (a + b <= 1 + 1e-6)
        face[y[inside], x[inside]] = number
        shares[y[inside], x[inside]] = np.stack([a, b, 1 - a - b], -1)[inside]
    return face, shares


def unit(vectors):
    return vectors / np.maximum(np.linalg.norm(vectors, axis=-1, keepdims=True), 1e-9)


def two_ways(normal):
    """Two directions along the surface at right angles."""
    other = np.where(np.abs(normal[:, 2:]) < 0.9, [[0, 0, 1.0]], [[1.0, 0, 0]])
    first = unit(np.cross(other, normal))
    return first, np.cross(normal, first)


def bumped(p, normal, height):
    """The normal of a surface that is raised by `height`."""
    first, second = two_ways(normal)
    slopes = [(height(p + way * RELIEF_STEP) - height(p - way * RELIEF_STEP)) / (2 * RELIEF_STEP) for way in (first, second)]
    return unit(normal - first * slopes[0][:, None] - second * slopes[1][:, None])


def in_corners(p, normal):
    """How little sky a point of the skin sees, 0 to 1."""
    total, weight = 0, 0
    for reach in (0.012, 0.03, 0.07, 0.14):
        total = total + np.clip(reach - anatomy.jaguar(p + normal * reach), 0, reach) / reach
        weight += 1
    return np.clip(total / weight * 1.25, 0, 1)


def edges_of_plates(front):
    """The creases of the mask: start, end, and the mean normal of the two plates."""
    normals = unit(np.cross(front[:, 1] - front[:, 0], front[:, 2] - front[:, 0]))
    seen = {}
    for plate, normal in zip(front, normals):
        for a, b in zip(plate, np.roll(plate, -1, 0)):
            key = tuple(sorted((tuple(np.round(a, 5)), tuple(np.round(b, 5)))))
            seen.setdefault(key, []).append(normal)
    for (a, b), sides in seen.items():
        if len(sides) == 1 or sides[0] @ sides[1] < 0.985:
            yield np.array(a), np.array(b), unit(sum(sides))


def bake(corners, normals, uv, kinds):
    """`corners`, `normals`: faces x 3 x 3, in Blender's axes. Returns colour and normal picture,
    lowest row first."""
    face, shares = pixels_of(uv)
    filled = face >= 0
    number, share = face[filled], shares[filled]
    place = np.einsum("nk,nkj->nj", share, corners[number])
    game = unit(np.einsum("nk,nkj->nj", share, normals[number]))
    colour, normal = np.zeros((len(place), 3)), game.copy()
    kind = kinds[number]

    chosen = kind == FUR
    p = place[chosen]
    for _ in range(3):
        p = p - gradient(anatomy.jaguar, p) * anatomy.jaguar(p)[:, None]
    skin = gradient(anatomy.jaguar, p, 0.0015)
    pick = np.random.default_rng(3).permutation(len(p))[:60_000]
    colour[chosen], height = coat.coat(p, skin, p[pick], skin[pick])
    normal[chosen] = bumped(p, skin, height)
    # The mask keeps the light from the face behind it.
    behind = smoothstep(0.71, 0.80, -p[:, 1]) * smoothstep(0.10, 0.0, np.abs(p[:, 0]) - 0.06)
    shade = np.maximum(in_corners(p, skin), 0.55 * behind)
    colour[chosen] *= (1 - SHADE * shade)[:, None] ** (1 / SHADE_TINT)

    front = np.stack([mask.plates()[0][..., 0], -mask.plates()[0][..., 1], mask.plates()[0][..., 2]], -1)
    chosen = kind == BONE
    p = place[chosen]
    edge, bevel = np.full(len(p), 1.0), normal[chosen]
    for a, b, mean in edges_of_plates(front):
        distance = along(p, a, b)[1]
        nearer = distance < edge
        edge = np.minimum(edge, distance)
        bevel = np.where(nearer[:, None], unit(game[chosen] + mean * smoothstep(bone.BEVEL, 0, distance)[:, None]), bevel)
    colour[chosen], height = bone.bone(p, edge)
    normal[chosen] = bumped(p, bevel, height)

    chosen = kind == INSIDE
    colour[chosen] = bone.bone(place[chosen], np.ones(chosen.sum()))[0] * [0.50, 0.47, 0.44]
    colour[kind == EYE] = bone.DARK
    chosen = kind == JAW
    p = place[chosen]
    jaw = lambda q: mask.jaw(np.stack([q[:, 0], -q[:, 1], q[:, 2]], -1))
    skin = gradient(jaw, p, 0.0015)
    way = coat.flow(p, skin)
    hair = coat.strands(p, way)
    fur = coat.FUR * (0.75 + 0.18 * hair)[:, None]
    colour[chosen] = coat.mix(fur, bone.MOUTH * 0.7, smoothstep(0.2, 0.6, skin[:, 2]))
    normal[chosen] = bumped(p, skin, lambda q: coat.FUR_HEIGHT * coat.strands(q, way))
    chosen = kind == TOOTH
    colour[chosen] = bone.BONE * 0.92

    relief = in_picture(corners, uv, number, game, normal)
    colours = np.zeros((SIZE, SIZE, 3))
    reliefs = np.tile([0.5, 0.5, 1.0], (SIZE, SIZE, 1))
    colours[filled], reliefs[filled] = np.clip(colour, 0, 1), relief
    distance, nearest = ndimage.distance_transform_edt(~filled, return_indices=True)
    run = (distance > 0) & (distance <= SPREAD)
    for picture in (colours, reliefs):
        picture[run] = picture[nearest[0][run], nearest[1][run]]
    colours[distance > SPREAD] = coat.FUR
    return colours, reliefs


def in_picture(corners, uv, number, game, normal):
    """The wanted normals as a normal picture holds them. The game's shader works out from the
    picture's own run over a triangle what left and up mean; this is the same sum backwards."""
    first, second = corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]
    s, t = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    area = s[:, 0] * t[:, 1] - s[:, 1] * t[:, 0]
    area = np.where(np.abs(area) < 1e-12, 1e-12, area)
    right = (first * t[:, 1:] - second * s[:, 1:]) / area[:, None]
    above = (second * s[:, :1] - first * t[:, :1]) / area[:, None]
    # Laid onto the smooth surface, then scaled alike.
    flat = lambda way: way[number] - game * (way[number] * game).sum(-1, keepdims=True)
    right, above = flat(right), flat(above)
    # Three.js builds its two directions from slopes: at right angles to the other one's direction.
    a, b = np.cross(above, game), np.cross(game, right)
    turn = np.sign((np.cross(right, above) * game).sum(-1, keepdims=True))
    a, b = a * turn, b * turn
    size = np.maximum(np.linalg.norm(a, axis=-1), np.linalg.norm(b, axis=-1))[:, None]
    a, b = a / np.maximum(size, 1e-12), b / np.maximum(size, 1e-12)
    aa, bb, ab = (a * a).sum(-1), (b * b).sum(-1), (a * b).sum(-1)
    na, nb = (normal * a).sum(-1), (normal * b).sum(-1)
    whole = np.maximum(aa * bb - ab * ab, 1e-9)
    x, y = (na * bb - nb * ab) / whole, (nb * aa - na * ab) / whole
    z = np.maximum((normal * game).sum(-1), 0.2)
    return unit(np.stack([x, y, z], -1)) * 0.5 + 0.5
