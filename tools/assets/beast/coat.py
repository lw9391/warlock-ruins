"""What covers the jaguar: short fur that lies along the body, faint broken rosettes, and places
where the fur is worn away down to basalt. Points are in Blender's axes."""

import numpy as np
from scipy.spatial import cKDTree

from fields import noise, smoothstep
from skeleton import HEAD


def hexcolour(text):
    return np.array([int(text[i:i + 2], 16) for i in (1, 3, 5)]) / 255


FUR = hexcolour("#3C3A46")          # basalt (ART_DIRECTION, section 1), and a little for the shade painted over it
BACK = hexcolour("#2F2D38")
BELLY = hexcolour("#494751")
SPOT = hexcolour("#15141B")
INSIDE_SPOT = hexcolour("#47434A")
STONE = hexcolour("#6A6772")
CRACK = hexcolour("#0E0D12")
DUST = hexcolour("#6E6455")

STRAND, STRAND_LENGTH = 0.0042, 0.030       # metres: how wide and how long a lock of fur is
FUR_HEIGHT = 0.0011
STONE_DEPTH = 0.0030


def mix(a, b, share):
    share = np.asarray(share)[..., None]
    return a * (1 - share) + b * share


def split(p):
    return p[:, 0], -p[:, 1], p[:, 2]


def flow(p, normal):
    """Which way the fur lies: to the tail along the body, downwards on the legs."""
    side, forward, up = split(p)
    leg = 1 - smoothstep(0.30, 0.52, up)
    leg = leg * (np.abs(side) > 0.05) * (forward > -0.72)
    behind = smoothstep(-0.66, -0.76, forward)
    way = np.stack([side * 0.4, 1 - 0.85 * leg - 0.3 * behind, -0.22 - 0.95 * leg - 0.8 * behind], -1)
    way = way - normal * (way * normal).sum(-1, keepdims=True)
    return way / np.maximum(np.linalg.norm(way, axis=-1, keepdims=True), 1e-6)


def strands(p, way):
    """Hairs: random grains smeared along the way they lie. About -1 to 1."""
    total = 0
    for step in np.linspace(-0.5, 0.5, 9):
        total = total + noise(p + way * step * STRAND_LENGTH, STRAND, octaves=1)
    return np.clip(total / 9 * 2.6, -1.5, 1.5)


def worn(p):
    """1 where stone shows: the points of shoulders, hips, elbows and heels, and a few flakes."""
    q = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], -1)
    near = np.full(len(p), -1.0)
    for name, reach in (("upperarm_l", 0.075), ("forearm_l", 0.055), ("foot_l", 0.050), ("shin_l", 0.045)):
        near = np.maximum(near, 1 - np.linalg.norm(q - HEAD[name], axis=-1) / (reach * 1.7))
    for at, reach in (((0.095, 0.545, 0.700), 0.075), ((0.080, -0.320, 0.735), 0.070), ((0.0, 0.10, 0.700), 0.10),
                      ((0.140, -0.10, 0.52), 0.05), ((0.0, 0.52, 0.725), 0.06)):
        near = np.maximum(near, 1 - np.linalg.norm(q - np.array(at), axis=-1) / (reach * 1.5))
    # Chipped edges, and not the same on both sides.
    ragged = noise(p, 0.050, 3) * 0.55 + noise(p + 7, 0.017, 2) * 0.20
    return smoothstep(0.30, 0.36, near + ragged - 0.12)


def cracks(p):
    """Thin dark lines in the stone, where two neighbouring lumps meet."""
    rng = np.random.default_rng(11)
    seeds = rng.uniform((-0.25, -0.6, 0), (0.25, 0.9, 0.8), (5200, 3))
    warped = p + 0.010 * np.stack([noise(p + 3 * i, 0.04, 2) for i in range(3)], -1)
    distance = cKDTree(seeds).query(warped, k=2, workers=-1)[0]
    return 1 - smoothstep(0.0008, 0.0026, distance[:, 1] - distance[:, 0])


def ring_size(p):
    side, forward, up = split(p)
    flank = smoothstep(-0.75, -0.35, forward) * (1 - smoothstep(0.35, 0.62, forward)) * smoothstep(0.36, 0.50, up)
    return 0.019 + 0.027 * flank


def rosettes(p, skin, normals):
    """Two pictures from 0 to 1: dark marks, and the lighter ground inside of them. No mark closes
    into a circle, because a complete one means a secret (ART_DIRECTION, section 2)."""
    rng = np.random.default_rng(23)
    order = rng.permutation(len(skin))
    sizes = ring_size(skin)
    tree = cKDTree(skin)
    free = np.ones(len(skin), bool)
    chosen = []
    for i in order:
        if free[i]:
            chosen.append(i)
            free[tree.query_ball_point(skin[i], sizes[i] * rng.uniform(2.05, 2.45))] = False
    centres, sizes, out = skin[chosen], sizes[chosen], normals[chosen]
    wobble = np.stack([noise(p + 5 * i, 0.030, 2) for i in range(3)], -1) * 0.0045
    distance, near = cKDTree(centres).query(p + wobble, k=1, workers=-1)
    size, axis = sizes[near], out[near]
    away = p + wobble - centres[near]
    along = np.stack([np.zeros(len(p)), np.ones(len(p)), np.full(len(p), -0.2)], -1)
    along = along - axis * (along * axis).sum(-1, keepdims=True)
    along /= np.maximum(np.linalg.norm(along, axis=-1, keepdims=True), 1e-6)
    across = np.cross(axis, along)
    x, y = (away * along).sum(-1) / (size * 1.12), (away * across).sum(-1) / size
    radius, angle = np.hypot(x, y), np.arctan2(y, x)
    phase = rng.uniform(0, 2 * np.pi, len(centres))[near]
    petals = rng.integers(3, 6, len(centres))[near]
    # Between the petals of a ring the coat always shows.
    gap = np.cos(petals * (angle - phase)) + 0.35 * np.sin(angle + phase * 5)
    edge = 0.78 + 0.10 * np.sin(2 * angle + phase * 3)
    thick = 0.21 * smoothstep(-1.10, 0.10, gap)
    big = smoothstep(0.023, 0.031, size)
    ring = smoothstep(0.10, -0.06, np.abs(radius - edge) - thick) * smoothstep(-1.00, -0.78, gap)
    solid = smoothstep(0.12, -0.10, radius - 0.62 * (1 + 0.25 * np.sin(2 * angle + phase)))
    dot = smoothstep(0.10, -0.08, radius - 0.15) * (np.sin(phase * 9) > 0.2)
    inside = smoothstep(0.1, -0.1, radius - edge) * big
    return np.clip(solid * (1 - big) + np.maximum(ring, dot) * big, 0, 1), inside


def coat(p, normal, skin, skin_normals):
    """Colour at each point, and the height of its fur and stone as a function."""
    side, forward, up = split(p)
    way = flow(p, normal)
    hair = strands(p, way)
    bare = worn(p)
    low = noise(p, 0.16, 3)

    colour = mix(FUR, BACK, smoothstep(0.58, 0.72, up + 0.03 * low) * 0.75)
    below = smoothstep(-0.1, -0.8, normal[:, 2]) * smoothstep(0.24, 0.34, up)
    colour = mix(colour, BELLY, np.clip(below + 0.35 * smoothstep(0.50, 0.36, up) * smoothstep(0.26, 0.32, up), 0, 1) * 0.8)
    colour = colour * (1 + 0.10 * low)[:, None]
    marks, inside = rosettes(p, skin, skin_normals)
    ragged = np.clip(marks + 0.22 * hair * (marks > 0.02) * (marks < 0.98), 0, 1)
    colour = mix(colour, INSIDE_SPOT, inside * 0.70)
    colour = mix(colour, SPOT, ragged * 0.80)
    # The muzzle and the paws darken, the tail ends in black bands that never close.
    colour = mix(colour, SPOT, smoothstep(0.80, 0.92, forward) * 0.8)
    tail = smoothstep(-0.95, -1.02, forward)
    bands = smoothstep(0.1, 0.5, np.sin(forward * 2 * np.pi / 0.075)) * smoothstep(-0.55, -0.1, normal[:, 2])
    colour = mix(colour, SPOT, np.maximum(tail * bands, smoothstep(-1.17, -1.20, forward)) * 0.85)
    colour = colour * (1 + 0.20 * hair)[:, None]

    rock = STONE * (0.80 + 0.20 * noise(p, 0.012, 3) + 0.16 * noise(p, 0.05, 2))[:, None]
    rock = mix(rock, CRACK, cracks(p) * 0.85)
    colour = mix(colour, rock, bare)
    rim = bare * (1 - bare) * 4
    colour = colour * (1 - 0.45 * rim)[:, None]
    dirt = smoothstep(0.16, 0.01, up + 0.03 * noise(p, 0.05, 3)) * 0.50
    colour = mix(colour, DUST * (1 + 0.15 * hair)[:, None], dirt * (0.7 + 0.3 * smoothstep(-0.5, 0.5, hair)))

    def height(q):
        stone = worn(q)
        relief = FUR_HEIGHT * strands(q, way) * (1 - stone)
        rough = 0.0007 * noise(q, 0.010, 2) - 0.0016 * cracks(q)
        return relief + stone * (rough - STONE_DEPTH)

    return np.clip(colour, 0, 1), height
