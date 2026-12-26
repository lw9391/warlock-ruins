"""How the staff is carried while walking and running. The packs know nothing of a staff as tall as its
owner: here the right arm swings with the left leg, as arms do, and the staff goes with it, a little late,
because it is heavy.

Places are those of the wrist from the shoulder, in metres: X left, Y back, Z up.
"""

import math

from body import ARMS, Body, frame, turn, X
from mathutils import Vector

# ahead, down, behind    the wrist when the left foot lands, halfway, and when the right one does
# tilt       how far the staff leans ahead, in degrees: 0 is upright, 90 level
# swings     how far it goes up and down around that, in degrees
# late       share of the cycle by which it is behind the arm
CARRIES = {
    "walk": {"ahead": (-0.18, -0.3, -0.3), "down": (-0.2, -0.18, -0.36), "behind": (-0.2, -0.06, -0.37),
             "tilt": 16, "swings": 5, "late": 0.1},
    "brisk": {"ahead": (-0.15, -0.33, -0.29), "down": (-0.17, -0.15, -0.39), "behind": (-0.17, 0.02, -0.4),
              "tilt": 38, "swings": 7, "late": 0.1},
    "run": {"ahead": (-0.12, -0.34, -0.25), "down": (-0.15, -0.1, -0.42), "behind": (-0.18, 0.15, -0.37),
            "tilt": 68, "swings": 10, "late": 0.12},
    "sprint": {"ahead": (-0.1, -0.36, -0.17), "down": (-0.14, -0.1, -0.4), "behind": (-0.2, 0.23, -0.31),
               "tilt": 76, "swings": 13, "late": 0.12},
}
# Where the elbow points: back, and a little outwards.
ELBOW = Vector((-0.45, 0.9, -0.3))
# The staff points this far inwards, so that its other end stays clear of the robe behind.
INWARDS = 9


class Carrying(Body):
    def swing(self, name, poses, hips):
        """Moves the right arm of a gait whose first picture is the landing of the left foot, and whose last
        one is the first again."""
        carry = CARRIES[name]
        ahead, down, behind = (Vector(carry[key]) for key in ("ahead", "down", "behind"))
        upper, lower, hand = ARMS["r"]
        along = self.rig.head[hand] - self.rig.head[lower]
        for k, turns in enumerate(poses):
            cycle = 2 * math.pi * k / (len(poses) - 1)
            now, then = math.cos(cycle), math.cos(cycle - 2 * math.pi * carry["late"])
            place = down + (ahead - behind) * (now / 2) + (ahead + behind - down * 2) * (now * now / 2)
            shoulder = self.shoulder(turns, hips[k], "r")
            fingers = {bone: self.local(turns, bone) for bone in self.rig.order
                       if bone == "weapon_r" or bone.endswith("_r") and bone[-4] == "0"}
            self.limb(turns, ARMS["r"], shoulder, shoulder + place, ELBOW, self.hinge["arm_r"])
            way = turn(X, carry["tilt"] - carry["swings"] * then) @ Vector((0, 0, 1))
            way.x = math.tan(math.radians(INWARDS))
            turns[hand] = frame(way, turns[lower] @ along) @ frame(self.grip["r"], along).inverted()
            self.twist(turns, "r")
            for bone, local in fingers.items():
                turns[bone] = turns[self.rig.parent[bone]] @ local
