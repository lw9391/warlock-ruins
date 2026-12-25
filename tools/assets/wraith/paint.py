"""What cloth, bone and stone look like at a point: a colour, and how far the surface is raised."""

import numpy as np

from fields import along, bump, noise, smoothstep


def hexcolour(text):
    return np.array([int(text[i:i + 2], 16) for i in (1, 3, 5)]) / 255


CLOTH = hexcolour("#36363F")            # basalt (ART_DIRECTION, section 1), and a little for the shade painted over it
CAPE = hexcolour("#403F4C")
WORN = hexcolour("#5C5C6A")
DUST = hexcolour("#6E6962")
NIGHT = hexcolour("#17161D")
THREAD = hexcolour("#A79C84")
BONE = hexcolour("#E8DCC0")
OLD = hexcolour("#A8926C")
GROOVE = hexcolour("#4A3D2E")
STONE = hexcolour("#4B4955")
DARK = hexcolour("#121118")

# Lines carved into the left half of the mask, seen from the front: (side, up). Steps and corners only.
CARVED = [
    # A stepped fret that comes down the forehead and turns in on itself.
    [(0.000, 1.846), (0.000, 1.822), (0.012, 1.822), (0.012, 1.806), (0.024, 1.806), (0.024, 1.790), (0.036, 1.790), (0.036, 1.772)],
    [(0.052, 1.826), (0.052, 1.806), (0.070, 1.806), (0.070, 1.784), (0.090, 1.784), (0.090, 1.764), (0.076, 1.764), (0.076, 1.772)],
    # Under the eye, like the trace of a tear.
    [(0.062, 1.632), (0.062, 1.600), (0.072, 1.600), (0.072, 1.566), (0.062, 1.566), (0.062, 1.536)],
    [(0.092, 1.630), (0.092, 1.596), (0.102, 1.596), (0.102, 1.560)],
    # On the chin.
    [(0.010, 1.448), (0.010, 1.420), (0.022, 1.420), (0.022, 1.396)],
    [(0.034, 1.450), (0.034, 1.436), (0.046, 1.436), (0.046, 1.418)],
]
CRACKS = [        # these are only on one side
    [(-0.070, 1.850), (-0.058, 1.812), (-0.074, 1.780), (-0.060, 1.744), (-0.070, 1.700)],
    [(0.108, 1.520), (0.090, 1.532), (0.084, 1.560), (0.070, 1.572)],
    [(-0.058, 1.812), (-0.034, 1.800), (-0.026, 1.778)],
    [(-0.050, 1.400), (-0.040, 1.430), (-0.048, 1.462)],
]
GROOVE_WIDTH, GROOVE_DEPTH, BEVEL = 0.0030, 0.0022, 0.0040


def mix(a, b, share):
    share = np.asarray(share)[..., None]
    return a * (1 - share) + b * share


def near(points, lines):
    """Metres to the nearest of some broken lines."""
    distance = np.full(len(points), 1.0)
    for line in lines:
        for a, b in zip(line, line[1:]):
            distance = np.minimum(distance, along(points, np.asarray(a, float), np.asarray(b, float))[1])
    return distance


def carved(p):
    side, up = p[:, 0], p[:, 2]
    grooves = near(np.stack([np.abs(side), up], -1), CARVED) + 0.0005 * noise(p, 0.008, 2)
    wander = 0.0022 * np.stack([noise(p, 0.012, 2), noise(p + 5, 0.012, 2)], -1)
    split = near(np.stack([side, up], -1) + wander, CRACKS)
    return (GROOVE_DEPTH * (1 - smoothstep(GROOVE_WIDTH * 0.5, GROOVE_WIDTH, grooves)),
            0.0028 * (1 - smoothstep(0.0005, 0.0021, split)))


def bone(p, edge):
    """The mask, in Blender's axes. `edge`: metres to the nearest sharp edge between two plates."""
    grooves, broken = carved(p)
    stain = 0.42 * smoothstep(-0.2, 0.9, noise(p, 0.055, 4))
    stain = np.maximum(stain, 0.50 * smoothstep(0.075, 0.020, -p[:, 1]))        # dirt where the hood begins
    pores = smoothstep(0.62, 0.95, noise(p, 0.0060, 2))
    colour = mix(BONE, OLD, stain)
    colour = mix(colour, BONE * 1.05, bump(edge, 0.0045) * 0.7)                 # worn bright edges
    colour = colour * (1 + 0.05 * noise(p, 0.02, 3))[:, None]
    # Rain has run down from the eyes and the brow.
    runs = smoothstep(0.1, 0.8, noise(p * [1, 1, 0.12], 0.010, 2)) * smoothstep(1.66, 1.60, p[:, 2]) * smoothstep(1.42, 1.56, p[:, 2])
    colour = mix(colour, OLD * 0.75, runs * 0.35)
    colour = mix(colour, GROOVE, np.clip(grooves / GROOVE_DEPTH, 0, 1) * 0.88)
    colour = mix(colour, GROOVE * 0.55, np.clip(broken / 0.0028, 0, 1) * 0.9)
    colour = mix(colour, OLD * 0.6, pores * 0.35)

    def height(q):
        grooves, broken = carved(q)
        return -grooves - broken + 0.0005 * noise(q, 0.018, 3) - 0.0004 * smoothstep(0.5, 0.9, noise(q, 0.006, 2))

    return np.clip(colour, 0, 1), height


def splinters(at, stone):
    """`at`: places on their strip, whose second number runs from the root to the tip."""
    base, old = (STONE, STONE * 0.62) if stone else (BONE * 0.92, OLD * 0.85)
    p = np.stack([at[:, 0], at[:, 1], np.full(len(at), 0.7 + stone)], -1)
    share = 0.55 * smoothstep(-0.2, 0.9, noise(p * [1, 0.3, 1], 0.03, 3)) + 0.45 * smoothstep(0.10, 0.0, at[:, 1])
    colour = mix(np.broadcast_to(base, p.shape), old, share)
    return np.clip(colour * (1 + 0.10 * noise(p * [1, 0.12, 1], 0.006, 2))[:, None], 0, 1)


FRET = 0.168                            # metres after which the woven border repeats
_STAIR = [(0, 0), (0.014, 0), (0.014, 0.014), (0.028, 0.014), (0.028, 0.028), (0.042, 0.028), (0.042, 0.042),
          (0.056, 0.042), (0.070, 0.042), (0.070, 0.028), (0.084, 0.028), (0.084, 0.014), (0.098, 0.014), (0.098, 0), (0.112, 0)]
_SPIRAL = [(0.036, 0.0), (0.076, 0.0), (0.076, 0.013), (0.049, 0.013), (0.049, 0.021), (0.062, 0.021)]


def border(s, t, at):
    """1 on the threads of a stepped fret with square spirals, woven in below `at`."""
    q = np.stack([np.mod(s, FRET), at - t], -1) * 0.112 / FRET
    lines = near(q, [_STAIR, _SPIRAL])
    edges = np.minimum(np.abs(q[:, 1] + 0.012), np.abs(q[:, 1] - 0.054))
    return 1 - smoothstep(0.0024, 0.0042, np.minimum(lines, edges))


def cloth(kind, s, t, fold, rim, covered):
    """`fold`: -1 in the depth of a fold, 1 on its ridge. `rim`: metres to the cut end.
    `covered`: how much another layer lies over it. Returns colour and a height of (s, t)."""
    flat = np.stack([s, t, np.full(len(s), 0.37 * (kind + 1))], -1)
    long = flat * [1, 0.16, 1]
    colour = np.broadcast_to(CAPE if kind == 1 else CLOTH, flat.shape)
    faded = 0.5 * smoothstep(0.0, 1.0, noise(long, 0.050, 3)) + 0.35 * smoothstep(0.1, 1.0, fold)
    colour = mix(colour, WORN, np.clip(faded, 0, 1) * 0.55)
    # Dust has climbed up from the tips; the last centimetres are frayed and pale.
    dust = smoothstep(0.42, 0.0, rim + 0.10 * noise(long, 0.06, 3))
    colour = mix(colour, DUST, dust * 0.30)
    frayed = smoothstep(0.022, 0.0, rim) * smoothstep(-0.5, 0.4, noise(flat * [1, 0.2, 1], 0.006, 1))
    colour = mix(colour, DUST * 1.15, frayed * 0.55)
    # Damp, dark places.
    colour = mix(colour, NIGHT, smoothstep(0.35, 1.0, noise(flat + 3, 0.16, 3)) * 0.50)
    weave = np.sin(2 * np.pi * s / 0.0085) * np.sin(2 * np.pi * t / 0.0085)
    colour = colour * (1 + 0.03 * weave + 0.10 * noise(flat, 0.012, 2))[:, None]
    threads = np.zeros(len(s))
    if kind == 1:
        threads = border(s, t, 0.300)
    # Most of the threads have gone.
    kept = smoothstep(-0.15, 0.35, noise(flat + 9, 0.075, 3))
    colour = mix(colour, THREAD * (0.80 + 0.12 * weave)[:, None], threads * kept * 0.75)
    shade = 0.55 * smoothstep(0.3, -1.0, fold) + 0.45 * covered
    colour = colour * (1 - np.clip(shade, 0, 0.8))[:, None] ** np.array([1.05, 1.04, 0.92])

    def height(s, t):
        at = np.stack([s, t, np.full(len(s), 0.37 * (kind + 1))], -1)
        soft = noise(at * [1, 0.18, 1], 0.045, 3)
        fine = noise(at * [1, 0.45, 1], 0.016, 2)
        crease = 0.0055 * (1 - np.abs(soft) * 1.6) + 0.0014 * fine
        cross = 0.00045 * np.sin(2 * np.pi * s / 0.0085) * np.sin(2 * np.pi * t / 0.0085)
        return crease + 0.4 * cross

    return np.clip(colour, 0, 1), height
