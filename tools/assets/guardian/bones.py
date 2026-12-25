"""The bones of the guardian at rest: its head on the plinth, both hands flat on the floor. No bone
is turned at rest. Places are (side, forward, up) in metres; its left is the positive side.

Everything is modelled in the size of the first sketch. `placed` makes it as large as the player has
to see it, at the very end: so the strength of a crack or the depth of a line keeps its measure."""

import numpy as np

CREST = 7
# The middle of the left palm. The other hand is its mirror image.
PALM = np.array([2.35, 1.30, 0.155])
# How much larger head and hands are in the game, and where the middle of the left palm lies there.
HEAD_SIZE, HAND_SIZE = 1.55, 1.3
HAND_AT = np.array([3.25, 1.90])
# The two bowls of fire at the front corners of the plinth: the left one, and its flames as foot
# (from the middle of the bowl), tip (from the foot) and width.
BOWL = np.array([0.95, 0.90, 0.38])
FLAMES = {
    "flame_1": ((-0.02, -0.03, 0.0), (0.03, -0.02, 0.86), 0.155),
    "flame_2": ((0.12, 0.09, 0.0), (0.05, 0.03, 0.55), 0.105),
    "flame_3": ((-0.12, 0.10, 0.0), (-0.05, 0.04, 0.46), 0.095),
}
FINGERS = {
    # first joint seen from the middle of the palm, the way it points, lengths of the three stones, half width
    "index": ((-0.285, 0.395, 0.012), (-0.05, 1, 0), (0.300, 0.240, 0.230), 0.088),
    "middle": ((-0.095, 0.425, 0.022), (0.00, 1, 0), (0.325, 0.255, 0.240), 0.091),
    "ring": ((0.095, 0.405, 0.015), (0.05, 1, 0), (0.300, 0.240, 0.230), 0.086),
    "little": ((0.280, 0.345, 0.000), (0.14, 1, 0), (0.230, 0.185, 0.185), 0.076),
    "thumb": ((-0.365, -0.060, -0.030), (-0.66, 0.75, 0), (0.260, 0.215, 0.195), 0.095),
}
EDGE = np.array([0.27, 0.02, 0.0])
WRIST = np.array([0.0, -0.40, 0.0])

HEAD = {
    "base": (None, (0, -0.30, 0.0)),
    "neck_1": ("base", (0, -0.30, 0.26)),
    "neck_2": ("neck_1", (0, -0.30, 0.46)),
    "head": (None, (0, -0.10, 1.30)),
    "jaw": ("head", (0, -0.05, 1.40)),
    "lid_l": ("head", (0.42, 0.80, 2.10)),
    "lid_r": ("head", (-0.42, 0.80, 2.10)),
    # The three plates of the mask, each at the edge on which it opens.
    "mask_brow": ("head", (0, 0.84, 2.46)),
    "mask_l": ("head", (0.80, 0.56, 1.70)),
    "mask_r": ("head", (-0.80, 0.56, 1.70)),
    # Cracks that lie inside of the plates until it is half beaten.
    "crack_brow": ("mask_brow", (0, 0.84, 2.46)),
    "crack_l": ("mask_l", (0.80, 0.56, 1.70)),
    "crack_r": ("mask_r", (-0.80, 0.56, 1.70)),
    "ear_l": ("head", (0.90, -0.05, 1.80)),
    "ear_r": ("head", (-0.90, -0.05, 1.80)),
    # From the middle outwards, left before right.
    "crest_1": ("head", (0.00, 0.54, 2.74)),
    "crest_2": ("head", (0.42, 0.40, 2.74)),
    "crest_3": ("head", (-0.42, 0.40, 2.74)),
    "crest_4": ("head", (0.80, 0.14, 2.62)),
    "crest_5": ("head", (-0.80, 0.14, 2.62)),
    "crest_6": ("head", (0.95, -0.22, 2.40)),
    "crest_7": ("head", (-0.95, -0.22, 2.40)),
}


for _letter, _sign in (("l", 1), ("r", -1)):
    for _name, (_foot, _, _) in FLAMES.items():
        HEAD[f"{_name}_{_letter}"] = ("base", tuple((BOWL + _foot) * [_sign, 1, 1]))


def placed(bone, p):
    """Where a point lies in the game, for a bone of the head or of the left hand."""
    p = np.asarray(p, float)
    if bone in HEAD:
        return p * HEAD_SIZE
    return (p - [PALM[0], PALM[1], 0]) * HAND_SIZE + [HAND_AT[0], HAND_AT[1], 0]


def finger(name):
    """The joints of a finger of the left hand and its tip, and the way it points."""
    start, way, lengths, _ = FINGERS[name]
    way = np.array(way, float) / np.linalg.norm(way)
    places = [PALM + start]
    for length in lengths:
        places.append(places[-1] + way * length)
    return places, way


def bones():
    """Every bone after its parent: (name, parent, place)."""
    rows = [(name, parent, placed(name, at)) for name, (parent, at) in HEAD.items()]
    for letter, sign in (("l", 1), ("r", -1)):
        turn = np.array([sign, 1, 1])
        palm = f"palm_{letter}"
        rows += [(palm, None, placed("palm", PALM) * turn), (f"edge_{letter}", palm, placed("edge", PALM + EDGE) * turn),
                 (f"wrist_{letter}", palm, placed("wrist", PALM + WRIST) * turn)]
        for name in FINGERS:
            parent = palm
            for i, place in enumerate(finger(name)[0][:3], 1):
                bone = f"{name}_{i}_{letter}"
                rows.append((bone, parent, placed(name, place) * turn))
                parent = bone
    return rows
