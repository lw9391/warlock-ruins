"""The warlock's colours and folds: the packs' pictures in our palette, with age, weather and trim.

All arrays are pictures of the unwrapped body, [row, column] with the top row first. Colours are sRGB
from 0 to 1, heights are metres above the surface.
"""

import numpy as np
from scipy import ndimage

import cloth

ROBE = "2B2F5A"
ROBE_LINING = "1B1B2C"
TROUSERS = "26252D"
TRIM = "E8DCC0"
LEATHER = "443429"
BOOTS = "2F2722"
LEATHER_DARK = "3F3127"
METAL = "9C8E70"
SKIN = "B29C85"
SKIN_SHADE = "4C4048"
HAIR = "ACA594"
EYE = "A9B2B4"
DIRT = "5C4F3F"
DUST = "5A554F"
SUN = "76757E"

FINAL = 1024
WOVEN = ("skirt", "cape", "sleeve_l", "sleeve_r")
FLESH = ("head", "fingers")

# How dark the baked shade gets. Loose cloth swings away from what shaded it, so it keeps little.
DARKEST = {"woven": 0.76, "boots": 0.55, "rest": 0.32}

# The band of the skirt: metres below the belt, and the width of one square of the pattern.
BAND_TOP, BAND_CELL = 0.655, 0.0095
BAND_EDGE = 0.012
# A stepped fret, never closed to a ring. Read from the top.
FRET = np.array([[letter == "#" for letter in row] for row in (
    "########", "#.......", "#.#####.", "#.#...#.", "#.#.###.", "#.#.....", "#.######",
)])
BORDER = 0.032
# On the skirt: middle, width and height in metres, and the cloth. The back is where across is 0.
PATCHES = (
    (0.13, 0.42, 0.085, 0.120, "3A3650"),
    (-0.30, 0.56, 0.100, 0.075, "35333F"),
    (-0.52, 0.33, 0.070, 0.090, "3F3A4A"),
)
CAPE_BORDER = (0.010, 0.042)
SLEEVE_BORDER = (0.010, 0.030)

# Lines of age on the face: corners (aside, height) in metres, depth and width in millimetres.
LINES = (
    (((0.000, 1.752), (0.020, 1.754), (0.042, 1.748)), 0.9, 1.5),
    (((0.000, 1.764), (0.022, 1.766), (0.044, 1.759)), 0.8, 1.5),
    (((0.000, 1.776), (0.020, 1.777), (0.038, 1.772)), 0.6, 1.5),
    (((0.006, 1.728), (0.007, 1.742)), 1.0, 1.3),
    (((0.015, 1.684), (0.024, 1.672), (0.031, 1.655)), 1.5, 2.0),
    (((0.016, 1.700), (0.028, 1.694), (0.042, 1.698)), 1.0, 1.6),
    (((0.050, 1.712), (0.062, 1.718)), 0.7, 1.2),
    (((0.050, 1.708), (0.063, 1.708)), 0.7, 1.2),
    (((0.049, 1.704), (0.061, 1.698)), 0.7, 1.2),
    (((0.036, 1.682), (0.047, 1.668), (0.050, 1.652)), 0.4, 2.2),
)


def colour(code):
    return np.array([int(code[k:k + 2], 16) for k in (0, 2, 4)]) / 255


def to_srgb(linear):
    linear = np.clip(linear, 0, 1)
    return np.where(linear < 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)


def smooth(value, low, high):
    share = np.clip((value - low) / (high - low), 0, 1)
    return share * share * (3 - 2 * share)


def mix(a, b, share):
    share = np.asarray(share)
    share = share[..., None] if share.ndim == 2 else share
    return a * (1 - share) + b * share


def noise(points, size, octaves=3, seed=0):
    """Clouds from 0 to 1 in space; `size` is the width of the largest, in metres."""
    total, weight = np.zeros(points.shape[:-1]), 0.0
    for octave in range(octaves):
        place = points / size * 2 ** octave + 37.7 * octave + 11.3 * seed
        cell = np.floor(place).astype(np.int64)
        inside = place - cell
        inside = inside * inside * (3 - 2 * inside)
        value = np.zeros(points.shape[:-1])
        for corner in np.ndindex(2, 2, 2):
            x, y, z = (cell[..., k] + corner[k] for k in range(3))
            mixed = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 97) & 0xFFFFFFFF
            mixed = ((mixed ^ (mixed >> 13)) * 1274126177) & 0xFFFFFFFF
            share = np.ones(points.shape[:-1])
            for k in range(3):
                share = share * (inside[..., k] if corner[k] else 1 - inside[..., k])
            value += share * ((mixed ^ (mixed >> 16)) & 0xFFFF) / 0xFFFF
        total += value * 0.5 ** octave
        weight += 0.5 ** octave
    return total / weight


def groove(across, up, corners):
    """Distance to a line through the corners."""
    near = np.full(across.shape, np.inf)
    for (x0, y0), (x1, y1) in zip(corners, corners[1:]):
        dx, dy = x1 - x0, y1 - y0
        share = np.clip(((across - x0) * dx + (up - y0) * dy) / (dx * dx + dy * dy), 0, 1)
        near = np.minimum(near, np.hypot(across - x0 - share * dx, up - y0 - share * dy))
    return near


class Painter:
    def __init__(self, baker, names):
        self.names = names
        self.piece = baker.piece()
        self.at = baker.position()
        self.facing = baker.facing()
        self.covered = np.linalg.norm(self.facing, axis=2) > 0.5
        self.source = to_srgb(baker.colour())
        self.normal = baker.normal()
        self.shade = baker.occlusion()
        self.across, self.down = np.moveaxis(baker.place()[..., :2], 2, 0)
        self.height = np.zeros(self.piece.shape)
        self.colour = np.zeros((*self.piece.shape, 3))

    def of(self, *names):
        numbers = [self.names.index(name) for name in names if name in self.names]
        return np.isin(self.piece, numbers) & self.covered

    def paint(self):
        self.clothes()
        self.woven()
        self.flesh()
        self.hair()
        self.eyes()
        self.weather()
        return self.finish()

    def light(self, chosen):
        """How light the pack's painting is, compared with the middle of what is chosen."""
        value = self.source.mean(2)
        return np.clip(value / max(np.median(value[chosen]), 1e-3), 0.35, 1.9)

    def lay(self, chosen, code, strength=1.0, relief=None):
        """Paints with a new colour, keeping the lights and darks of the pack."""
        if chosen.any():
            relief = self.light(chosen) if relief is None else relief
            painted = colour(code) * (1 + (relief - 1) * strength)[..., None]
            self.colour[chosen] = painted[chosen]

    def clothes(self):
        red, green, blue = np.moveaxis(self.source, 2, 0)
        most = self.source.max(2)
        grey = (most - self.source.min(2)) / np.maximum(most, 1e-3) < 0.22
        cloth_like = (green > red * 1.12) & ~grey
        # The pack edges the ranger's green with a darker, bluer one.
        light = blue < red * 0.95
        worn = self.of("hood", "vest", "belts", "arms", "bracers", "legs", "boots")
        leather = worn & ~cloth_like & ~grey
        self.lay(leather, LEATHER, 0.8)
        self.lay(leather & self.of("vest"), LEATHER_DARK, 0.8)
        self.lay(leather & self.of("boots"), BOOTS, 0.8)
        self.lay(worn & grey, METAL, 0.7)
        self.lay(worn & cloth_like, ROBE, 0.7)
        self.lay(self.of("vest", "belts") & cloth_like & ~light, ROBE_LINING, 0.4)
        self.lay(self.of("legs"), TROUSERS, 0.6)
        self.lay(self.of("arms") & cloth_like, ROBE_LINING, 0.6)
        hood = self.of("hood")
        self.lay(hood & ~light, TRIM, 0.35)

    def stretched(self, wide, long, seed, octaves=3):
        """Clouds drawn out along the fall of the cloth."""
        points = np.dstack([self.across / wide, self.down / long, self.piece * 5.0])
        return noise(points, 1.0, octaves, seed)

    def woven(self):
        chosen = self.of(*WOVEN)
        threads = self.stretched(0.006, 0.09, 1, 2)
        wide = self.stretched(0.05, 0.45, 2)
        fine = self.stretched(0.022, 0.20, 3, 2)
        self.lay(chosen, ROBE, 1.0, 0.72 + 0.24 * threads + 0.36 * wide)
        self.height += chosen * (0.0120 * wide + 0.0050 * fine + 0.0005 * threads)

        skirt = self.of("skirt")
        self.patch(skirt)
        self.fold(chosen, 0.010)
        ridges = cloth.folds(self.across / cloth.SKIRT_ROUND + np.pi)
        self.colour *= 1 + 0.26 * (skirt * ridges * np.clip(self.down / 0.5, 0, 1))[..., None]
        fall = np.clip(self.down / (cloth.SKIRT_OUTLINE[0, 0] - cloth.SKIRT_HEM), 0, 1)
        opening = np.radians(np.interp(fall, (0, 1), cloth.SKIRT_OPENING))
        from_edge = cloth.SKIRT_ROUND * (np.pi - opening) - np.abs(self.across)
        self.trim(skirt & (from_edge < BORDER) & (from_edge > 0.006))
        row = (self.down - BAND_TOP) / BAND_CELL
        inside = skirt & (from_edge >= BORDER) & (row >= 0) & (row < len(FRET))
        pattern = FRET[np.clip(row, 0, len(FRET) - 1).astype(int),
                       (np.floor(self.across / BAND_CELL) % FRET.shape[1]).astype(int)]
        self.trim(inside & pattern)
        beside = np.minimum(np.abs(row + 1.6), np.abs(row - len(FRET) - 1.6)) * BAND_CELL
        self.trim(skirt & (from_edge >= BORDER) & (beside < BAND_EDGE / 2))
        for name, (low, high) in (("cape", CAPE_BORDER), ("sleeve_l", SLEEVE_BORDER),
                                  ("sleeve_r", SLEEVE_BORDER)):
            self.trim(self.of(name) & (self.down > low) & (self.down < high))

    def patch(self, skirt):
        """Mended with what was at hand, in coarse stitches."""
        for across, down, wide, high, code in PATCHES:
            x = (self.across - across) / wide + 0.12 * (self.down - down) / high
            y = (self.down - down) / high
            edge = np.maximum(np.abs(x) - 0.5, np.abs(y) - 0.5) * min(wide, high)
            self.lay(skirt & (edge < 0), code, 0.5)
            along = np.where(np.abs(x) > np.abs(y), self.down, self.across)
            stitches = skirt & (np.abs(edge + 0.002) < 0.006) & (along % 0.016 < 0.007)
            self.lay(stitches, TRIM, 0.0)
            self.colour[stitches] *= 0.62
            self.height += skirt * 0.0015 * smooth(-edge, 0, 0.004)

    def fold(self, chosen, depth):
        """Darkens the valleys of the painted folds."""
        share = chosen.astype(float)
        around = ndimage.gaussian_filter(self.height * share, 40)
        around /= np.maximum(ndimage.gaussian_filter(share, 40), 1e-3)
        rise = np.clip((self.height - around) / depth, -1, 1) * chosen
        self.colour *= 1 + 0.9 * rise[..., None]

    def trim(self, chosen):
        """Sewn on, so a little thicker than the cloth, and worn through in places."""
        whole = chosen & (self.stretched(0.03, 0.03, 9) < 0.66)
        relief = 0.62 + 0.45 * self.stretched(0.05, 0.05, 6)
        self.lay(whole, TRIM, 1.0, relief)
        self.height += 0.0012 * ndimage.gaussian_filter(whole.astype(float), 1.0)

    def flesh(self):
        chosen = self.of(*FLESH)
        light = self.light(chosen)[..., None]
        grey = self.source.mean(2, keepdims=True)
        tint = self.source / np.maximum(grey, 1e-3)
        skin = colour(SKIN) * (0.25 + 0.75 * light) * (1 + 0.18 * (tint - 1))
        spots = noise(self.at, 0.022, 3, 4)
        skin = mix(skin, colour(SKIN_SHADE), 0.35 * smooth(spots, 0.5, 0.75))
        self.colour[chosen] = skin[chosen]

        face = self.of("head") & (self.at[..., 1] < -0.06)
        aside, up = np.abs(self.at[..., 0]), self.at[..., 2]
        socket = np.exp(-(((aside - 0.031) / 0.021) ** 2 + ((up - 1.708) / 0.015) ** 2))
        hollow = np.exp(-(((aside - 0.050) / 0.014) ** 2 + ((up - 1.660) / 0.020) ** 2))
        dark = np.clip(0.70 * socket + 0.30 * hollow, 0, 1)
        self.colour[face] = mix(self.colour, colour(SKIN_SHADE), dark)[face]
        for corners, depth, width in LINES:
            away = groove(aside, up, corners) * 1000 / width
            line = np.exp(-away ** 2) * face
            self.height -= line * depth / 1000
            self.colour *= 1 - 0.24 * line[..., None]
        self.height += chosen * 0.0006 * noise(self.at, 0.006, 2, 5)

    def hair(self):
        chosen = self.of("beard", "brows")
        strands = noise(self.at / np.array([0.004, 0.02, 0.07]), 1.0, 2, 6)
        tips = smooth(1.60 - self.at[..., 2], 0.0, 0.14)
        self.lay(chosen, HAIR, 0.6)
        painted = self.colour * (0.62 + 0.45 * strands + 0.10 * tips)[..., None]
        self.colour[chosen] = painted[chosen]
        self.height += chosen * 0.0012 * strands

    def eyes(self):
        """Pale, as if the colour had been washed out."""
        chosen = self.of("eyes")
        value = self.source.mean(2)[..., None]
        self.colour[chosen] = (colour(EYE) * (0.10 + 1.05 * value))[chosen]

    def weather(self):
        clouds = noise(self.at, 0.16, 4, 7)
        grain = noise(self.at, 0.02, 2, 8)
        cloth_like = self.of(*WOVEN, "hood", "vest", "legs", "arms")
        above = np.clip(self.facing[..., 2], 0, 1) * (self.piece != self.names.index("skirt"))
        bleached = cloth_like * (0.30 * above + 0.30 * smooth(clouds, 0.50, 0.75))
        self.colour = mix(self.colour, colour(SUN), bleached)
        self.colour = mix(self.colour, colour(DUST), cloth_like * (0.14 + 0.30 * smooth(clouds, 0.3, 0.7)))
        # Dust climbs from the ground, and settles in the hem.
        low = 1 - smooth(self.at[..., 2] + 0.35 * (clouds - 0.5), 0.02, 0.55)
        worn = ~self.of(*FLESH, "beard", "brows", "eyes")
        self.colour = mix(self.colour, colour(DIRT), worn * low * (0.35 + 0.45 * grain))
        stains = worn * smooth(noise(self.at, 0.07, 4, 9), 0.55, 0.80)
        self.colour *= 1 - 0.30 * stains[..., None]
        darkest = np.where(self.of(*WOVEN), DARKEST["woven"], DARKEST["rest"])
        darkest = np.where(self.of("boots"), DARKEST["boots"], darkest)
        shade = darkest + (1 - darkest) * np.clip(self.shade * 1.12, 0, 1)
        self.colour *= shade[..., None]

    def slopes(self):
        """How steeply `height` rises to the right and upwards in the picture."""
        found = []
        for axis in (1, 0):
            step = np.roll(self.at, -1, axis) - self.at
            wide = np.linalg.norm(step, axis=2)
            same = self.covered & np.roll(self.covered, -1, axis) & (wide < 0.012) & (wide > 1e-6)
            rise = np.where(same, (np.roll(self.height, -1, axis) - self.height), 0)
            found.append(np.clip(np.where(same, rise / np.maximum(wide, 1e-4), 0), -1.2, 1.2))
        return found[0], -found[1]

    def finish(self):
        """Both pictures at their final size, with every gap filled from the nearest edge."""
        right, up = self.slopes()
        normal = self.normal / np.maximum(self.normal[..., 2:], 0.25)
        normal = np.dstack([normal[..., 0] - right, normal[..., 1] - up, np.ones_like(right)])
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        step = self.piece.shape[0] // FINAL
        share = self.covered.astype(float)
        small = lambda a: a.reshape(FINAL, step, FINAL, step).mean((1, 3))
        known = small(share)
        result = []
        for whole in (np.clip(self.colour, 0, 1), normal * 0.5 + 0.5):
            shrunk = np.dstack([small(whole[..., k] * share) for k in range(3)])
            shrunk /= np.maximum(known, 1e-6)[..., None]
            rows, columns = ndimage.distance_transform_edt(known < 0.2, return_distances=False,
                                                           return_indices=True)
            result.append(shrunk[rows, columns])
        return result
