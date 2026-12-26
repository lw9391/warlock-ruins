"""What the warlock does with the staff and with the flask, made here from nothing: the three spells and
the drink. No clip of a pack goes into them.

Every gesture begins and ends as `idle` stands, with both feet where they are. While walking only the
part above the waist is shown (render/heroes/acts.ts), so no hand may need the legs to get somewhere.

How long they last, and when the spell leaves the staff, are the rules' numbers. If those change, change
the keys here too: tests/gestures.test.ts says so.

    ember   0.35 s  drawn back over the shoulder like a spear, and thrust ahead
    force   0.45 s  swung out to the right, and swept from there round to the left
    frost   0.6 s   raised with both hands, and rammed into the ground
    heal    1.1 s   the flask from the belt to the mouth, the sip, and back

Directions and places are seen from where the player stands: X left, Y back, Z up. Turns are in degrees:
`twist` to the left, `bend` forwards, `side` to the left.
"""

import math

from body import ARMS, BACK, Body, Curve, FPS, frame, SIDES, smooth, turn, X, Y, Z
from mathutils import Quaternion, Vector

# How much of the trunk's turning each bone has, from below. Neck and head turn less, since the eyes
# stay on what is aimed at.
SHARES = {"spine_01": 0.35, "spine_02": 0.7, "spine_03": 1.0, "neck_01": 0.6, "head": 0.25}
# Seconds in which what is special to `idle` fades out after the start, and in before the end.
SETTLES = 0.16

# seconds    how long the clip is
# hips       metres from where they are in `idle`
# pelvis     how far the hips are twisted
# trunk      (twist, bend, side) of the chest
# chin       how far the head is lifted
# heel       how far the right heel is lifted
# hand_r, hand_l      places of the wrists, in metres
# elbow_r, elbow_l    where the elbows point
# staff      the way the staff points
# fist       how far the left hand is closed: 0 as in `idle`, 1 around something
# held       the way that what the left hand holds points, and for how much of it that counts
GESTURES = {
    "ember": {
        "seconds": 0.9,
        "hips": [(0.2, (-0.03, 0.09, -0.06)), (0.29, (-0.03, 0.1, -0.07)), (0.38, (0.02, -0.13, -0.1)),
                 (0.5, (0.02, -0.14, -0.1)), (0.7, (0, -0.04, -0.03))],
        "pelvis": [(0.22, -16), (0.3, -17), (0.38, 12), (0.52, 13), (0.72, 4)],
        "trunk": [(0.21, (-34, -5, 6)), (0.29, (-38, -6, 7)), (0.385, (24, 13, -3)), (0.5, (27, 15, -3)),
                  (0.7, (9, 5, 0))],
        "chin": [(0.28, 4), (0.4, 12), (0.52, 13), (0.72, 4)],
        "heel": [(0.28, 0), (0.39, 24), (0.52, 24), (0.7, 6)],
        "hand_r": [(0.1, (-0.46, -0.16, 1.24)), (0.2, (-0.44, 0.0, 1.4)), (0.29, (-0.42, 0.04, 1.42)),
                   (0.37, (-0.24, -0.6, 1.3)), (0.5, (-0.22, -0.62, 1.25)), (0.68, (-0.36, -0.36, 1.13))],
        "elbow_r": [(0.1, (-0.8, 0.5, 0)), (0.2, (-0.6, 0.6, 0.6)), (0.3, (-0.6, 0.6, 0.7)), (0.38, (-0.8, 0.2, 0.6)),
                    (0.52, (-0.8, 0.2, 0.5)), (0.7, (-0.8, 0.4, -0.3))],
        "staff": [(0.1, (0.05, -0.5, 0.9)), (0.2, (0.1, -1, 0.42)), (0.29, (0.12, -1, 0.28)),
                  (0.37, (0.03, -1, 0.2)), (0.5, (0.02, -1, 0.2)), (0.68, (0.04, -0.5, 0.9))],
        "hand_l": [(0.1, (0.3, -0.34, 1.08)), (0.2, (0.16, -0.5, 1.36)), (0.28, (0.14, -0.52, 1.4)),
                   (0.36, (0.34, -0.36, 1.2)), (0.46, (0.44, -0.06, 1.02)), (0.54, (0.44, 0.0, 1.0)),
                   (0.72, (0.35, -0.1, 0.92))],
        "elbow_l": [(0.2, (0.7, 0.2, -0.7)), (0.3, (0.7, 0.2, -0.7)), (0.46, (0.65, 0.65, -0.4)),
                    (0.56, (0.65, 0.65, -0.4))],
        "fist": [(0.1, -0.6), (0.3, -0.8), (0.42, 0.2), (0.6, 0.1)],
    },
    "force": {
        "seconds": 1.1,
        "hips": [(0.26, (-0.05, 0.08, -0.08)), (0.37, (-0.05, 0.09, -0.09)), (0.48, (0.02, -0.08, -0.1)),
                 (0.62, (0.04, -0.1, -0.08)), (0.86, (0, -0.02, -0.02))],
        "pelvis": [(0.27, -20), (0.37, -22), (0.48, 8), (0.6, 18), (0.86, 5)],
        "trunk": [(0.27, (-40, 6, -6)), (0.37, (-44, 7, -7)), (0.46, (4, 10, 0)), (0.56, (40, 9, 4)),
                  (0.64, (43, 8, 4)), (0.88, (13, 4, 0))],
        "chin": [(0.3, 4), (0.5, 8), (0.64, 8), (0.88, 2)],
        "heel": [(0.36, 0), (0.5, 22), (0.64, 26), (0.86, 6)],
        "hand_r": [(0.14, (-0.5, -0.2, 1.14)), (0.27, (-0.52, -0.1, 1.14)), (0.37, (-0.53, -0.07, 1.14)),
                   (0.455, (-0.36, -0.53, 1.12)), (0.55, (-0.1, -0.55, 1.12)), (0.64, (-0.05, -0.52, 1.1)),
                   (0.86, (-0.3, -0.36, 1.1))],
        "elbow_r": [(0.27, (-0.6, 0.6, -0.3)), (0.38, (-0.6, 0.6, -0.1)), (0.46, (-0.8, 0.2, 0.5)),
                    (0.58, (-0.8, -0.3, 0.6)), (0.68, (-0.8, -0.2, 0.4)), (0.86, (-0.7, 0.2, -0.6))],
        "staff": [(0.14, (-0.4, -0.4, 0.8)), (0.27, (-0.85, 0.15, 0.62)), (0.37, (-0.9, 0.28, 0.58)),
                  (0.455, (-0.12, -1, 0.42)), (0.55, (0.62, -0.75, 0.45)), (0.64, (0.66, -0.62, 0.52)),
                  (0.86, (0.2, -0.3, 1))],
        "hand_l": [(0.16, (0.24, -0.4, 1.1)), (0.27, (0.02, -0.46, 1.2)), (0.38, (-0.02, -0.46, 1.22)),
                   (0.48, (0.38, -0.32, 1.22)), (0.6, (0.52, 0.02, 1.2)), (0.7, (0.48, 0.06, 1.1)),
                   (0.9, (0.34, -0.1, 0.92))],
        "elbow_l": [(0.27, (0.8, -0.2, -0.5)), (0.38, (0.8, -0.2, -0.5)), (0.5, (0.6, 0.6, -0.5)),
                    (0.66, (0.4, 0.7, -0.6))],
        "fist": [(0.2, -0.5), (0.4, -0.5), (0.6, -0.9), (0.85, 0)],
    },
    "frost": {
        "seconds": 1.4,
        "hips": [(0.3, (0, 0.05, -0.03)), (0.44, (0, 0.04, -0.03)), (0.59, (0, -0.1, -0.16)),
                 (0.68, (0, -0.11, -0.19)), (0.9, (0, -0.09, -0.15)), (1.16, (0, -0.02, -0.03))],
        "pelvis": [(0.3, -8), (0.44, -10), (0.6, 4), (0.9, 4), (1.16, 1)],
        "trunk": [(0.3, (-10, -9, 0)), (0.44, (-12, -13, 0)), (0.59, (4, 24, 0)), (0.68, (5, 28, 0)),
                  (0.9, (4, 23, 0)), (1.16, (1, 7, 0))],
        "chin": [(0.3, 6), (0.44, 10), (0.6, 14), (0.9, 12), (1.16, 3)],
        "heel": [(0.44, 0), (0.6, 20), (0.9, 18), (1.16, 3)],
        "hand_r": [(0.16, (-0.3, -0.36, 1.3)), (0.32, (-0.12, -0.36, 1.62)), (0.44, (-0.1, -0.34, 1.67)),
                   (0.59, (-0.1, -0.53, 1.055)), (0.66, (-0.1, -0.53, 1.05)), (0.9, (-0.1, -0.53, 1.055)),
                   (1.14, (-0.3, -0.36, 1.1))],
        "elbow_r": [(0.32, (-0.9, 0, -0.3)), (0.44, (-0.95, 0.1, -0.2)), (0.6, (-0.9, 0.2, -0.5)),
                    (0.9, (-0.9, 0.2, -0.5))],
        "staff": [(0.16, (0.12, -0.08, 1)), (0.32, (0.06, 0.1, 1)), (0.44, (0.04, 0.14, 1)),
                  (0.59, (0.02, -0.03, 1)), (0.68, (0.02, -0.03, 1)), (0.9, (0.02, -0.03, 1)),
                  (1.14, (0.04, -0.03, 1))],
        "hand_l": [(0.16, (0.22, -0.4, 1.06)), (0.32, (0.05, -0.36, 1.3)), (0.44, (0.04, -0.36, 1.33)),
                   (0.59, (0.06, -0.52, 0.83)), (0.66, (0.06, -0.52, 0.825)), (0.9, (0.06, -0.52, 0.83)),
                   (1.14, (0.26, -0.26, 0.86))],
        "elbow_l": [(0.32, (0.95, 0, -0.3)), (0.44, (0.95, 0, -0.3)), (0.6, (0.9, 0.3, -0.3)),
                    (0.9, (0.9, 0.3, -0.3))],
        "fist": [(0.16, -0.4), (0.3, 1), (0.9, 1), (1.06, -0.2), (1.25, 0)],
        "held": [(0.14, (0.1, -0.08, 1), 0), (0.3, (0.06, 0.1, 1), 1), (0.44, (0.04, 0.14, 1), 1),
                 (0.59, (0.02, -0.03, 1), 1), (0.9, (0.02, -0.03, 1), 1), (1.08, (0.04, -0.03, 1), 0)],
    },
    "heal": {
        "seconds": 1.6,
        "hips": [(0.25, (0.02, 0.01, -0.01)), (0.75, (0, 0.03, 0)), (1.12, (0, 0.04, 0)), (1.4, (0.01, 0.01, 0))],
        "pelvis": [(0.25, 5), (0.8, -3), (1.12, -3), (1.4, 3)],
        "trunk": [(0.22, (9, 4, 5)), (0.32, (8, 4, 5)), (0.72, (-4, -5, -2)), (1.0, (-5, -9, -2)),
                  (1.14, (-5, -9, -2)), (1.4, (6, 2, 3))],
        "chin": [(0.25, -12), (0.35, -10), (0.7, 8), (0.98, 22), (1.14, 22), (1.32, -4)],
        "heel": [(0.8, 0)],
        "hand_r": [(0.3, (-0.41, -0.2, 1.12)), (1.2, (-0.41, -0.2, 1.12))],
        "elbow_r": [(0.8, None)],
        "staff": [(0.8, (0.02, -0.04, 1))],
        "hand_l": [(0.12, (0.32, -0.06, 0.92)), (0.24, (0.27, -0.03, 0.99)), (0.32, (0.29, -0.06, 1.02)),
                   (0.5, (0.27, -0.33, 1.2)), (0.7, "mouth"), (0.95, "mouth"), (1.14, "mouth"),
                   (1.3, (0.27, -0.32, 1.2)), (1.43, (0.28, -0.05, 1.0)), (1.5, (0.29, -0.06, 0.96))],
        "elbow_l": [(0.24, (0.6, 0.8, 0)), (0.34, (0.6, 0.8, 0)), (0.6, (0.75, 0.1, -0.6)),
                    (0.95, (0.8, -0.1, -0.35)), (1.14, (0.8, -0.1, -0.35)), (1.42, (0.6, 0.8, 0))],
        "fist": [(0.14, -0.3), (0.26, 1), (1.42, 1), (1.52, 0)],
        # The neck of the flask.
        "held": [(0.14, (0, -0.4, 0.9), 0), (0.26, (0, -0.5, 0.9), 1), (0.5, (-0.1, -0.2, 1), 1),
                 (0.7, (-0.35, 0.6, 0.75), 1), (0.95, (-0.4, 1, -0.12), 1), (1.14, (-0.4, 1, -0.16), 1),
                 (1.3, (-0.1, -0.1, 1), 1), (1.42, (0, -0.5, 0.9), 1), (1.54, (0, -0.4, 0.9), 0)],
    },
}
# Where the wrist goes while drinking, from the start of the head bone.
MOUTH = Vector((0.1, -0.2, -0.05))
# How far the joints of an open hand are bent back from `idle`, as a share of the fist.
OPENS = 0.45


class Gesture(Body):
    """`idle` is the pose to start from and to end in, with the staff hand closed."""

    def __init__(self, rig, idle, table):
        super().__init__(rig)
        self.idle, self.idle_hips = idle
        self.seconds = long = table["seconds"]
        self.at = at = self.places(*idle)
        ends = lambda name, still: Curve([(0, still), *table[name], (long, still)])
        self.hips, self.pelvis = ends("hips", (0, 0, 0)), ends("pelvis", 0)
        self.trunk, self.chin = ends("trunk", (0, 0, 0)), ends("chin", 0)
        self.heel, self.fist = ends("heel", 0), ends("fist", 0)
        self.hands, self.elbows, self.mouth = {}, {}, None
        for s in SIDES:
            shoulder, elbow, wrist = (at[name] for name in ARMS[s])
            out = (elbow - (shoulder + wrist) / 2).normalized()
            keys = [(t, None if place == "mouth" else place) for t, place in table[f"hand_{s}"]]
            if any(place is None for _, place in keys):
                # Between the times at which it is at the mouth, the hand goes with the head.
                there = [t for t, place in keys if place is None]
                self.mouth = (there[0], there[-1])
                keys = [(t, at["head"] + MOUTH if place is None else place) for t, place in keys]
            self.hands[s] = Curve([(0, wrist), *keys, (long, wrist)])
            self.elbows[s] = Curve([(0, out), *((t, way or out) for t, way in table[f"elbow_{s}"]), (long, out)])
        self.staff = ends("staff", self.idle["hand_r"] @ self.grip["r"])
        held = table.get("held")
        self.held = held and (Curve([(t, way) for t, way, _ in held]), Curve([(t, share) for t, _, share in held]))
        # The right hand is closed around the staff. So is the left one, the other way round.
        self.closed = {}
        for name in rig.order:
            if name.endswith("_r") and name[-4] == "0":
                q = self.local(self.idle, name)
                self.closed[f"{name[:-1]}l"] = Quaternion((q.w, q.x, -q.y, -q.z))
        self.rest = {}
        turns, _ = self.pose(0)
        self.rest = {name: self.local(turns, name).inverted() @ self.local(self.idle, name)
                     for name in rig.order if rig.parent[name]}
        self.twists = {s: 0.0 for s in SIDES}

    def clip(self):
        poses = [self.pose(k / FPS) for k in range(round(self.seconds * FPS) + 1)]
        return [turns for turns, _ in poses], [hips for _, hips in poses]

    def pose(self, t):
        turns = {"Root": Quaternion()}
        twist, bend, side = self.trunk(t)
        round_hips = self.pelvis(t)
        turns["pelvis"] = turn(Z, round_hips) @ self.idle["pelvis"]
        for name, share in SHARES.items():
            more = (turn(Z, round_hips * (1 if name in BACK else 0.5) + twist * share)
                    @ turn(X, bend * share) @ turn(Y, side * share))
            if name in ("neck_01", "head"):
                more = more @ turn(X, -self.chin(t) * (0.4 if name == "neck_01" else 1))
            turns[name] = more @ self.idle[name]
        for s in SIDES:
            turns[f"clavicle_{s}"] = turns["spine_03"] @ self.local(self.idle, f"clavicle_{s}")
        hips = self.idle_hips + self.hips(t)
        for s in SIDES:
            self.leg(turns, hips, t, s)
            self.arm(turns, hips, t, s)
        fist = min(1, max(-1, self.fist(t)))
        for name in self.rig.order:
            if name in turns:
                continue
            parent = self.rig.parent[name]
            local = self.local(self.idle, name) if parent else Quaternion()
            if name in self.closed:
                closed = self.closed[name]
                # Opening is closing the other way, a little.
                goal = closed if fist >= 0 else local @ (local.inverted() @ closed).inverted()
                local = local.slerp(goal, fist if fist >= 0 else -fist * OPENS)
            turns[name] = turns[parent] @ local if parent else local
        if self.rest:
            calm = 1 - smooth(t / SETTLES) + smooth((t - self.seconds + SETTLES) / SETTLES)
            self.settle(turns, calm)
        return turns, hips

    def settle(self, turns, calm):
        """Adds what is special to `idle`, such as the twist of a thigh, bone by bone."""
        locals_ = {name: self.local(turns, name) for name in self.rest}
        for name in self.rig.order:
            if name in locals_:
                rest = self.rest[name] if self.rest[name].w >= 0 else -self.rest[name]
                turns[name] = turns[self.rig.parent[name]] @ locals_[name] @ Quaternion().slerp(rest, calm)

    def leg(self, turns, hips, t, s):
        """The foot stays. The ball of the right one, when its heel is lifted."""
        head = self.rig.head
        thigh, calf, foot, ball = (f"{name}_{s}" for name in ("thigh", "calf", "foot", "ball"))
        joint = hips + turns["pelvis"] @ (head[thigh] - head["pelvis"])
        axis = self.idle[foot] @ X
        axis.z = 0
        planted = Quaternion(axis.normalized(), math.radians(self.heel(t) if s == "r" else 0)) @ self.idle[foot]
        ankle = self.at[ball] - planted @ (head[ball] - head[foot])
        knee = self.at[calf] - (self.at[thigh] + self.at[foot]) / 2
        self.limb(turns, (thigh, calf, foot), joint, ankle, knee.normalized() * 0.3 - Y, self.hinge[f"leg_{s}"])
        turns[foot], turns[ball] = planted, self.idle[ball]

    def arm(self, turns, hips, t, s):
        head, names = self.rig.head, ARMS[s]
        _, lower, hand = names
        wrist = self.hands[s](t)
        if s == "l" and self.mouth:
            first, last = self.mouth
            near = smooth((t - first) / 0.2 + 1) * (1 - smooth((t - last) / 0.16))
            at = self.places({**self.idle, **turns}, hips)["head"]
            wrist = wrist.lerp(at + turns["head"] @ self.idle["head"].inverted() @ MOUTH, near)
        self.limb(turns, names, self.shoulder(turns, hips, s), wrist, self.elbows[s](t), self.hinge[f"arm_{s}"])
        along = head[hand] - head[lower]
        grips = lambda way: (frame(way, turns[lower] @ along) @ frame(self.grip[s], along).inverted())
        if s == "r":
            turns[hand] = grips(self.staff(t))
        else:
            turns[hand] = turns[lower] @ self.local(self.idle, hand)
            if self.held:
                way, share = self.held
                turns[hand] = turns[hand].slerp(grips(way(t)), min(1, max(0, share(t))))
        self.twist(turns, s)
