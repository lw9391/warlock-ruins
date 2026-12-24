"""The man under the robe: what the cloth lies on, and the hands, legs and boots that show."""

import numpy as np

from shape import (HEAD, TAIL, along, bump, capsule, cut, ellipsoid, flat_capsule, join, noise,
                   smoothstep, unit)

# Where the eyes are: a crown at 1.79 m, and the neck of the sculpted head on the bone `neck_01`.
HEAD_AT = np.array([0.0, -0.055, 1.685])

FINGERS = ("index", "middle", "ring", "pinky")
# Radii at the knuckle, the two joints and the tip.
FINGER_RADII = {
    "index": (0.0098, 0.0086, 0.0075, 0.0060), "middle": (0.0100, 0.0088, 0.0077, 0.0062),
    "ring": (0.0095, 0.0083, 0.0072, 0.0058), "pinky": (0.0083, 0.0071, 0.0062, 0.0050),
}
THUMB_RADII = (0.0135, 0.0110, 0.0100, 0.0070)

WRIST, ELBOW = HEAD["hand_l"], HEAD["lowerarm_l"]
_along_hand = unit(HEAD["middle_01_l"] - WRIST)
_across_hand = HEAD["index_01_l"] - HEAD["pinky_01_l"]
_across_hand = unit(_across_hand - _along_hand * (_across_hand @ _along_hand))
BACK_OF_HAND = np.cross(_along_hand, _across_hand)
if (TAIL["middle_03_l"] - HEAD["middle_01_l"]) @ BACK_OF_HAND > 0:
    BACK_OF_HAND = -BACK_OF_HAND
HAND_AXES = np.stack([_across_hand, _along_hand, BACK_OF_HAND])


def finger_joints(finger):
    return [HEAD[f"{finger}_0{i}_l"] for i in (1, 2, 3)] + [TAIL[f"{finger}_03_l"]]


def back_of(joints, i):
    """The direction from a finger bone towards the back of the finger."""
    line = unit(joints[i + 1] - joints[i])
    return unit(BACK_OF_HAND - line * (BACK_OF_HAND @ line))


def digit(p, joints, radii, nail):
    """A finger or thumb: bones, thicker joints, creases, a pad and a nail."""
    d = capsule(p, joints[0], joints[1], radii[0], radii[1] * 0.93)
    d = join(d, capsule(p, joints[1], joints[2], radii[1] * 0.96, radii[2] * 0.95), 0.003)
    d = join(d, capsule(p, joints[2], joints[3], radii[2] * 0.97, radii[3]), 0.003)
    for i in (1, 2):
        back = back_of(joints, i)
        d = join(d, ellipsoid(p, joints[i] + back * radii[i] * 0.22, np.full(3, radii[i] * 0.93)), 0.004)
        line = unit(joints[i + 1] - joints[i])
        q = p - joints[i]
        lengthwise, height = q @ line, q @ back
        for offset in (-0.0032, 0.0, 0.0030):
            d += 0.00022 * bump(lengthwise - offset, 0.0008) * smoothstep(0.2, 0.8, height / radii[i])
        d += 0.0004 * bump(lengthwise, 0.0010) * smoothstep(0.1, 0.7, -height / radii[i])
    back = back_of(joints, 2)
    line = unit(joints[3] - joints[2])
    side = np.cross(line, back)
    d = join(d, ellipsoid(p, joints[3] - line * 0.006 - back * radii[3] * 0.25,
                          (radii[3] * 1.05, radii[3] * 1.5, radii[3] * 0.9), (side, line, back)), 0.004)
    # The nail: a thin plate over the last bone, set into a groove.
    q = (p - (joints[3] - line * nail * 0.42 + back * radii[3] * 0.62)) @ np.stack([side, line, back]).T
    plate = np.maximum(np.abs(q[..., 0]) / (radii[3] * 0.80), np.abs(q[..., 1]) / (nail * 0.55))
    over = smoothstep(-0.2, 0.3, q[..., 2] / radii[3])
    d += (0.0007 * bump((plate - 1.0), 0.14) - 0.0005 * smoothstep(1.0, 0.85, plate)) * over
    return d


def hand(p):
    """The left hand and wrist."""
    d = None
    for finger in FINGERS:
        knuckle = HEAD[f"{finger}_01_l"]
        root = WRIST + _across_hand * {"index": 0.013, "middle": 0.004, "ring": -0.005,
                                       "pinky": -0.013}[finger] + _along_hand * 0.012
        r = FINGER_RADII[finger][0]
        ray = flat_capsule(p, root, knuckle - BACK_OF_HAND * 0.002, 0.0125, r * 1.12, BACK_OF_HAND, 1.05)
        d = ray if d is None else join(d, ray, 0.014)
    d = join(d, ellipsoid(p, WRIST + _along_hand * 0.058 - BACK_OF_HAND * 0.006,
                          (0.034, 0.046, 0.0125), HAND_AXES), 0.012)
    thumb = finger_joints("thumb")
    d = join(d, capsule(p, WRIST + _across_hand * 0.012 + _along_hand * 0.012 - BACK_OF_HAND * 0.004,
                        thumb[0], 0.0125, THUMB_RADII[0]), 0.016)
    # The balls of the thumb and of the little finger.
    d = join(d, ellipsoid(p, (WRIST + thumb[0] + thumb[1]) / 3 + _along_hand * 0.018 - BACK_OF_HAND * 0.009,
                          (0.015, 0.027, 0.013), HAND_AXES), 0.014)
    d = join(d, ellipsoid(p, WRIST + _along_hand * 0.042 - _across_hand * 0.022 - BACK_OF_HAND * 0.009,
                          (0.013, 0.032, 0.012), HAND_AXES), 0.012)
    d = cut(d, ellipsoid(p, WRIST + _along_hand * 0.064 - BACK_OF_HAND * 0.030,
                         (0.017, 0.030, 0.012), HAND_AXES), 0.012)
    digits = [digit(p, finger_joints(finger), FINGER_RADII[finger], 0.0125 if finger != "pinky" else 0.010)
              for finger in FINGERS]
    fingers = digits[0]
    for other in digits[1:]:
        fingers = join(fingers, other, 0.0012)
    d = join(d, fingers, 0.007)
    d = join(d, digit(p, thumb, THUMB_RADII, 0.0145), 0.009)
    # Webs of skin between the knuckles.
    for a, b in zip(FINGERS, FINGERS[1:]):
        middle = (HEAD[f"{a}_01_l"] + HEAD[f"{b}_01_l"]) / 2 - BACK_OF_HAND * 0.003
        d = join(d, ellipsoid(p, middle, (0.009, 0.011, 0.0055), HAND_AXES), 0.006)
    # Knuckles, tendons and veins of a thin old hand.
    for finger in FINGERS:
        knuckle = HEAD[f"{finger}_01_l"]
        r = FINGER_RADII[finger][0]
        d = join(d, ellipsoid(p, knuckle + BACK_OF_HAND * r * 0.42, np.array((0.80, 0.95, 0.72)) * r, HAND_AXES), 0.004)
        root = WRIST + BACK_OF_HAND * 0.012 + _along_hand * 0.012
        _, away = along(p, root, knuckle + BACK_OF_HAND * r * 0.9)
        d -= 0.0013 * bump(away, 0.0042)
    above = smoothstep(0.0, 0.01, (p - WRIST) @ BACK_OF_HAND)
    bend = 0.0018 * np.sin((p - WRIST) @ _along_hand * 95)
    for a, b in ((0.012, 0.020), (-0.004, -0.008), (-0.014, -0.020)):
        start = WRIST + _across_hand * a + _along_hand * 0.015
        q = (p - start) @ HAND_AXES.T
        slope = (b - a) / 0.07
        d -= 0.0007 * bump(q[..., 0] - slope * q[..., 1] - bend, 0.0018) * above * bump(q[..., 1] - 0.04, 0.035)
    # Lines of the palm.
    q = (p - WRIST) @ HAND_AXES.T
    under = smoothstep(0.004, 0.012, -q[..., 2])
    for place, slope in ((0.082, 0.25), (0.070, -0.15), (0.045, 0.9)):
        d += 0.0008 * bump(q[..., 1] - place - slope * q[..., 0], 0.0012) * under * bump(q[..., 0], 0.03)
    return join(d, flat_capsule(p, WRIST, ELBOW, 0.0245, 0.040, BACK_OF_HAND, 1.22), 0.016)


WRAP_TOP, WRAP_PITCH = 0.62, 0.021  # share of the forearm that is wrapped; metres from turn to turn


def wrap_turns(p):
    """Position along the forearm (0 at the wrist) and the count of turns of the linen strip."""
    line = ELBOW - WRIST
    length = np.linalg.norm(line)
    way = unit(line)
    q = p - WRIST
    lengthwise = q @ way
    angle = np.arctan2(q @ np.cross(way, BACK_OF_HAND), q @ BACK_OF_HAND)
    wobble = 0.10 * np.sin(2 * angle + 1.0) + 0.12 * noise(p, 0.05, 2)
    return lengthwise / length, lengthwise / WRAP_PITCH + angle / (2 * np.pi) + wobble


def wrapped_forearm(p):
    """The forearm in strips of old linen, from the heel of the hand to under the sleeve."""
    d = flat_capsule(p, WRIST + _along_hand * 0.004, ELBOW, 0.0270, 0.043, BACK_OF_HAND, 1.20)
    _, turns = wrap_turns(p)
    step = turns % 1.0
    d -= 0.0022 * step + 0.0010 * bump(step - 0.92, 0.07)
    d += 0.0012 * bump((step + 0.5) % 1 - 0.5, 0.05)
    d -= 0.0005 * noise(p, 0.012, 2)
    way = unit(ELBOW - WRIST)
    lengthwise = (p - WRIST) @ way
    return np.maximum(np.maximum(d, -0.010 - lengthwise), lengthwise - WRAP_TOP * np.linalg.norm(ELBOW - WRIST))


ANKLE, BALL, TOE = HEAD["foot_l"], HEAD["ball_l"], TAIL["ball_l"]
KNEE = HEAD["calf_l"]
BOOT_TOP = 0.345


def boot(p):
    """The left boot: worn, soft leather, with a sole, a strap and folds at the ankle."""
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    shin = KNEE + (ANKLE - KNEE) * 0.45
    d = flat_capsule(p, ANKLE + [0, 0.004, 0.035], shin + [0, 0.012, 0], 0.044, 0.053, (1, 0, 0), 1.0)
    d = join(d, ellipsoid(p, ANKLE + [0, 0.018, -0.022], (0.036, 0.046, 0.050)), 0.03)
    d = join(d, capsule(p, ANKLE + [0, -0.02, -0.012], BALL + [0.002, 0.012, 0.030], 0.040, 0.037), 0.03)
    d = join(d, ellipsoid(p, BALL + [0.003, -0.018, 0.026], (0.047, 0.066, 0.033)), 0.025)
    d = join(d, ellipsoid(p, TOE + [0.002, 0.028, 0.022], (0.039, 0.045, 0.029)), 0.02)
    height = p @ np.array([0.0, 0.28, 0.96])
    for level, tilt, depth in ((0.088, 0.35, 0.0045), (0.112, -0.2, 0.0050), (0.140, 0.25, 0.0040),
                               (0.175, -0.15, 0.0025)):
        wave = level + tilt * (x - ANKLE[0]) + 0.006 * np.sin(y * 45 + level * 90)
        d += depth * bump(height - wave, 0.0085) - depth * 0.6 * bump(height - wave - 0.013, 0.009)
    # A crease where the toes bend.
    d += 0.0028 * bump(y - BALL[1] - 0.010 - 0.15 * (x - BALL[0]), 0.005) * smoothstep(0.03, 0.055, z)
    d -= 0.0008 * noise(p, 0.045, 2) + 0.0002 * noise(p, 0.006, 2)
    # Seam up the back, seam over the foot.
    d += 0.0012 * bump(x - ANKLE[0], 0.0022) * smoothstep(0.0, 0.03, y - ANKLE[1])
    d += 0.0010 * bump(y + 0.075 - 0.5 * np.abs(x - ANKLE[0]), 0.002) * smoothstep(0.045, 0.06, z)
    # The turned-down cuff.
    _, away = along(p, np.array([ANKLE[0], 0, 0.0]), np.array([ANKLE[0], 0, 0.5]))
    top = BOOT_TOP + 0.010 * np.sin(np.arctan2(y, x - ANKLE[0]) * 2 + 0.6)
    d -= 0.0055 * smoothstep(top - 0.062, top - 0.056, z)
    # A strap over the ankle.
    strap = np.abs(height - 0.122 - 0.10 * (-y))
    d = np.where(strap < 0.03, d - 0.0035 * smoothstep(0.0125, 0.0105, strap), d)
    d = np.maximum(d, z - top)
    # The sole follows the foot from above, a little wider, with a heel.
    foot = join(ellipsoid(p, [BALL[0] + 0.003, BALL[1] - 0.018, 0], (0.0465, 0.070, 9)),
                ellipsoid(p, [TOE[0] + 0.002, TOE[1] + 0.028, 0], (0.0385, 0.046, 9)), 0.02)
    foot = join(foot, ellipsoid(p, [ANKLE[0], ANKLE[1] + 0.022, 0], (0.0345, 0.046, 9)), 0.02)
    foot = join(foot, ellipsoid(p, [ANKLE[0] + 0.004, ANKLE[1] - 0.05, 0], (0.027, 0.09, 9)), 0.02)
    waist = 0.009 * bump(y - ANKLE[1] + 0.045, 0.022)
    sole = np.maximum(foot, np.abs(z - 0.009 - waist / 2) - 0.010 + waist / 2)
    return np.maximum(join(d, sole, 0.003), -z)


def trousers(p):
    shin = KNEE + (ANKLE - KNEE) * 0.55
    d = capsule(p, shin + [0, 0.012, 0], KNEE + [0, 0.008, 0.03], 0.047, 0.047)
    d -= 0.004 * noise(p * [0.6, 0.6, 1.6], 0.045, 2)
    return np.maximum(np.maximum(d, p[..., 2] - KNEE[2] - 0.05), BOOT_TOP - 0.05 - p[..., 2])


def torso(p):
    d = ellipsoid(p, (0, 0.004, 1.30), (0.168, 0.118, 0.200))
    d = join(d, ellipsoid(p, (0, 0.012, 1.10), (0.140, 0.100, 0.160)), 0.08)
    d = join(d, ellipsoid(p, (0, 0.002, 0.955), (0.165, 0.118, 0.125)), 0.08)
    for side in ("l", "r"):
        sign = 1 if side == "l" else -1
        shoulder = HEAD[f"upperarm_{side}"]
        d = join(d, capsule(p, (sign * 0.03, 0.012, 1.475), shoulder + [0, 0.012, 0.005], 0.050, 0.050), 0.05)
        d = join(d, ellipsoid(p, (sign * 0.085, 0.075, 1.35), (0.075, 0.045, 0.105)), 0.05)
    return join(d, capsule(p, (0, 0.010, 1.44), HEAD_AT + [0, 0.012, -0.05], 0.066, 0.055), 0.05)


def arm(p, side):
    a, b, c = HEAD[f"upperarm_{side}"], HEAD[f"lowerarm_{side}"], HEAD[f"hand_{side}"]
    d = join(ellipsoid(p, a, (0.056, 0.060, 0.062)), capsule(p, a, b, 0.052, 0.042), 0.03)
    return join(d, capsule(p, b, c, 0.043, 0.029), 0.02)


def body(p):
    """All of him, roughly, for the cloth to lie on."""
    d = join(torso(p), ellipsoid(p - HEAD_AT, (0, 0.006, 0.024), (0.080, 0.103, 0.096)), 0.03)
    d = join(d, ellipsoid(p - HEAD_AT, (0, -0.034, -0.045), (0.058, 0.062, 0.074)), 0.03)
    for side in ("l", "r"):
        d = join(d, arm(p, side), 0.04)
    return d
