"""Colours and the finest relief of every part, worked out for each point of the detailed meshes.
Colours are sRGB from 0 to 1. Relief is in metres along the surface's normal."""

import numpy as np
from scipy import ndimage

import body
from shape import HEAD, bump, noise, smoothstep


def rgb(text):
    return np.array([int(text[i:i + 2], 16) for i in (1, 3, 5)]) / 255


ROBE, ROBE_FADED, ROBE_DEEP = rgb("#2B2F5A"), rgb("#53566F"), rgb("#1B1D3A")
TRIM, TRIM_DIRTY = rgb("#E8DCC0"), rgb("#A08F70")
DUST, MUD = rgb("#9A8869"), rgb("#4A3D30")
LINEN, LINEN_DIRTY = rgb("#BFB093"), rgb("#6E5F49")
LEATHER, LEATHER_WORN, LEATHER_DEEP = rgb("#46352A"), rgb("#75604A"), rgb("#241810")
METAL, METAL_DEEP = rgb("#A39670"), rgb("#4A4232")
SKIN, SKIN_DEEP, SKIN_PALE, NAIL = rgb("#A98B72"), rgb("#6F5444"), rgb("#BDA58C"), rgb("#B5A27C")

# One repeat of the woven border: a square spiral that steps up into the next one.
FRET = np.array([[int(x) for x in row] for row in (
    "111111100001",
    "100000100011",
    "101110100110",
    "101000101100",
    "101111111000",
)], float)
FRET_CELL = 0.0075


def mix(a, b, t):
    return a + (b - a) * np.asarray(t)[..., None]


def border(from_edge, lengthwise, repeats_in, width, edge):
    """A cream band `edge` metres from the hem. Gives where it is, and where its pattern is.
    `repeats_in`: length after which the pattern must close."""
    inside = smoothstep(edge - 0.001, edge + 0.001, from_edge)
    inside = inside * smoothstep(edge + width + 0.001, edge + width - 0.001, from_edge)
    rows, columns = FRET.shape
    count = max(1, round(repeats_in / (columns * FRET_CELL)))
    column = lengthwise / repeats_in * count * columns
    row = (1 - (from_edge - edge) / width) * (rows + 2) - 1
    pattern = ndimage.map_coordinates(np.pad(FRET, ((1, 1), (0, 0))),
                                      [np.clip(row + 0.5, 0, rows + 1), (column - 0.5) % columns],
                                      order=1, mode="grid-wrap")
    return inside, smoothstep(0.35, 0.65, pattern) * inside


def garment(p, normals, crest, from_edge, from_hem, lengthwise, repeats_in, width, edge=0.007, frayed=1.0):
    """Woven wool with a border. `crest`: about 1 on top of folds and -1 deep in them. The border
    follows the hem as it was cut (`from_hem`), the dirt and threads the torn edge (`from_edge`)."""
    band, pattern = border(from_hem, lengthwise, repeats_in, width, edge)
    blotch = noise(p, 0.16, 3)
    grain = noise(p, 0.012, 2)
    fine = noise(p, 0.004, 1)

    faded = 0.20 + 0.20 * smoothstep(0.1, 1.0, crest) + 0.10 * smoothstep(0.35, 1.0, normals[:, 2])
    faded = np.clip(faded + 0.20 * blotch + 0.12 * grain, 0, 0.85)
    cloth = mix(ROBE, ROBE_FADED, faded)
    cloth = mix(cloth, ROBE_DEEP, 0.75 * smoothstep(0.0, -1.0, crest))

    worn = np.clip(0.62 + 0.40 * blotch + 0.30 * grain - 0.25 * crest, 0, 1.15)
    cream = mix(TRIM, TRIM_DIRTY, worn)
    rubbed = smoothstep(0.15, 0.75, noise(p, 0.05, 3) + 0.4)
    cream = mix(cream, mix(ROBE, ROBE_DEEP, 0.3), pattern * (0.75 - 0.45 * rubbed))
    gone = smoothstep(0.55, 0.85, noise(p + 3.1, 0.07, 3))      # patches where the border has worn off
    colour = mix(cloth, cream, band * (0.92 - 0.75 * gone))
    outline = bump(from_hem - edge, 0.0016) + bump(from_hem - edge - width, 0.0016)
    colour *= 1 - 0.35 * np.clip(outline, 0, 1)[:, None]

    dust = smoothstep(0.52, 0.06, p[:, 2] + 0.10 * noise(p, 0.12, 3))
    colour = mix(colour, DUST, 0.42 * dust * (0.7 + 0.3 * grain))
    mud = smoothstep(0.20, 0.05, p[:, 2] + 0.07 * noise(p + 9, 0.06, 3))
    colour = mix(colour, MUD, 0.72 * mud)
    ragged = smoothstep(0.016, 0.0, from_edge + 0.006 * noise(p, 0.01, 2)) * frayed
    colour = mix(colour, mix(MUD, ROBE_DEEP, 0.5), 0.6 * ragged)
    stain = smoothstep(0.50, 0.62, noise(p + 5, 0.13, 3)) * 0.14
    colour = mix(colour, MUD * 0.8, stain * (1 - band * 0.5))
    colour *= (1 + 0.07 * fine)[:, None]

    relief = 0.0005 * grain + 0.0012 * noise(p * [1, 1, 0.6], 0.035, 3) + 0.0011 * band + 0.0005 * pattern
    relief += -0.0012 * np.clip(outline, 0, 1) + 0.0004 * fine
    return colour, relief


def stitched_patch(lengthwise, height, centre, size, turn):
    """A patch sewn on by hand: where it is, its edge, and its stitches."""
    u, v = lengthwise - centre[0], height - centre[1]
    u, v = u * np.cos(turn) - v * np.sin(turn), u * np.sin(turn) + v * np.cos(turn)
    to_edge = np.minimum(size[0] / 2 - np.abs(u), size[1] / 2 - np.abs(v))
    place = np.where(size[0] / 2 - np.abs(u) < size[1] / 2 - np.abs(v), v, u)
    stitches = bump(to_edge - 0.001, 0.0045) * smoothstep(0.1, 0.5, np.sin(place * 2 * np.pi / 0.014))
    return smoothstep(-0.001, 0.001, to_edge), bump(to_edge, 0.0025), stitches


def leather(p, normals, wear):
    grain = noise(p, 0.012, 3)
    colour = mix(LEATHER, LEATHER_DEEP, np.clip(0.35 + 0.4 * noise(p, 0.05, 3), 0, 1))
    return mix(colour, LEATHER_WORN, np.clip(wear + 0.15 * grain, 0, 0.85)) * (1 + 0.06 * grain)[:, None]


def boots(p, normals, crest):
    wear = 0.25 * smoothstep(0.2, 1.0, crest) + 0.10 * smoothstep(0.3, 1.0, normals[:, 2])
    colour = leather(p, normals, wear) * 0.72
    colour = mix(colour, LEATHER_DEEP, 0.7 * smoothstep(-0.1, -1.0, crest))
    height = p @ np.array([0.0, 0.28, 0.96])
    strap = smoothstep(0.0125, 0.0105, np.abs(height - 0.122 + 0.10 * p[:, 1])) * smoothstep(0.30, 0.25, p[:, 2])
    colour = mix(colour, LEATHER_DEEP * 1.25, 0.6 * strap)
    trousers = smoothstep(body.BOOT_TOP - 0.006, body.BOOT_TOP + 0.006, p[:, 2] - 0.012 * normals[:, 2])
    colour = mix(colour, mix(MUD, ROBE_DEEP, 0.5) * (1 + 0.15 * crest)[:, None], trousers)
    dirt = smoothstep(0.17, 0.0, p[:, 2] + 0.05 * noise(p, 0.05, 3))
    colour = mix(colour, DUST * 0.6, 0.35 * dirt)
    return mix(colour, LEATHER_DEEP, 0.8 * smoothstep(0.019, 0.016, p[:, 2]) * (1 - 0.6 * dirt))


def hand(p, normals, crest):
    blotch, grain = noise(p, 0.020, 3), noise(p, 0.004, 2)
    colour = mix(SKIN, SKIN_PALE, np.clip(0.15 + 0.30 * blotch + 0.18 * smoothstep(0.0, 1.0, crest), 0, 1))
    colour = mix(colour, SKIN_DEEP, 0.50 * smoothstep(0.0, -1.0, crest))
    back = normals @ body.BACK_OF_HAND
    # Joints darker, tips dirty, spots of age on the back.
    for finger in (*body.FINGERS, "thumb"):
        joints = body.finger_joints(finger)
        for joint, size in ((joints[0], 0.010), (joints[1], 0.007), (joints[2], 0.006)):
            near = bump(np.linalg.norm(p - joint, axis=1) - size, size)
            colour = mix(colour, SKIN_DEEP, 0.40 * near * smoothstep(-0.2, 0.6, back))
        tip = bump(np.linalg.norm(p - joints[3], axis=1), 0.015)
        colour = mix(colour, mix(SKIN_DEEP, MUD, 0.5), 0.45 * tip)
        line = joints[3] - joints[2]
        line = line / np.linalg.norm(line)
        up = body.back_of(joints, 2)
        r = body.THUMB_RADII[3] if finger == "thumb" else body.FINGER_RADII[finger][3]
        nail = 0.0145 if finger == "thumb" else 0.0125 if finger != "pinky" else 0.010
        q = (p - (joints[3] - line * nail * 0.42 + up * r * 0.62)) @ np.stack([np.cross(line, up), line, up]).T
        plate = np.maximum(np.abs(q[:, 0]) / (r * 0.80), np.abs(q[:, 1]) / (nail * 0.55))
        on = smoothstep(-0.2, 0.2, q[:, 2] / r) * smoothstep(0.012, 0.009, np.linalg.norm(q, axis=1))
        colour = mix(colour, NAIL * 1.05, 0.85 * smoothstep(1.0, 0.85, plate) * on)
        colour = mix(colour, MUD * 0.7, 0.75 * bump(plate - 1.02, 0.13) * on)
    spots = smoothstep(0.60, 0.80, noise(p + 1.7, 0.010, 2)) * smoothstep(0.2, 0.7, back)
    colour = mix(colour, SKIN_DEEP * 0.9, 0.55 * spots)
    grime = smoothstep(0.03, -0.01, (p - body.WRIST) @ (HEAD["middle_01_l"] - body.WRIST) / 0.108)
    colour = mix(colour, SKIN_DEEP, 0.5 * grime)
    return colour * (1 + 0.05 * grain)[:, None]


def linen(p, normals, crest, seam=None):
    blotch, grain = noise(p, 0.05, 3), noise(p, 0.004, 2)
    colour = mix(LINEN, LINEN_DIRTY, np.clip(0.42 + 0.40 * blotch - 0.30 * crest, 0, 1))
    if seam is not None:
        colour = mix(colour, LINEN_DIRTY * 0.55, 0.8 * seam)
    return colour * (1 + 0.10 * grain)[:, None]


def wraps(p, normals, crest):
    _, turns = body.wrap_turns(p)
    return linen(p, normals, crest, np.clip(bump((turns + 0.5) % 1 - 0.5, 0.09), 0, 1))


def metal(p, normals, crest):
    return mix(METAL, METAL_DEEP, np.clip(0.40 + 0.5 * noise(p, 0.012, 3) - 0.5 * crest, 0, 1))

