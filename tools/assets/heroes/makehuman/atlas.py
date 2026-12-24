"""Where every part of the warlock lies in the 1024 x 1024 pictures: x, y, width, height from the top left."""

SIZE = 1024

RECTS = {
    "skirt": (4, 4, 1016, 396),
    "mantle": (4, 408, 620, 140),
    "hood": (632, 408, 388, 190),
    "torso": (4, 556, 480, 170),
    "sleeve": (492, 606, 290, 220),
    "face": (790, 606, 230, 280),
    "hand": (4, 734, 200, 200),
    "lining": (212, 734, 272, 120),  # inside of the hood, dark
    "inside": (212, 862, 130, 50),   # turned edges and the inside of the sleeves, darker away from the edge
    "leg": (212, 920, 272, 100),
    "belt": (492, 834, 290, 30),
    "strap": (492, 872, 200, 26),
    "wrist": (700, 872, 82, 40),
    "pouch": (492, 906, 120, 114),
    "eye": (620, 920, 64, 64),
}


def to_uv(name, across, up):
    """Texture coordinates of a place in a part's rectangle, both from 0 to 1, up from its bottom."""
    x, y, width, height = RECTS[name]
    return (x + 0.5 + across * (width - 1)) / SIZE, 1 - (y + height - 0.5 - up * (height - 1)) / SIZE
