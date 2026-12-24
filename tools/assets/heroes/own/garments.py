"""Turns the hung clothes, and the belt and scarf, into parts with paint and weights."""

import numpy as np
from scipy import ndimage

import cloth
import paint
import weights
from cloth import CAPE, HOOD, ROBE, SLEEVE, WAIST, WAIST_RADII, WAIST_Y, Joined, Pattern, tube
from part import Part, in_rectangle
from shape import bump, noise, normals_of, smoothstep

FINER = 2       # detailed cells for each simulated one
RELIEF = 0.006  # height of a fold that counts as a full crest, metres
# Patches on the skirt: (metres round from the front, height), size, turn, how much lighter.
PATCHES = [((0.62, 0.42), (0.125, 0.150), 0.10, 0.62), ((1.12, 0.30), (0.10, 0.115), -0.16, 1.35),
           ((1.28, 0.66), (0.075, 0.095), 0.20, 0.70), ((0.30, 0.25), (0.09, 0.12), -0.10, 1.30)]
ALL_ROUND = lambda columns: 2 * np.pi / columns


def crests(pattern, vertices, normals, fine, reach, closed):
    """1 on top of folds, -1 in the depth of them: the height above the blurred surface."""
    _, vertex, _, _ = pattern.grid(fine)
    nc, nr = pattern.columns * fine, pattern.rows * fine
    table = vertices[vertex].reshape(nc + 1, nr + 1, 3)
    if closed:
        table = table[:-1]
    cells = [np.median(np.linalg.norm(np.diff(table, axis=i), axis=-1)) for i in (0, 1)]
    modes = ("wrap" if closed else "nearest", "nearest")
    blurred = np.stack([ndimage.gaussian_filter(table[..., i], (reach / cells[0], reach / cells[1]), mode=modes)
                        for i in range(3)], -1)
    if closed:
        blurred = np.concatenate([blurred, blurred[:1]])
    flat = np.empty_like(vertices)
    flat[vertex] = blurred.reshape(-1, 3)
    return np.clip(((vertices - flat) * normals).sum(1) / RELIEF, -1.5, 1.5)


def finished(name, pattern, coarse, detailed, fine, rectangle, painter, follow, closed=True, keep=None):
    """`painter`: colours and relief from positions, normals, crests, columns and rows."""
    points, vertex, quads, kept = pattern.grid(fine)
    faces = vertex[quads]
    normals = normals_of(detailed, np.concatenate([faces[:, :3], faces[:, [0, 2, 3]]]))
    crest = crests(pattern, detailed, normals, fine, 0.02, closed)
    colours, relief = painter(detailed, normals, crest, points[kept, 0], points[kept, 1])
    detailed = detailed + normals * np.asarray(relief)[:, None]
    size = np.array([pattern.columns, pattern.rows])
    low_points, low_vertex, low_quads, low_kept = pattern.grid(1)
    if keep is not None:
        low_quads = low_quads[keep(low_points[low_quads].mean(1))]
    return Part(name, coarse, list(low_vertex[low_quads]),
                in_rectangle(low_points[low_quads].reshape(-1, 2) / size, rectangle),
                follow(coarse, low_points[low_kept, 0], low_points[low_kept, 1]),
                detailed, faces, colours, in_rectangle(points[quads].reshape(-1, 2) / size, rectangle))


def robe(hung, rectangle):
    skirt_rows = ROBE.rows - cloth.CHEST_ROWS

    def painter(p, normals, crest, c, r):
        height = cloth.robe_height(c, r)
        long_skirt = WAIST - cloth.ROBE_HEM - cloth.HEM_TEARS(c)
        from_edge = (ROBE.rows - r) / skirt_rows * long_skirt
        hem = cloth.ROBE_AROUND[-1][1]
        colour, relief = paint.garment(p, normals, crest, from_edge, from_edge + cloth.HEM_TEARS(c), c / ROBE.columns * hem, hem, 0.062, 0.012)
        around = np.interp(-height, *zip(*[(-h, w) for h, w in cloth.ROBE_AROUND]))
        across = (c / ROBE.columns * around + around / 2) % around - around / 2  # 0 at the front
        # The robe is closed in front, left over right, with a strip of border along the edge.
        strip = smoothstep(0.015, 0.0135, np.abs(across - 0.020)) * smoothstep(0.066, 0.072, from_edge)
        dirty = np.clip(0.75 + 0.4 * noise(p, 0.06, 3) - 0.2 * crest, 0, 1)
        colour = paint.mix(colour, paint.mix(paint.TRIM, paint.TRIM_DIRTY, dirty), 0.62 * strip)
        fold = bump(across - 0.0045, 0.0028)
        colour *= 1 - 0.55 * fold[:, None]
        relief = relief + 0.0012 * strip - 0.0020 * fold
        for centre, size, turn, tint in PATCHES:
            there = np.interp(-centre[1], *zip(*[(-h, w) for h, w in cloth.ROBE_AROUND]))
            on, edge, stitches = paint.stitched_patch(c / ROBE.columns * there, height, centre, size, turn)
            colour = paint.mix(colour, np.clip(colour * tint, 0, 1), on)
            colour = paint.mix(colour, paint.ROBE_DEEP, 0.7 * edge)
            colour = paint.mix(colour, paint.LINEN_DIRTY, 0.6 * stitches)
            relief = relief + 0.0013 * on - 0.0012 * edge - 0.0008 * stitches
        # Dark where the belt rubs.
        colour *= 1 - 0.45 * bump(height - WAIST, 0.030)[:, None]
        return colour, relief

    follow = lambda p, c, r: weights.skirt(p, cloth.robe_height(c, r))
    hidden_rows = 3  # under the cape, whatever the arms do
    return finished("robe", ROBE, ROBE.fit(hung), ROBE.finer(hung, FINER), ROBE.fine * FINER, rectangle, painter,
                    follow, keep=lambda q: q[:, 1] > hidden_rows)


def sleeve(hung, side, rectangle):
    def painter(p, normals, crest, c, r):
        whole = cloth.sleeve_length(side, c)
        cuff = cloth.SLEEVE_AROUND[-1][1]
        from_edge = whole * (1 - r / SLEEVE.rows)
        return paint.garment(p, normals, crest, from_edge, from_edge + cloth.CUFF_TEARS[side](c), c / SLEEVE.columns * cuff, cuff, 0.040)

    def follow(p, c, r):
        return weights.sleeve(p, side, r / SLEEVE.rows * cloth.SLEEVE_LENGTH)

    return finished(f"sleeve_{side}", SLEEVE, SLEEVE.fit(hung), SLEEVE.finer(hung, FINER), SLEEVE.fine * FINER,
                    rectangle, painter, follow)


def hood_and_cape(hung, hood_rectangle, cape_rectangle):
    both = Joined(HOOD, CAPE)
    hood, cape = both.split(hung, both.fine)

    def hood_painter(p, normals, crest, c, r):
        depth, rim = 0.30, 0.95
        colour, relief = paint.garment(p, normals, crest, r / HOOD.rows * depth, r / HOOD.rows * depth,
                                       c / HOOD.columns * rim, rim, 0.026, 0.004, frayed=0.3)
        seam = bump((HOOD.rows - r) / HOOD.rows * depth - 0.004, 0.004)
        return colour * (1 - 0.35 * seam[:, None]), relief - 0.0012 * seam

    def cape_painter(p, normals, crest, c, r):
        around = 1.9
        from_edge = cloth.cape_length(c, np.full_like(r, CAPE.rows)) * (1 - r / CAPE.rows)
        colour, relief = paint.garment(p, normals, crest, from_edge, from_edge + cloth.CAPE_TEARS(c), c / CAPE.columns * around,
                                       around, 0.044, 0.010)
        neck = bump(r / CAPE.rows * 0.3, 0.012)
        return colour * (1 - 0.3 * neck[:, None]), relief

    hood_part = finished("hood", HOOD, HOOD.fit(hood), HOOD.finer(hood, FINER), HOOD.fine * FINER, hood_rectangle,
                         hood_painter, lambda p, c, r: weights.hood(p), closed=False)
    cape_part = finished("cape", CAPE, CAPE.fit(cape), CAPE.finer(cape, FINER), CAPE.fine * FINER, cape_rectangle,
                         cape_painter, lambda p, c, r: weights.cape(p), closed=False)
    # The seam between them: one row of vertices with one place and one set of weights.
    for column in range(CAPE.columns + 1):
        depth = min(column, 2 * HOOD.rows - column)
        arch = 0 if column <= HOOD.rows else HOOD.columns
        a = HOOD.grid(1)[1][arch * (HOOD.rows + 1) + depth]
        b = CAPE.grid(1)[1][column * (CAPE.rows + 1)]
        hood_part.vertices[a] = cape_part.vertices[b] = (hood_part.vertices[a] + cape_part.vertices[b]) / 2
        for bone in set(hood_part.weights) | set(cape_part.weights):
            one = hood_part.weights.setdefault(bone, np.zeros(len(hood_part.vertices)))
            other = cape_part.weights.setdefault(bone, np.zeros(len(cape_part.vertices)))
            one[a] = other[b] = (one[a] + other[b]) / 2
    return hood_part, cape_part


# --- Belt and scarf --------------------------------------------------------------------------------

BELT = Pattern(28, 4, 12, tube(28))
BELT_HEIGHT, BELT_THICKNESS = 0.050, 0.009
BELT_GAP = 0.004


def belt_line(angle, out):
    """A point on the belt's middle line, `out` metres from the cloth."""
    a, b = WAIST_RADII[0] + BELT_GAP + out, WAIST_RADII[1] + BELT_GAP + out
    z = WAIST - 0.004 + 0.006 * np.cos(angle) - 0.004 * np.sin(angle * 2 + 0.5)
    return np.stack([a * np.sin(angle), WAIST_Y - b * np.cos(angle), z], -1)


def belt(rectangle):
    def form(c, r):
        angle = c * ALL_ROUND(BELT.columns)
        out = np.interp(r, [0, 1, 2, 3, 4], np.array([-0.4, 0.85, 1, 0.85, -0.4]) * BELT_THICKNESS)
        up = np.interp(r, [0, 1, 2, 3, 4], np.array([0.5, 0.42, 0, -0.42, -0.5]) * BELT_HEIGHT)
        p = belt_line(angle, out)
        p[:, 2] += up
        return p

    def painter(p, normals, crest, c, r):
        lengthwise = c / BELT.columns * 0.90
        up = (r - 2) / 2
        stitch = bump(np.abs(up) - 0.62, 0.05) * smoothstep(-0.2, 0.3, np.sin(lengthwise * 2 * np.pi / 0.011))
        colour = paint.leather(p, normals, 0.25 + 0.7 * bump(np.abs(up) - 0.85, 0.12))
        colour = paint.mix(colour, paint.LINEN_DIRTY, 0.5 * stitch)
        crack = smoothstep(0.55, 0.75, noise(p * [1, 1, 0.3], 0.010, 2))
        colour *= 1 - 0.35 * crack[:, None]
        return colour, 0.0006 * stitch - 0.0008 * bump(np.abs(up) - 0.62, 0.10) - 0.0005 * crack

    return finished("belt", BELT, BELT.at(form, 1), BELT.at(form, BELT.fine), BELT.fine, rectangle, painter,
                    lambda p, c, r: weights.trunk(np.full_like(p, WAIST)))


TAIL_STRIP = Pattern(2, 7, 16)


def belt_tail(rectangle):
    """The loose end of the belt, hanging from the buckle on his left."""
    long, wide = 0.30, 0.036

    def form(c, r):
        down = r / TAIL_STRIP.rows
        angle = 0.36 + 0.05 * np.sin(down * 3.0) + (c / 2 - 0.5) * wide / 0.16
        p = belt_line(angle, 0.013 + 0.026 * down + 0.004 * np.sin(down * 7))
        p[:, 2] += 0.005 - down * long
        p[:, 1] -= 0.022 * down
        tip = down > 0.999
        p[:, 2] += tip * 0.02 * np.abs(c - 1)
        return p

    def painter(p, normals, crest, c, r):
        side = np.abs(c - 1)
        hole = bump(np.hypot((c - 1) * wide / 2, (r % 1 - 0.5) * long / 7), 0.0035) * (r < 5)
        colour = paint.leather(p, normals, 0.2 + 0.6 * smoothstep(0.75, 1.0, side))
        return colour * (1 - 0.8 * hole[:, None]), 0.0012 * smoothstep(1.0, 0.8, side) - 0.001 * hole

    follow = lambda p, c, r: weights.skirt(p)
    return finished("belt_tail", TAIL_STRIP, TAIL_STRIP.at(form, 1), TAIL_STRIP.at(form, 16), 16, rectangle, painter,
                    follow, closed=False)


SCARF = Pattern(20, 5, 14, tube(20))


def scarf(rectangle):
    """Old linen wound round the neck. Hides where the neck of the head ends."""
    def form(c, r):
        angle = c * ALL_ROUND(SCARF.columns)
        down = r / SCARF.rows
        out = np.interp(down, [0, 0.2, 0.5, 0.8, 1], [0.064, 0.077, 0.084, 0.088, 0.084])
        front = (1 + np.cos(angle)) / 2
        folds = 0.004 * np.sin(21 * down + 1.6 * np.sin(angle + 0.7) + 1.1 * np.sin(2 * angle) + 0.7 * np.sin(3 * angle + 2))
        out = out + folds * smoothstep(0, 0.15, down) + 0.006 * front
        centre_y = -0.016 + 0.004 * down
        top = 1.566 - 0.022 * front + 0.006 * np.sin(3 * angle + 1)
        return np.stack([out * np.sin(angle), centre_y - out * np.cos(angle), top - 0.095 * down], -1)

    def painter(p, normals, crest, c, r):
        return paint.linen(p, normals, crest) * 0.85, 0.0008 * noise(p, 0.01, 2)

    follow = lambda p, c, r: weights.head_and_neck(p - np.array([0, 0, 0.02]))
    return finished("scarf", SCARF, SCARF.at(form, 1), SCARF.at(form, SCARF.fine), SCARF.fine, rectangle, painter, follow)
