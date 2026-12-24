"""Paints the colour picture and the small relief: cloth, skin, leather, dirt.

Works on the baked place of every pixel in the world, so noise runs across the seams of the atlas.
Colours are as seen on screen (sRGB), 0 to 1. Lengths are in metres.
"""

import numpy as np

from atlas import RECTS, SIZE
from cloth import smoothstep


def colour(text):
    return np.array([int(text[k:k + 2], 16) / 255 for k in (1, 3, 5)])


ROBE, TRIM = colour("#2B2F5A"), colour("#E8DCC0")
DULL_ROBE = colour("#2B2D4A")  # after years of dirt
FADED, DUST, SOOT = colour("#55576A"), colour("#7D6C52"), colour("#17182A")
LEATHER, WORN_LEATHER, BRONZE = colour("#3A2E23"), colour("#6E5A44"), colour("#857655")
SKIN, PALE, SOCKET = colour("#9C8672"), colour("#B9A78F"), colour("#4E3F3E")
LIPS, SPOTS, HAIR, NAIL = colour("#7E625A"), colour("#705540"), colour("#A8A399"), colour("#A99672")
VEIN = colour("#6A6A70")
SCLERA, IRIS, PUPIL = colour("#A9A08F"), colour("#8E9896"), colour("#14151B")


HAND_RELIEF = 4.5  # an old hand is rougher than a face


def noise(points, seed=0):
    """Smooth random values around 0, about -1 to 1, one bump for each unit of length."""
    cell = np.floor(points).astype(np.int64)
    part = points - cell
    part = part * part * part * (part * (part * 6 - 15) + 10)
    total = np.zeros(points.shape[:-1])
    for corner in range(8):
        step = np.array([corner >> k & 1 for k in range(3)])
        x, y, z = np.moveaxis(cell + step, -1, 0)
        mixed = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
        mixed = ((mixed ^ (mixed >> 13)) * 1274126177) & 0xFFFFFFFF
        value = ((mixed ^ (mixed >> 16)) & 0xFFFF) / 32767.5 - 1
        total += value * np.prod(np.where(step, part, 1 - part), axis=-1)
    return total


def layers(points, frequency, count=4, seed=0):
    """Noise with finer and finer detail."""
    total, strength, summed = 0, 1.0, 0
    for k in range(count):
        total = total + strength * noise(points * frequency * 2**k + 17.3 * k, seed + k)
        summed += strength
        strength *= 0.55
    return total / summed * 1.6


def mix(low, high, amount):
    return low + (high - low) * np.clip(amount, 0, 1)[..., None]


# One piece of the stepped fret of the ruins, repeated along every border.
FRET = np.array([[int(c) for c in row] for row in (
    "111111110",
    "100000010",
    "101111010",
    "101001010",
    "101000010",
    "101111111",
)])


def fret(along, across, piece=0.052):
    """1 inside the woven figure. `along` in metres, `across` from 0 to 1."""
    column = np.floor((along / piece) % 1 * FRET.shape[1]).astype(int)
    row = np.clip(np.floor(across * FRET.shape[0]), 0, FRET.shape[0] - 1).astype(int)
    return FRET[row, column % FRET.shape[1]].astype(float)


class Painter:
    def __init__(self, place, shade, normal, cuts, landmarks):
        self.place, self.open, self.bulge, self.nail = place, shade[..., 0], shade[..., 1] - 0.5, shade[..., 2]
        self.normal, self.cuts, self.marks = normal, cuts, landmarks
        self.colour = np.tile(ROBE * 0.3, (SIZE, SIZE, 1))
        self.relief = np.zeros((SIZE, SIZE, 2))

    def region(self, name):
        x, y, width, height = RECTS[name]
        border = 2  # paint a little past the edge, for the smaller copies of the picture
        cut = (slice(max(y - border, 0), min(y + height + border, SIZE)),
               slice(max(x - border, 0), min(x + width + border, SIZE)))
        rows, columns = np.mgrid[cut]
        across = np.clip((columns - x) / (width - 1), 0, 1)
        up = np.clip(1 - (rows - y) / (height - 1), 0, 1)
        return cut, across, up

    def emboss(self, cut, height):
        """Turns a height in metres into slopes, using the true size of the pixels there."""
        place = self.place[cut]
        for axis, sign, slot in ((1, -1, 0), (0, 1, 1)):
            steps = np.linalg.norm(np.diff(place, axis=axis), axis=-1)
            size = np.median(steps[(steps > 1e-5) & (steps < 0.02)])  # not where nothing was baked
            self.relief[cut][..., slot] += sign * np.gradient(height, axis=axis) / max(size, 1e-4)

    def cloth(self, name, trims=()):
        """Worn wool. `trims` are (distance from an edge, start, end, length along it or None for a
        plain band, how worn)."""
        cut, across, up = self.region(name)
        p, free, bulge = self.place[cut], self.open[cut], self.bulge[cut]
        broad, middle, fine = layers(p, 4, 4, 1), layers(p, 16, 3, 2), layers(p, 90, 2, 3)
        threads = noise(np.stack([across * 700, up * 150, 0 * up], -1), 5) + noise(
            np.stack([across * 150, up * 700, 0 * up], -1), 6)
        result = np.tile(DULL_ROBE, (*up.shape, 1)) * (1 + 0.16 * broad + 0.10 * middle + 0.05 * threads)[..., None]
        height = 0.0010 * middle + 0.0003 * fine + 0.00025 * threads
        # Sun and rain have bleached what faces the sky and what sticks out.
        bleached = 0.28 + 0.40 * broad + 0.9 * bulge + 0.5 * smoothstep(1.25, 1.55, p[..., 2]) * (0.6 + middle)
        result = mix(result, FADED * (1 + 0.1 * fine)[..., None], bleached * 0.70)
        for distance, start, end, along, wear in trims:
            band = smoothstep(start - 0.001, start + 0.001, distance)
            band = band * (1 - smoothstep(end - 0.001, end + 0.001, distance))
            inner = np.clip((distance - start) / (end - start), 0, 1)
            figure = 0 * band
            if along is not None:
                figure = fret(along, np.clip((inner - 0.2) / 0.6, 0, 1)) * (np.abs(inner - 0.5) < 0.3)
            edge = (inner < 0.09) | (inner > 0.91)
            woven = TRIM * (0.62 + 0.12 * middle + 0.07 * threads)[..., None]
            woven = mix(woven, ROBE, figure * 0.8)
            woven = mix(woven, TRIM * 0.40, edge * 0.7)
            left = band * (1 - smoothstep(0.25, 0.6, middle * 0.6 + 0.5 * broad + 0.35 * fine + wear))
            result = mix(result, woven, left)
            height += 0.0011 * left + 0.0004 * left * figure
        dirt = 1 - smoothstep(0.02, 0.50, p[..., 2] - 0.16 * broad - 0.07 * middle)
        dirt = np.maximum(dirt * 0.78, 0.30 * smoothstep(0.05, 0.8, broad + 0.45 * middle))
        result = mix(result, DUST * (0.78 + 0.22 * middle)[..., None], dirt)
        self.colour[cut] = self.shaded(result, free, bulge)
        self.emboss(cut, height)

    def shaded(self, result, free, bulge, least=0.34, strength=1.25):
        """The dark of the folds and the light on their ridges, since the game adds neither."""
        light = least + (1 - least) * np.clip((free - 0.12) / 0.70, 0, 1) ** strength
        return np.clip(result * (light * (1 + 0.55 * bulge))[..., None], 0, 1)

    def patch(self, name, middle, size, tint):
        """A sewn-on piece of other cloth, with its stitches."""
        cut, across, up = self.region(name)
        rough = 0.006 * noise(np.stack([across * 60, up * 25, 0 * up], -1), 9)
        x, y = (across - middle[0]) / size[0] + rough * 9, (up - middle[1]) / size[1] + rough * 9
        x, y = x + 0.12 * y, y - 0.08 * x
        far = np.maximum(np.abs(x), np.abs(y))
        inside = 1 - smoothstep(0.97, 1.03, far)
        self.colour[cut] = mix(self.colour[cut], self.colour[cut] * 0.45 + tint * 0.33, inside)
        stitch = (np.abs(far - 0.90) < 0.05) & ((np.where(np.abs(x) > np.abs(y), y, x) * 7) % 1 < 0.55)
        self.colour[cut] = mix(self.colour[cut], TRIM * 0.55, stitch * 0.7)
        self.emboss(cut, 0.0014 * inside - 0.0008 * stitch)

    def whole_height(self, name, across, up):
        """Height on the garment before its hem was torn, so that borders are torn and not bent."""
        cut, extent = self.cuts[name]
        torn = np.interp(across * (len(cut) - 1), np.arange(len(cut)), cut)
        return np.where(up < extent, torn + up * (1 - torn / extent), up)

    def dark(self, name, deep):
        """Insides that see little light: `deep` is 0 at the edge and 1 far inside."""
        cut, across, up = self.region(name)
        tone = mix(np.tile(ROBE * 0.62, (*up.shape, 1)), SOOT * 0.42, smoothstep(0, 0.75, deep(across, up)))
        self.colour[cut] = tone * (1 + 0.12 * noise(np.stack([across * 40, up * 30, 0 * up], -1), 4))[..., None]

    def skin(self, p, dirt):
        broad, middle, fine = layers(p, 28, 3, 21), layers(p, 110, 3, 22), layers(p, 420, 2, 23)
        result = mix(np.tile(SKIN, (*p.shape[:-1], 1)), PALE, 0.45 + 0.7 * broad)
        result = result * (1 + 0.09 * middle + 0.05 * fine)[..., None]
        spots = smoothstep(0.42, 0.62, layers(p, 95, 2, 24)) * smoothstep(-0.2, 0.4, broad)
        result = mix(result, SPOTS, 0.3 * spots)
        result = mix(result, DUST * 0.55, dirt * smoothstep(-0.3, 0.6, broad + 0.5 * middle))
        return result, 0.00012 * middle + 0.00007 * fine

    def face(self):
        cut, _, _ = self.region("face")
        p, free, bulge = self.place[cut], self.open[cut], self.bulge[cut]
        result, height = self.skin(p, 0.22)
        eye, mouth = self.marks["eye"], self.marks["mouth"]
        lean = 0.0010 * noise(p * 60, 31)
        x, z = np.abs(p[..., 0] + 0.0006) + lean, p[..., 2] + 0.0016 * noise(p * 38, 32)
        side, rise = x - eye[0], z - eye[2]
        fine, middle = layers(p, 420, 2, 41), layers(p, 110, 3, 42)

        def groove(points, width, depth):
            """A wrinkle along a line of (sideways, up) points."""
            nearest = np.full(x.shape, 1.0)
            for (ax, az), (bx, bz) in zip(points[:-1], points[1:]):
                dx, dz = bx - ax, bz - az
                t = np.clip(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
                nearest = np.minimum(nearest, np.hypot(x - ax - t * dx, z - az - t * dz))
            line = np.exp(-(nearest / width) ** 2)
            nonlocal height, result
            height = height - depth * line
            result = result * (1 - 0.26 * min(depth / 0.0011, 1) * line)[..., None]

        # Sunken, tired eyes.
        sunken = np.exp(-((side / 0.021) ** 2 + ((rise + 0.002) / 0.0135) ** 2))
        result = mix(result, SOCKET, 0.72 * sunken)
        ex, ez, mz = eye[0], eye[2], mouth[2]
        for drop, depth in ((0.0135, 0.0008), (0.0185, 0.0006)):
            low = ez - drop
            groove([(ex - 0.014, low + 0.003), (ex, low - 0.001), (ex + 0.014, low + 0.003)], 0.0011, depth)
        for turn in (0.007, 0.001, -0.005, -0.011):
            groove([(ex + 0.019, ez + turn * 0.4), (ex + 0.034, ez + turn * 1.5)], 0.0008, 0.0006)
        for k, lift in enumerate((0.034, 0.043, 0.053, 0.063)):
            groove([(s * (0.036 - 0.003 * k), ez + lift + 0.0035 * np.sin(s * np.pi) - 0.002 * s)
                    for s in np.linspace(0, 1, 7)], 0.0012, 0.0006)
        groove([(0.0052, ez + 0.012), (0.0066, ez + 0.026)], 0.0011, 0.0011)
        groove([(0.0175, mz + 0.034), (0.0275, mz + 0.018), (0.0345, mz - 0.004), (0.0330, mz - 0.016)], 0.0016, 0.0016)
        groove([(0.0445, mz + 0.034), (0.0470, mz + 0.010), (0.0430, mz - 0.012)], 0.0017, 0.0008)
        groove([(0.0265, mz - 0.003), (0.0250, mz - 0.016)], 0.0012, 0.0010)
        groove([(0.0, mz - 0.0165), (0.012, mz - 0.0160)], 0.0018, 0.0008)
        for shift in (-0.016, -0.008, 0.0, 0.008, 0.016):  # around thin lips
            groove([(abs(shift), mz + 0.007), (abs(shift) * 1.1, mz + 0.014)], 0.0006, 0.0004)
        lips = np.exp(-((p[..., 0] / 0.027) ** 4 + ((z - mz) / 0.0062) ** 4))
        result = mix(result, LIPS, 0.6 * lips)
        front = p[..., 1] < self.marks["mouth"][1] + 0.12
        line = mz + 0.010 + 0.55 * np.maximum(x - 0.022, 0)
        beard = front * (1 - smoothstep(line - 0.004, line + 0.012, z)) * (1 - 0.9 * lips) * smoothstep(1.500, 1.525, z)
        hairs = smoothstep(-0.35, 0.35, noise(p * (900, 900, 260), 51))
        result = mix(result, HAIR * (0.55 + 0.35 * hairs)[..., None], beard * (0.34 + 0.34 * hairs))
        height += 0.0006 * beard * hairs
        arch = ez + 0.0185 + 0.004 * np.sin(np.clip((x - 0.012) / 0.038, 0, 1) * np.pi)
        brow = np.exp(-((z - arch) / 0.0042) ** 2) * smoothstep(0.008, 0.014, x) * (1 - smoothstep(0.042, 0.052, x))
        strands = smoothstep(-0.3, 0.3, noise(p * (330, 330, 900), 52))
        result = mix(result, HAIR * (0.62 + 0.30 * strands)[..., None], brow * (0.45 + 0.5 * strands))
        height += 0.0011 * brow * strands
        self.colour[cut] = self.shaded(result * (1 + 0.04 * fine + 0.03 * middle)[..., None], free, bulge, 0.30, 1.0)
        self.emboss(cut, height)

    def hand(self, name):
        cut, _, _ = self.region(name)
        p, free, bulge, nail = self.place[cut], self.open[cut], self.bulge[cut], self.nail[cut]
        result, height = self.skin(p, 0.40)
        vein = 0.6 * np.exp(-(noise(p * (70, 26, 26), 61) / 0.09) ** 2) * smoothstep(0.0, 0.05, 0.03 + p[..., 2] - 1.06)
        result = mix(result, VEIN, 0.75 * vein)
        height += 0.0005 * vein
        result = result * (1 + 1.6 * np.minimum(bulge, 0))[..., None]  # dirt in the creases
        result = mix(result, NAIL * 0.72, nail)
        self.colour[cut] = self.shaded(result, free, bulge, 0.36, 1.0)
        self.emboss(cut, HAND_RELIEF * height * (1 - nail))

    def eye(self):
        cut, across, up = self.region("eye")
        x, y = across * 2 - 1, up * 2 - 1
        far, turn = np.hypot(x, y), np.arctan2(y, x)
        grain = noise(np.stack([np.cos(turn) * 9, np.sin(turn) * 9, far * 3], -1), 71)
        result = mix(np.tile(SCLERA, (*far.shape, 1)), SOCKET, smoothstep(0.45, 0.95, far) * 0.8)
        iris = np.tile(IRIS, (*far.shape, 1)) * (1 + 0.22 * grain)[..., None]
        iris = mix(iris, IRIS * 0.35, smoothstep(0.30, 0.43, far))  # its dark rim
        result = mix(result, iris, 1 - smoothstep(0.40, 0.45, far))
        result = mix(result, PUPIL, 1 - smoothstep(0.12, 0.17, far))
        lid = smoothstep(0.05, 0.55, y)  # the shadow of the upper lid
        self.colour[cut] = result * (1 - 0.55 * lid)[..., None]

    def leather(self, name, base=LEATHER):
        cut, across, up = self.region(name)
        p, free, bulge = self.place[cut], self.open[cut], self.bulge[cut]
        broad, middle, fine = layers(p, 11, 3, 81), layers(p, 60, 3, 82), layers(p, 260, 2, 83)
        result = np.tile(base, (*up.shape, 1)) * (1 + 0.18 * broad + 0.10 * middle + 0.08 * fine)[..., None]
        result = mix(result, WORN_LEATHER, 0.06 + 0.8 * bulge + 0.22 * smoothstep(0.1, 0.9, middle + 0.4 * fine))
        return cut, across, up, result, 0.0002 * middle + 0.0002 * fine, free, bulge

    def leg(self):
        cut, across, up, result, height, free, bulge = self.leather("leg")
        p = self.place[cut]
        wool = colour("#2C2822") * (1 + 0.25 * layers(p, 40, 3, 91))[..., None]
        trousers = smoothstep(0.762, 0.770, up)
        result = mix(result, wool, trousers)
        for place in (0.735, 0.62, 0.505):  # straps around the shaft
            strap = 1 - smoothstep(0.012, 0.015, np.abs(up - place - 0.012 * np.sin(across * 2 * np.pi)))
            result = mix(result, LEATHER * 0.62, strap)
            height += 0.003 * strap
        sole = 1 - smoothstep(0.010, 0.014, p[..., 2])
        result = mix(result, SOOT * 0.8, sole)
        dirt = 1 - smoothstep(0.0, 0.30, p[..., 2] - 0.06 * layers(p, 20, 3, 92))
        result = mix(result, DUST * 0.75, 0.50 * dirt)
        self.colour[cut] = self.shaded(result, free, bulge, 0.35)
        self.emboss(cut, height)

    def belt(self):
        cut, across, up, result, height, _, _ = self.leather("belt")
        reach = across * 0.47  # metres from the middle of the front
        stitch = (np.abs(np.abs(up - 0.5) - 0.34) < 0.03) & ((reach / 0.009) % 1 < 0.6)
        result = mix(result, WORN_LEATHER * 1.1, stitch * 0.5)
        result = result * (1 - 0.45 * smoothstep(0.34, 0.5, np.abs(up - 0.5)))[..., None]
        frame = (reach < 0.030) & ~((reach < 0.021) & (np.abs(up - 0.5) < 0.30))
        beside = ((reach / 0.045) % 1 - 0.5) * 0.045  # studs, one every 4.5 cm
        stud = (np.maximum(np.abs(beside), np.abs(up - 0.5) * 0.05) < 0.0042) & (reach > 0.045)
        metal = np.maximum(frame, stud).astype(float)
        result = mix(result, BRONZE * (0.95 + 0.25 * layers(self.place[cut], 120, 2, 95))[..., None], metal)
        self.colour[cut] = np.clip(result, 0, 1)
        self.emboss(cut, height + 0.0016 * metal)

    def strap(self):
        cut, across, up, result, height, _, _ = self.leather("strap")
        hole = (np.abs((across * 12) % 1 - 0.5) < 0.14) & (np.abs(up - 0.5) < 0.09) & (across < 0.6)
        result = mix(result, SOOT * 0.5, hole)
        result = result * (1 - 0.5 * smoothstep(0.36, 0.5, np.abs(up - 0.5)))[..., None]
        self.colour[cut] = np.clip(result * (0.72 + 0.28 * smoothstep(0, 0.25, 1 - across))[..., None], 0, 1)
        self.emboss(cut, height)

    def pouch(self):
        cut, across, up, result, height, _, _ = self.leather("pouch", LEATHER * 1.15)
        edge = 0.42 + 0.10 * np.cos(across * 4 * np.pi)
        flap = smoothstep(edge - 0.01, edge + 0.01, up)
        result = result * (1 - 0.45 * np.exp(-((up - edge + 0.03) / 0.03) ** 2))[..., None]
        result = mix(result, WORN_LEATHER, 0.35 * np.exp(-((up - edge - 0.02) / 0.012) ** 2))
        clasp = (np.abs(across % 0.5 - 0.0) < 0.022) & (np.abs(up - 0.36) < 0.05)
        result = mix(result, BRONZE, clasp)
        self.colour[cut] = np.clip(result * (0.6 + 0.4 * smoothstep(0.0, 0.6, up))[..., None], 0, 1)
        self.emboss(cut, height + 0.002 * flap)

    def pictures(self):
        """The finished colour and normal pictures, both 0 to 1."""
        slopes = np.clip(self.relief, -1.2, 1.2)
        normal = self.normal.copy()
        normal[..., 2] = np.maximum(normal[..., 2], 0.15)
        normal[..., :2] += slopes * normal[..., 2:]
        normal /= np.linalg.norm(normal, axis=-1)[..., None]
        return np.clip(self.colour, 0, 1), normal * 0.5 + 0.5
