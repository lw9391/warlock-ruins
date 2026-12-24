"""Where the movements come from: for each pack, the names of its bones and clips.

`bones`   Which bones of the pack drive a bone of ours. A list shares the turn between several.
          Names are compared without regard to case, spaces, dots, dashes and underscores.
`weapon`  A bone of the pack that points along what the right hand holds, or None.
`clips`   For each clip of ours:
    from      Name of the pack's clip, or several to play one after another.
    seconds   Use only this part of it, (start, end).
    reverse   Play it backwards.
    mirror    Swap left and right, so that a clip leaves the staff hand alone.
    ground    "feet": the lower foot stands where the pack's does (default).
              "body": the trunk touches the ground when it lies, for rolling and falling.
    in_place  Take out the hips' way over the ground, because the game moves the player. Always so
              for clips with a gait.
    adjust    Extra turns of bones in degrees around (sideways, back, up), after the pack's own.
    point     Directions (left, back, up) for bones, and how far each is turned there, from 0 to 1.
    staff     The direction of the staff, as far as the wrist bends. Left out: the pack's weapon.
    calm      How much of a bone's movement around its middle is kept, from 0 to 1.
    bob       How much of the hips' rise and fall is kept.
    lower     Metres to lower the hips by.
    gait      Only for walk, run and sprint, where the feet are locked to the ground:
        stride   Metres covered in one cycle of two steps. Left out: measured from the pack.
        contact  Share of the cycle that a foot is on the ground. Left out: measured.
        swing    How much of the feet's way through the air is kept, from 0 to 1.
        centre   Metres the middle of a foot's time on the ground lies behind the hips. As above.
"""

FINGERS = ("thumb", "index", "middle", "ring", "pinky")


def _both_sides(pairs, left, right):
    return {ours + ours_side: theirs + theirs_side
            for ours, theirs in pairs.items()
            for ours_side, theirs_side in (("_l", left), ("_r", right))}


# The packs know nothing of a staff as tall as its owner. While walking, the right arm carries it:
# the elbow at the side, the lower arm forward, the staff upright or tilted ahead.
def _carry(amount, tilt):
    return {"point": {"upperarm_r": ((-0.55, 0.2, -1), amount), "lowerarm_r": ((-0.45, -1, -0.15), amount)},
            "staff": (0.12, -tilt, 1)}


def _kaykit():
    # The pack's round figures hold their arms wide.
    arms = {"upperarm_l": (0, 36, 0), "lowerarm_l": (0, 12, 0)}
    return {
        "bones": {
            "pelvis": "hips",
            "spine_01": ["hips", "spine"], "spine_02": "spine", "spine_03": "chest",
            "neck_01": ["chest", "head"], "head": "head",
            "clavicle_l": "chest", "clavicle_r": "chest",
            **_both_sides({"upperarm": "upperarm", "lowerarm": "lowerarm", "hand": "hand",
                           "thigh": "upperleg", "calf": "lowerleg", "foot": "foot",
                           "ball": "toes"}, ".l", ".r"),
        },
        "weapon": "handslot.r",
        "clips": {
            "idle": {"from": "Idle", "adjust": arms, **_carry(0.9, 0.05)},
            "walk": {"from": "Walking_A", "bob": 0.3, "adjust": arms, **_carry(0.85, 0.2),
                     "gait": {"stride": 1.75, "contact": 0.6, "centre": 0.03, "swing": 0.6}},
            "run": {"from": "Running_B", "bob": 0.35, "adjust": arms, "lower": 0.03, **_carry(0.85, 0.7),
                    "gait": {"stride": 3.3, "contact": 0.27, "centre": 0.06}},
            "sprint": {"from": "Running_A", "bob": 0.2, "adjust": arms, "lower": 0.03, **_carry(0.85, 0.9),
                       "gait": {"stride": 4.1, "contact": 0.23, "centre": 0.08}},
            "roll": {"from": "Dodge_Forward", "ground": "body", "in_place": True},
            "roll-back": {"from": "Dodge_Backward", "ground": "body", "in_place": True},
            "cast": {"from": "Spellcast_Shoot", "adjust": arms},
            "sight": {"from": "Spellcast_Raise", "adjust": arms},
            "heal": {"from": "Use_Item", "mirror": True, **_carry(0.9, 0.05)},
            "hit": {"from": "Hit_A", "adjust": arms, **_carry(0.6, 0.3)},
            "death": {"from": "Death_A", "ground": "body"},
        },
    }


def _quaternius():
    """Written before the pack was here, from what is said about it. `--list` shows the real names."""
    fingers = {f"{finger}_0{k}": f"{finger}_0{k}" for finger in FINGERS for k in (1, 2, 3)}
    limbs = ("clavicle", "upperarm", "lowerarm", "hand", "thigh", "calf", "foot", "ball")
    return {
        "bones": {
            **{name: name for name in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head")},
            **_both_sides({**{name: name for name in limbs}, **fingers}, "_l", "_r"),
        },
        "weapon": None,
        "clips": {
            "idle": {"from": "Idle_Loop", **_carry(0.9, 0.05)},
            "walk": {"from": "Walk_Loop", "gait": {}, **_carry(0.85, 0.2)},
            "run": {"from": "Jog_Fwd_Loop", "gait": {}, **_carry(0.85, 0.7)},
            "sprint": {"from": "Sprint_Loop", "gait": {}, **_carry(0.85, 0.9)},
            "roll": {"from": "Roll", "ground": "body", "in_place": True},
            "roll-back": {"from": "Roll", "ground": "body", "in_place": True, "reverse": True},
            "cast": {"from": "Spell_Simple_Shoot"},
            "sight": {"from": ["Spell_Simple_Enter", "Spell_Simple_Idle_Loop", "Spell_Simple_Exit"]},
            "heal": {"from": "Interact"},
            "hit": {"from": "Hit_Chest"},
            "death": {"from": "Death01", "ground": "body"},
        },
    }


SOURCES = {"kaykit": _kaykit(), "quaternius": _quaternius()}
