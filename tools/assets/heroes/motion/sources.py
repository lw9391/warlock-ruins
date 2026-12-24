"""Where the movements come from: for each pack, the names of its bones and clips.

`bones`   Which bone of the pack drives a bone of ours. Names are compared without regard to case,
          spaces, dots, dashes and underscores.
`stands`  A clip of the pack in which its body stands with both feet flat on the ground.
`clips`   For each clip of ours:
    from      Name of the pack's clip, or several to play one after another. Use clips without root
              motion: the game moves the player.
    times     Which moment of the pack is shown when: (seconds in our clip, seconds in the pack's),
              evenly in between. Left out: all of it, as fast as in the pack.
    swap      Change left and right over from the waist up.
    ground    "feet": the lower foot stands on the ground (default).
              "free": the body is as high as in the pack, for rolling and falling.
    leap      For "free": how much of the way above standing height is kept, from 0 to 1.
    point     Directions (left, back, up) for bones, and how far each is turned there, from 0 to 1.
    staff     The direction of the staff, as far as the wrist bends, or several: (seconds, direction).
              Left out: upright.
    loose     The staff turns in the hand where the wrist does not bend far enough. For moments in
              which nobody sees the grip, and a staff in the ground or the head would be worse.
    drink     How near the left hand is to the mouth: (seconds, share from 0 to 1).
    stance    Metres between the ankles, sideways: the middle of a gait, the start of other clips.
              People stand about as wide as their hips, and run nearly on one line.
    tread     How much of the feet's bending against the ground is kept, from 0 to 1.
    lean      How much the hips lean forward, as a share of what they do in the pack. The back follows
              by half, and the arms not at all.
    bob       How much of the hips' rise and fall is kept.
    gait      Only for walk, run and sprint, where the feet are locked to the ground:
        stride   Metres covered in one cycle of two steps. Left out: measured from the pack.
        contact  Share of the cycle that a foot is on the ground. Left out: measured.
        swing    How much of the feet's way forward and back is kept. More than 1 is a longer way.
        lift     How much of their way up is kept.
        centre   Metres the middle of a foot's time on the ground lies behind the hips. As above.
"""

FINGERS = ("thumb", "index", "middle", "ring", "pinky")
STANDING, WALKING, RUNNING, SPRINTING = 0.28, 0.15, 0.09, 0.07


# The packs know nothing of a staff as tall as its owner. While walking, the right arm carries it:
# the elbow at the side, the lower arm forward, the staff upright or tilted ahead.
def _carry(amount, tilt, **more):
    return {"point": {**more, "upperarm_r": ((-0.55, 0.2, -1), amount), "lowerarm_r": ((-0.45, -1, -0.15), amount)},
            "staff": (0.12, -tilt, 1)}


def _quaternius(clips):
    """The two Universal Animation Libraries of Quaternius have one skeleton, named like ours."""
    middle = ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head")
    limbs = ("clavicle", "upperarm", "lowerarm", "hand", "thigh", "calf", "foot", "ball")
    fingers = tuple(f"{finger}_0{k}" for finger in FINGERS for k in (1, 2, 3))
    sides = (f"{name}_{side}" for name in limbs + fingers for side in ("l", "r"))
    return {"bones": {name: name for name in (*middle, *sides)}, **clips}


_STAND = {"stance": STANDING}
# The pack's runners are athletes in trousers, who fly 2.5 m from one step to the next. In a long
# robe the steps are shorter and quicker, and the feet stay lower.
_ROBED = {"swing": 0.8, "lift": 0.3}
# Level and pointing ahead, the staff stays beside the body while that turns over.
_LEVEL = {"staff": (-0.05, -1, 0.15), "loose": True}

SOURCES = {
    "ual1": _quaternius({"stands": "Idle_Loop", "clips": {
        "idle": {"from": "Idle_Loop", **_STAND, **_carry(0.9, 0)},
        "walk": {"from": "Walk_Loop", "stance": WALKING, "gait": {"stride": 1.4, "swing": 1.2, "lift": 0.8}, **_carry(0.85, 0.2)},
        "run": {"from": "Jog_Fwd_Loop", "stance": RUNNING, "bob": 0.4, "lean": 0.4, "tread": 0.5, "gait": {"stride": 3.5, "contact": 0.26, "centre": 0.12, **_ROBED}, **_carry(0.85, 0.7)},
        "sprint": {"from": "Sprint_Loop", "stance": SPRINTING, "bob": 0.5, "lean": 0.3, "tread": 0.5, "gait": {"stride": 4.4, "contact": 0.19, "centre": 0.06, **_ROBED}, **_carry(0.85, 0.9)},
        # The pack's roll takes 1.5 s, of which the last 0.6 s are getting up: the game goes on to its
        # next movement from the crouch. The body is over from 0.1 to 0.35 s.
        "roll": {"from": "Roll", "ground": "free", "leap": 0.4, **_STAND, **_LEVEL,
                 "times": [(0, 0.12), (0.1, 0.32), (0.35, 0.64), (0.47, 0.8), (0.6, 0.92)]},
        # There is none backwards. Played backwards, this one goes over the back just as well.
        "roll-back": {"from": "Roll", "ground": "free", "leap": 0.4, **_STAND, **_LEVEL,
                      "times": [(0, 0.92), (0.12, 0.72), (0.37, 0.35), (0.5, 0.12), (0.6, 0)]},
        # The spell leaves the staff, so the pack's left hand becomes the right.
        "cast": {"from": ["Spell_Simple_Enter", "Spell_Simple_Shoot", "Spell_Simple_Exit"], "swap": True,
                 "times": [(0, 0.1), (0.14, 0.45), (0.3, 0.75), (0.45, 1.1), (0.8, 1.46)], **_STAND,
                 "staff": [(0, (0.1, 0, 1)), (0.14, (0, -0.7, 1)), (0.35, (0, -0.5, 1)), (0.7, (0.1, 0, 1))]},
        "sight": {"from": ["Spell_Simple_Enter", "Spell_Simple_Idle_Loop", "Spell_Simple_Exit"],
                  "times": [(0, 0), (0.45, 0.53), (1.2, 1.4), (1.21, 2.63), (1.6, 3.06)], **_STAND,
                  # The pack's hand points ahead. Raised, it does not look like a cast.
                  **_carry(0.9, 0, upperarm_l=((0.35, -1, 0.35), 0.7), lowerarm_l=((0, -0.5, 1), 0.7))},
        "hit": {"from": "Hit_Chest", **_STAND, **_carry(0.5, 0.1)},
        "death": {"from": "Death01", "ground": "free", "times": [(0, 0), (1.6, 2)], **_STAND,
                  "staff": [(0, (0.1, 0, 1)), (0.5, (-0.2, -0.3, 1)), (1, (-1, -0.4, 0.05))], "loose": True},
    }}),
    "ual2": _quaternius({"stands": "Idle_Lantern_Loop", "clips": {
        "heal": {"from": "Consume", "times": [(0, 0.1), (0.25, 0.4), (0.55, 0.9), (0.8, 1.3)], **_STAND,
                 "drink": [(0.05, 0), (0.25, 1), (0.55, 1), (0.78, 0)], **_carry(0.9, 0.05)},
    }}),
}
