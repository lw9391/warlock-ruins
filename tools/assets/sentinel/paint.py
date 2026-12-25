"""What the stones look like at a point: basalt, black volcanic glass, carvings, the core. Lengths in
metres, places in Blender's axes, colours as sRGB from 0 to 1."""

import numpy as np
from scipy.spatial import cKDTree

import face
from fields import along, bump, noise, smoothstep
from joints import JOINT


def hexcolour(text):
    return np.array([int(text[i:i + 2], 16) for i in (1, 3, 5)]) / 255


BASALT = hexcolour("#5B5966")       # ART_DIRECTION's basalt, and a little for the shade painted over it
BASALT_LIGHT, BASALT_DARK = hexcolour("#84828E"), hexcolour("#3D3B47")
GLASS, GLASS_SHEEN = hexcolour("#282734"), hexcolour("#8E93AD")
WORN = hexcolour("#C2BFC6")
GROOVE = hexcolour("#17161D")
DUST = hexcolour("#9A8869")         # of the limestone around it
MOSS = hexcolour("#454B36")         # dull on purpose, or it would look like a reward
BONE, OLD_BONE, BONE_GROOVE = hexcolour("#E8DCC0"), hexcolour("#A8926C"), hexcolour("#3A2F25")
PALE = hexcolour("#F2E9D2")
CORE_CRACK = hexcolour("#4A4034")
EYE = hexcolour("#0D0C11")
HEART = JOINT["core"] + np.array([0, 0.12, 0])

BAND = {"most": 0.115, "share": 0.95, "depth": 0.0075}      # height of a carved band
RIPPLE = {"wave": 0.020, "depth": 0.0011}                   # waves in struck glass


def mix(a, b, share):
    return a * (1 - np.asarray(share)[..., None]) + b * np.asarray(share)[..., None]


# One piece of the band: an angular hook, then three steps up to the next one.
_PIECE = 1.62
_LINES = [((0, 0), (0, 1)), ((0, 1), (0.86, 1)), ((0.86, 1), (0.86, 0.30)), ((0.86, 0.30), (0.33, 0.30)), ((0.33, 0.30), (0.33, 0.66)),
          ((0.33, 0.66), (0.55, 0.66)), ((0, 0), (1.12, 0)), ((1.12, 0), (1.12, 0.34)), ((1.12, 0.34), (1.30, 0.34)),
          ((1.30, 0.34), (1.30, 0.68)), ((1.30, 0.68), (1.46, 0.68)), ((1.46, 0.68), (1.46, 1)), ((1.46, 1), (1.62, 1))]


def fret(across, up):
    """How near a point is to the lines of a band whose height is 1. Corners stay square."""
    x = np.mod(across, _PIECE)
    near = np.full(len(x), 9.0)
    for (ax, ay), (bx, by) in _LINES:
        beside = np.maximum(np.maximum(min(ax, bx) - x, x - max(ax, bx)), 0)
        above = np.maximum(np.maximum(min(ay, by) - up, up - max(ay, by)), 0)
        near = np.minimum(near, np.maximum(beside, above))
    return near


def carving(stone, p):
    """From 0 to 1: how deep the carved bands of a stone are at a point on its sides."""
    if stone.carved is None:
        return np.zeros(len(p))
    q = stone.local(p)
    corners = np.concatenate([stone.local(ring) for ring in stone.facets])
    low, high = corners.min(0), corners.max(0)
    size = high - low
    tall = min(BAND["most"], size[2] * (0.42 if stone.carved == "band" else 0.16))
    sideways = np.abs(q[:, 0] / size[0]) > np.abs(q[:, 1] / size[1])            # which side it lies on
    across = np.where(sideways, q[:, 1], q[:, 0])
    reach = np.where(sideways, size[1], size[0]) * 0.40
    middles = {"band": [0.50], "border": [0.86, 0.14]}[stone.carved]
    deep = np.zeros(len(p))
    for middle in middles:
        up = (q[:, 2] - (low[2] + size[2] * middle)) / tall + 0.5
        line = 1 - smoothstep(0.060, 0.105, fret(across / tall, up))
        rim = 1 - smoothstep(0.045, 0.085, np.minimum(np.abs(up + 0.24), np.abs(up - 1.24)))
        line = line * (up > -0.12) * (up < 1.12)
        deep = np.maximum(deep, np.maximum(line, rim) * smoothstep(reach + 0.006, reach, np.abs(across)))
    # Here and there it has worn away.
    return deep * smoothstep(-0.75, -0.35, noise(p, 0.10, 3))


_seeds = np.random.default_rng(5).uniform((-1.2, -1.2, -0.1), (1.2, 0.6, 2.6), (420, 3))
_fine_seeds = np.random.default_rng(6).uniform((-1.2, -1.2, -0.1), (1.2, 0.6, 2.6), (9000, 3))
_tree, _fine_tree = cKDTree(_seeds), cKDTree(_fine_seeds)


def _between(tree, p, wobble, size, share=1.0):
    """Metres to where two neighbouring lumps of stone meet. Only a `share` of all pairs have a seam
    between them, so that no seam closes into a ring."""
    warped = p + wobble * np.stack([noise(p + 3 * i, size, 3) for i in range(3)], -1)
    distance, lump = tree.query(warped, k=2, workers=-1)
    low, high = lump.min(1), lump.max(1)
    apart = np.mod(np.sin(low * 12.9898 + high * 78.233) * 43758.5453, 1) > share
    return distance[:, 1] - distance[:, 0] + apart


def cracks(p):
    return 1 - smoothstep(0.0010, 0.0040, _between(_fine_tree, p, 0.02, 0.06, 0.6))


def veins(p):
    """Seams of the core's pale stone in the dark one, wide beside the core and thin far from it."""
    far = np.linalg.norm(p - HEART, axis=1)
    wide = 0.0080 + 0.0070 * smoothstep(0.8, 0.3, far)
    return 1 - smoothstep(wide * 0.4, wide, _between(_tree, p, 0.05, 0.12, 0.62))


def rock(stone, p, normal, edge, tone, glass):
    """Colour and height of basalt, or of black glass. `edge`: metres to the nearest edge of the
    facet, and `tone` from 0 to 1 differs from facet to facet, as light does on glass."""
    ragged = noise(p, 0.035, 3)
    rough = noise(p, 0.11, 3)
    grain = noise(p, 0.012, 2)
    worn = bump(edge, 0.0100 + 0.0055 * np.clip(ragged, -1, 1)) * np.clip(0.80 + 0.55 * ragged, 0.15, 1)
    waves, struck = _ripples(p, normal, tone)
    if glass:
        colour = mix(GLASS, GLASS_SHEEN, np.clip(0.10 + 0.55 * tone**2 + 0.25 * waves * struck + 0.10 * rough, 0, 1))
        colour = mix(colour, WORN * 1.08, worn * 0.80)
    else:
        colour = mix(BASALT, BASALT_LIGHT, np.clip(1.05 * tone + 0.30 * rough - 0.2, 0, 1))
        colour = mix(colour, BASALT_DARK, np.clip(0.55 - 1.4 * tone - 0.30 * rough, 0, 0.8))
        colour = colour * (1 + 0.13 * grain)[:, None]
        pits = smoothstep(0.75, 1.05, noise(p, 0.016, 2))
        colour = mix(colour, BASALT_DARK * 0.7, pits * 0.7)
        colour = mix(colour, WORN, worn * 0.62)
    split = cracks(p) * (0.35 if glass else 0.75) * smoothstep(0.0, 0.5, rough + 0.2)
    colour = mix(colour, GROOVE, split)
    cut = carving(stone, p)
    colour = mix(colour, GROOVE, cut * 0.85)
    pale = veins(p)
    colour = mix(colour, PALE, pale * smoothstep(1.9, 0.7, np.linalg.norm(p - HEART, axis=1) + 0.25 * rough) * 0.95)
    # Years in the ruin: dust on what faces the sky, moss in a few places, earth on the feet.
    sky = smoothstep(0.45, 0.85, normal[:, 2])
    colour = mix(colour, DUST, sky * smoothstep(-0.5, 0.7, rough + 0.4 * grain) * 0.55)
    colour = mix(colour, MOSS * (1 + 0.25 * grain)[:, None], smoothstep(0.35, 0.9, noise(p + 9, 0.16, 4)) * smoothstep(0.1, 0.7, normal[:, 2]) * 0.65)
    colour = mix(colour, DUST * 0.75, smoothstep(0.30, 0.0, p[:, 2] + 0.06 * rough) * 0.45)

    def height(q):
        relief = -BAND["depth"] * carving(stone, q) - 0.002 * cracks(q)
        if glass:
            return relief + RIPPLE["depth"] * _ripples(q, normal, tone)[0] * struck
        return relief + 0.0013 * noise(q, 0.022, 3) + 0.0030 * noise(q, 0.09, 2) - 0.002 * smoothstep(0.75, 1.05, noise(q, 0.016, 2))

    return colour, height


def _ripples(p, normal, tone):
    """The bowed waves that a blow leaves in glass: parts of arcs around a point off the facet."""
    way = np.stack([np.cos(tone * 40), np.sin(tone * 40), np.sin(tone * 23)], -1)
    way = way - normal * (way * normal).sum(-1, keepdims=True)
    away = np.linalg.norm(p - (np.round(p / 0.30) * 0.30 + way * 0.32), axis=1)
    waves = np.sin(away / RIPPLE["wave"] * 2 * np.pi + 1.5 * noise(p, 0.08, 2))
    return waves, smoothstep(0.25, 0.65, tone)


def proud(stone, p, normal, edge, tone):
    """The raised lines of the shield: the same basalt, rubbed paler by hands and weather."""
    colour, height = rock(stone, p, normal, edge, tone, False)
    top = smoothstep(0.6, 0.95, np.abs(normal[:, 1]))
    return mix(colour, WORN, top * (0.62 + 0.18 * noise(p, 0.05, 3)).clip(0, 1)), height


def core(p, edge, tone):
    """Pale and cracked. It lights up by itself, so its cracks have to be dark."""
    split = 1 - smoothstep(0.0012, 0.0055, _between(_fine_tree, p * 1.35, 0.012, 0.04))
    colour = mix(PALE, OLD_BONE, np.clip(0.42 - 0.75 * tone + 0.30 * noise(p, 0.05, 3), 0, 0.75))
    colour = mix(colour, PALE * 1.04, bump(edge, 0.007) * 0.8)
    colour = mix(colour, CORE_CRACK, split * 0.92)
    return np.clip(colour, 0, 1), lambda q: 0.0012 * noise(q, 0.03, 3) - 0.004 * (1 - smoothstep(0.0012, 0.0055, _between(_fine_tree, q * 1.35, 0.012, 0.04)))


def _near(flat, lines):
    near = np.full(len(flat), 1.0)
    for line in lines:
        for a, b in zip(line, line[1:]):
            near = np.minimum(near, along(flat, np.array(a), np.array(b))[1])
    return near


def bone(p, edge):
    """The mask: old bone with stepped frets and a grin of teeth cut into it."""
    def cut(q):
        flat = np.stack([np.abs(q[:, 0]), q[:, 2]], -1) + 0.0012 * noise(q, 0.02, 2)[:, None]
        lines = 1 - smoothstep(0.0022, 0.0050, _near(flat, face.CARVED))
        return lines, 1 - smoothstep(0.0035, 0.0070, _near(flat, [face.MOUTH]))

    lines, mouth = cut(p)
    up = p[:, 2]
    stain = smoothstep(-0.3, 0.9, noise(p, 0.09, 4)) * 0.50
    stain = np.maximum(stain, 0.55 * smoothstep(0.44, 0.40, -p[:, 1]))
    stain = np.maximum(stain, 0.45 * smoothstep(1.76, 1.64, up))
    colour = mix(BONE, OLD_BONE, stain)
    colour = mix(colour, BONE * 1.05, bump(edge, 0.0065) * 0.8)
    colour = colour * (1 + 0.06 * noise(p, 0.03, 3))[:, None]
    split = 1 - smoothstep(0.0006, 0.0024, _between(_fine_tree, p * 0.8, 0.014, 0.05))
    colour = mix(colour, BONE_GROOVE, np.clip(split * 0.6 * smoothstep(0, 0.5, noise(p, 0.12, 2)), 0, 1))
    colour = mix(colour, BONE_GROOVE, lines * 0.85)
    colour = mix(colour, BONE_GROOVE * 0.5, mouth * 0.95)

    def height(q):
        lines, mouth = cut(q)
        return -0.0030 * lines - 0.006 * mouth + 0.0010 * noise(q, 0.03, 3)

    return np.clip(colour, 0, 1), height
