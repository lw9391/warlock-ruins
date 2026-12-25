"""The warlock's roll backwards, made here from nothing: no clip of a pack goes into it.

How it goes, in seconds. The body is thrown back 4.5 m, so it is a low leap over the back rather than
a slow roll on a mat:

    0     stands as in `idle`
    0.10  the seat drops, the back rounds, the chin goes to the chest; the feet still push
    0.19  the seat touches the ground
    0.30  over the left shoulder, the head tucked to the right; the legs whip over
    0.36  the left hand pushes against the ground, beside the shoulder
    0.50  the left foot lands, far behind; the body still travels and rises over it
    0.60  the rules let go; the right foot lands
    0.82  stands as in `idle` again, both feet where they landed

The movement is written as curves through a few keys, worked out for every sixtieth of a second:
turn and bend of the trunk, height of the hips in the air, legs in the air, hands seen from the
shoulders. Three things are not written but follow. While the back is on the ground, the hips are
exactly as high as the back lies. Feet and hand that carry stand still on the ground, which passes
under the clip as fast as the rules and the picture of them move the body. And elbows and knees bend
only around their own hinge.

Angles are in degrees, places in metres: X left, Y back, Z up, as in Blender. A trunk that has turned
over by 90 lies on its back.
"""

import math

from mathutils import Matrix, Quaternion, Vector

FPS = 60
SECONDS = 0.82
SIDES = ("l", "r")
ARMS = {s: tuple(f"{name}_{s}" for name in ("upperarm", "lowerarm", "hand")) for s in SIDES}
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

# From game/tuning.ts (ROLL_TICKS, ROLL_SPEED), and CATCH_UP from render/heroes/carriage.ts. If one
# of them changes, feet slide, and tests/roll-back.test.ts says so.
ROLL_TICKS, FIRST_SPEED, LAST_SPEED, CATCH_UP = 36, 9.0, 6.0, 0.05

# The trunk. `over` turns it backwards, `aslant` puts the left shoulder lower than the right one while
# upside down, `round` bends the back, `chin` the neck and head, `aside` the head to the left.
OVER = [(0, 0), (0.05, 6), (0.12, 36), (0.16, 60), (0.2, 90), (0.24, 124), (0.28, 160), (0.32, 196),
        (0.36, 229), (0.4, 253),
        (0.44, 269), (0.5, 291), (0.56, 317), (0.62, 338), (0.7, 353), (0.78, 359), (0.82, 360)]
ASLANT = [(0, 0), (0.1, 0), (0.2, 10), (0.3, 32), (0.37, 30), (0.47, 8), (0.56, 0), (0.82, 0)]
FACING = [(0, 0), (0.12, -8), (0.3, -10), (0.45, 6), (0.55, 8), (0.7, 3), (0.82, 0)]
ROUND = [(0, 0), (0.05, 20), (0.12, 54), (0.2, 72), (0.3, 72), (0.38, 54), (0.45, 33), (0.54, 23),
         (0.62, 16), (0.72, 6), (0.82, 0)]
CHIN = [(0, 0), (0.05, 14), (0.12, 38), (0.2, 58), (0.3, 70), (0.4, 72), (0.46, 34), (0.52, -18),
        (0.57, -34), (0.63, -28), (0.7, -14), (0.82, 0)]
ASIDE = [(0, 0), (0.12, -6), (0.22, -26), (0.32, -38), (0.4, -32), (0.48, -4), (0.54, 0), (0.82, 0)]
# How the bend of the back is shared, from below, and that of neck and head.
BACK = {"spine_01": 0.28, "spine_02": 0.36, "spine_03": 0.36}
HEAD = {"neck_01": 0.5, "head": 0.5}
# The middle between the hip joints: metres back from where the rules have the player, and up while in
# the air. On the ground the back decides.
BEHIND = [(0, 0), (0.06, 0.05), (0.12, 0.12), (0.17, 0.14), (0.24, 0.06), (0.31, -0.03), (0.38, 0.02),
          (0.46, 0.12), (0.52, 0.14), (0.6, 0.08), (0.7, 0.02), (0.82, 0)]
HIGH = [(0, 0.91), (0.04, 0.86), (0.08, 0.72), (0.12, 0.54), (0.16, 0.34), (0.2, 0.17), (0.25, 0.15),
        (0.3, 0.36), (0.35, 0.58),
        (0.4, 0.69), (0.45, 0.67), (0.5, 0.62), (0.56, 0.61), (0.62, 0.68), (0.7, 0.81), (0.78, 0.9),
        (0.82, 0.91)]

# Legs in the air: bend of hip and knee, how far the knee goes outwards, and the pointing of the toes.
LEGS = {
    "l": {"hip": [(0, 40), (0.09, 50), (0.16, 80), (0.22, 104), (0.28, 98), (0.34, 80), (0.42, 52),
                  (0.5, 40), (0.6, 40), (0.82, 20)],
          "knee": [(0, 40), (0.09, 36), (0.16, 66), (0.22, 100), (0.28, 84), (0.34, 52), (0.42, 26),
                   (0.5, 16), (0.6, 30), (0.82, 20)],
          "out": [(0, 4), (0.15, 8), (0.3, 8), (0.5, 4), (0.82, 4)],
          "toes": [(0, 10), (0.12, 26), (0.22, 10), (0.36, 0), (0.46, -10), (0.82, 0)]},
    "r": {"hip": [(0, 30), (0.12, 36), (0.18, 70), (0.24, 102), (0.3, 102), (0.36, 86), (0.44, 68),
                  (0.52, 64), (0.6, 30), (0.82, 20)],
          "knee": [(0, 40), (0.12, 30), (0.18, 62), (0.24, 104), (0.3, 96), (0.36, 74), (0.44, 66),
                   (0.52, 78), (0.6, 30), (0.82, 20)],
          "out": [(0, 4), (0.15, 10), (0.3, 12), (0.5, 6), (0.82, 4)],
          "toes": [(0, 10), (0.14, 26), (0.24, 10), (0.38, 0), (0.5, 10), (0.82, 0)]},
}
# When each foot leaves the ground and lands. The heel comes up over the ball of the foot before, and
# goes down after.
LEAVES = {"l": 0.09, "r": 0.125}
LANDS = {"l": 0.5, "r": 0.6}
HEEL = {
    "l": [(0, 0), (0.03, 0), (0.09, 30), (0.3, 20), (0.5, 34), (0.56, 34), (0.64, 26), (0.74, 4),
          (0.78, 0), (0.82, 0)],
    "r": [(0, 0), (0.05, 0), (0.125, 36), (0.3, 20), (0.6, 40), (0.67, 22), (0.76, 0), (0.82, 0)],
}
# Seconds in which a foot goes over from standing to its curves, and back.
LETS_GO, REACHES = 0.09, 0.14

# Hands from their shoulders, and where the elbows point, both seen from the chest. The first and the
# last are those of `idle`.
HANDS = {
    "l": [(0.07, (0.04, -0.36, -0.2)), (0.13, (0.12, -0.32, -0.06)), (0.19, (0.24, -0.18, 0)),
          (0.25, (0.31, 0, 0.02)),
          (0.31, (0.32, -0.08, -0.04)), (0.37, (0.32, 0, 0)), (0.43, (0.22, -0.12, 0.26)),
          (0.5, (0.14, -0.3, 0.04)), (0.56, (0.12, -0.3, -0.22)), (0.66, (0.12, -0.2, -0.38))],
    "r": [(0.07, (0.02, -0.34, -0.2)), (0.14, (0.1, -0.38, -0.12)), (0.22, (0.12, -0.36, -0.06)),
          (0.3, (0.1, -0.36, 0)),
          (0.4, (0, -0.3, -0.05)), (0.5, (-0.06, -0.3, -0.18)), (0.6, (-0.1, -0.28, -0.24))],
}
ELBOWS = {
    "l": [(0.07, (0.8, 0.2, -0.6)), (0.14, (0.6, -0.5, -0.6)), (0.2, (0.2, -0.9, -0.4)),
          (0.3, (0.1, -1, -0.1)), (0.38, (0.5, -0.5, -0.6)), (0.44, (0.9, 0.1, -0.4)),
          (0.52, (0.9, 0.4, -0.3)), (0.64, (0.6, 0.6, -0.6))],
    "r": [(0.07, (-0.8, 0.2, -0.6)), (0.3, (-0.9, 0.1, -0.5)), (0.5, (-0.8, 0.4, -0.5)),
          (0.64, (-0.6, 0.6, -0.6))],
}
# The left hand is on the ground from the first to the last, this far to the left.
PUSHES, PUSH_SIDE = (0.3, 0.42), 0.32
# Which way the staff points, seen from the chest. Across the body it turns over with it, and its ends
# stay clear of the ground.
STAFF = [(0.06, (0.55, -0.35, 0.8)), (0.13, (1, -0.2, 0.25)), (0.22, (1, -0.05, 0)),
         (0.3, (1, 0.05, -0.5)), (0.36, (1, 0, -0.4)),
         (0.44, (1, 0.12, 0)), (0.52, (0.85, 0.1, 0.5)), (0.62, (0.35, -0.3, 1)), (0.72, (0.1, -0.45, 1))]

# How far the clothed body reaches from its bones: points on the back, in the resting pose.
BACK_POINTS = [
    ("pelvis", 0.1, 0.15, 0.92), ("pelvis", 0.15, 0.1, 0.92), ("pelvis", 0.13, 0.155, 1.0),
    ("spine_02", 0.13, 0.16, 1.12), ("spine_03", 0.14, 0.18, 1.25), ("spine_03", 0.13, 0.17, 1.35),
    ("spine_03", 0.1, 0.14, 1.46), ("spine_03", 0.2, 0.07, 1.46), ("spine_03", 0.22, 0.0, 1.5),
    ("neck_01", 0.05, 0.12, 1.56), ("head", 0.06, 0.15, 1.65), ("head", 0.06, 0.15, 1.78), ("head", 0.08, 0.06, 1.87),
    ("head", 0.08, -0.08, 1.87),
]
# How high the wrist is over a palm on the ground, and the foot at least over the ground in the air.
PALM, CLEAR = 0.085, 0.04
# Before it lands and after it leaves, a foot or hand goes no farther than this towards its place on
# the ground, which is still or already out of reach.
AHEAD = 0.14
# Limbs are never quite straight: over this last share of their length they give way.
GIVES = 0.06
# A hand bends back this far at most, in degrees.
WRIST = 72
# Metres within which lying on the ground and flying over it go over into each other.
SOFT = 0.03


class Curve:
    """A line through keys (seconds, value) without a jerk: its bend never jumps, and it starts and
    ends at rest."""

    def __init__(self, keys):
        self.at = [float(t) for t, _ in keys]
        first = keys[0][1]
        self.many = not isinstance(first, (int, float))
        values = [Vector(v) if self.many else Vector((v, 0, 0)) for _, v in keys]
        self.values, n = values, len(keys)
        gaps = [b - a for a, b in zip(self.at, self.at[1:])]
        # The slopes at the keys, from the condition that the bend is the same on both sides.
        low, mid, high, right = [0.0] * n, [1.0] * n, [0.0] * n, [Vector((0, 0, 0)) for _ in keys]
        for k in range(1, n - 1):
            a, b = gaps[k - 1], gaps[k]
            low[k], mid[k], high[k] = b, 2 * (a + b), a
            right[k] = 3 * ((values[k] - values[k - 1]) * (b / a) + (values[k + 1] - values[k]) * (a / b))
        for k in range(1, n):
            share = low[k] / mid[k - 1]
            mid[k] -= share * high[k - 1]
            right[k] = right[k] - right[k - 1] * share
        slopes = [right[-1] / mid[-1]]
        for k in range(n - 2, -1, -1):
            slopes.insert(0, (right[k] - slopes[0] * high[k]) / mid[k])
        self.slopes = slopes

    def __call__(self, t):
        t = min(self.at[-1], max(self.at[0], t))
        k = max(0, min(len(self.at) - 2, sum(1 for a in self.at if a <= t) - 1))
        gap = self.at[k + 1] - self.at[k]
        x = (t - self.at[k]) / gap
        value = (self.values[k] * (2 * x**3 - 3 * x**2 + 1) + self.slopes[k] * (gap * (x**3 - 2 * x**2 + x))
                 + self.values[k + 1] * (3 * x**2 - 2 * x**3) + self.slopes[k + 1] * (gap * (x**3 - x**2)))
        return value if self.many else value.x


def smooth(x):
    """From 0 to 1, starting and ending at rest and without a push."""
    x = min(1.0, max(0.0, x))
    return x * x * x * (10 - 15 * x + 6 * x * x)


def travel():
    """Metres that the body, as it is shown, has gone back over the ground in every picture."""
    behind, gone, found = 0.0, 0.0, [0.0]
    kept = math.exp(-1 / FPS / CATCH_UP)
    for tick in range(round(SECONDS * FPS)):
        speed = FIRST_SPEED + (LAST_SPEED - FIRST_SPEED) * tick / (ROLL_TICKS - 1) if tick < ROLL_TICKS else 0.0
        gone += speed / FPS
        behind = behind * kept + speed * (1 - kept) * CATCH_UP
        found.append(gone - behind)
    return found


def turn(axis, degrees):
    return Quaternion(axis, math.radians(degrees))


def frame(along, side):
    """A turn whose X is `along` and whose Y is as near to `side` as it can be."""
    x = along.normalized()
    y = (side - x * side.dot(x)).normalized()
    return Matrix((x, y, x.cross(y))).transposed().to_quaternion()


def higher(a, b):
    """The larger of two heights, with the corner between them rounded off."""
    near = max(0.0, SOFT - abs(a - b)) / SOFT
    return max(a, b) + near * near * near * SOFT / 6


class RollBack:
    """`rig` is the shared skeleton at rest, `idle` the pose to start from and to end in: the turn of
    every bone from rest, and the place of the hips."""

    def __init__(self, rig, idle):
        self.rig, (self.idle, self.idle_hips) = rig, idle
        head = rig.head
        self.travel = travel()
        self.seat = (head["thigh_l"] + head["thigh_r"]) / 2 - head["pelvis"]
        curves = lambda table: {name: Curve(keys) for name, keys in table.items()}
        self.over, self.aslant, self.facing = Curve(OVER), Curve(ASLANT), Curve(FACING)
        self.round, self.chin, self.aside = Curve(ROUND), Curve(CHIN), Curve(ASIDE)
        self.behind, self.high = Curve(BEHIND), Curve(HIGH)
        self.legs, self.heel = {s: curves(LEGS[s]) for s in SIDES}, curves(HEEL)
        at = self.places(self.idle, self.idle_hips)
        self.still = at
        chest = self.idle["spine_03"].inverted()
        ends = lambda first, keys: Curve([(0, first), *keys, (SECONDS, first)])
        self.hands, self.elbows, self.hinge = {}, {}, {}
        for s in SIDES:
            shoulder, elbow, wrist = (at[name] for name in ARMS[s])
            self.hands[s] = ends(chest @ (wrist - shoulder), HANDS[s])
            self.elbows[s] = ends(chest @ (elbow - (shoulder + wrist) / 2).normalized(), ELBOWS[s])
            a, b, c = (head[name] for name in ARMS[s])
            self.hinge[f"arm_{s}"] = (b - a).cross(c - b).normalized()
            self.hinge[f"leg_{s}"] = X.copy()
        # The palm lies on the side of the thumb.
        palm = (head["index_01_l"] - head["pinky_01_l"]).cross(head["middle_01_l"] - head["hand_l"])
        self.palm = palm if palm.dot(head["thumb_02_l"] - head["middle_01_l"]) > 0 else -palm
        self.grip = (head["index_01_r"] - head["pinky_01_r"]).normalized()
        self.staff = ends(chest @ self.idle["hand_r"] @ self.grip, STAFF)
        # The hand pushes where the shoulder passes over it halfway through.
        middle = sum(PUSHES) / 2
        turns = self.trunk(middle, 0)
        shoulder = self.shoulder(turns, self.lay(turns, middle, 0), "l")
        self.push = shoulder.y + self.gone(middle)
        fingers = head["middle_01_l"] - head["hand_l"]
        self.palm_down = frame(Vector((0.7, -1, 0)), -Z) @ frame(fingers, self.palm).inverted()
        # How the hand lies in the forearm while it pushes.
        self.pushing, self.rest, self.twists = Quaternion(), {}, {s: 0.0 for s in SIDES}
        shoulder.y = self.push - self.gone(middle)
        wrist = Vector((PUSH_SIDE, shoulder.y, PALM))
        self.limb(turns, ARMS["l"], shoulder, wrist, self.pole(turns, middle, "l", 1), self.hinge["arm_l"])
        self.pushing = turns["lowerarm_l"].inverted() @ self.palm_down
        # What `idle` does that these curves cannot say, such as the twist of a thigh. It fades out
        # after the start, and in before the end.
        turns, _ = self.pose(0)
        self.rest = {name: self.local(turns, name).inverted() @ self.local(self.idle, name)
                     for name in rig.order if rig.parent[name]}

    def clip(self):
        poses = [self.pose(k) for k in range(len(self.travel))]
        return [turns for turns, _ in poses], [hips for _, hips in poses]

    def gone(self, t):
        """Metres that the ground has passed under the body until a moment."""
        k = min(len(self.travel) - 2, int(t * FPS))
        return self.travel[k] + (self.travel[k + 1] - self.travel[k]) * (t * FPS - k)

    def passed(self, t, first, last):
        """The same for something that stands on the ground from `first` to `last`. Before and after, it
        goes with the ground for a bit, and then less and less."""
        stood = self.gone(min(last, max(first, t)))
        more = self.gone(t) - stood
        return stood + math.copysign(AHEAD * (1 - math.exp(-abs(more) / AHEAD)), more)

    def local(self, turns, name):
        return turns[self.rig.parent[name]].inverted() @ turns[name]

    def places(self, turns, hips):
        """Where every bone starts."""
        head, found = self.rig.head, {}
        for name in self.rig.order:
            parent = self.rig.parent[name]
            if name == "pelvis":
                found[name] = hips
            else:
                found[name] = found[parent] + turns[parent] @ (head[name] - head[parent]) if parent else head[name]
        return found

    def pose(self, k):
        t = k / FPS
        # How much of `idle` is still in the trunk.
        calm = 1 - smooth(t / 0.1) + smooth((t - 0.58) / (SECONDS - 0.58))
        turns = self.trunk(t, calm)
        hips = self.lay(turns, t, calm)
        for s in SIDES:
            self.leg(turns, hips, t, s)
            self.arm(turns, hips, t, s)
        for name in self.rig.order:
            if name not in turns:
                parent = self.rig.parent[name]
                turns[name] = turns[parent] @ self.local(self.idle, name) if parent else Quaternion()
        if self.rest:
            self.settle(turns, calm)
        return turns, hips

    def settle(self, turns, calm):
        """Adds what is special to `idle`, bone by bone."""
        locals_ = {name: self.local(turns, name) for name in self.rest}
        for name in self.rig.order:
            if name in locals_:
                rest = self.rest[name] if self.rest[name].w >= 0 else -self.rest[name]
                turns[name] = turns[self.rig.parent[name]] @ locals_[name] @ Quaternion().slerp(rest, calm)

    def trunk(self, t, calm):
        turns = {"Root": Quaternion()}
        whole = turn(Y, self.aslant(t)) @ turn(X, -self.over(t)) @ turn(Z, self.facing(t))
        turns["pelvis"] = whole @ Quaternion().slerp(self.idle["pelvis"], calm)
        parts = {name: turn(X, self.round(t) * share) for name, share in BACK.items()}
        for name, share in HEAD.items():
            parts[name] = turn(Y, self.aside(t) * share) @ turn(X, self.chin(t) * share)
        for name, part in parts.items():
            still = Quaternion().slerp(self.local(self.idle, name), calm)
            turns[name] = turns[self.rig.parent[name]] @ part @ still
        for s in SIDES:
            turns[f"clavicle_{s}"] = turns["spine_03"] @ self.local(self.idle, f"clavicle_{s}")
        return turns

    def lay(self, turns, t, calm):
        """The hips: on their curve, or as high as the back on the ground wants them."""
        still = self.idle_hips + self.idle["pelvis"] @ self.seat
        seat = Vector((still.x * calm, self.behind(t) + still.y * calm, self.high(t)))
        hips = seat - turns["pelvis"] @ self.seat
        at = self.places({**{name: Quaternion() for name in self.rig.order}, **turns}, Vector())
        head = self.rig.head
        low = min((at[name] + turns[name] @ (Vector((x * side, y, z)) - head[name])).z
                  for name, x, y, z in BACK_POINTS for side in (1, -1))
        hips.z = higher(hips.z, -low)
        return hips

    # Limbs

    def limb(self, turns, names, joint, wanted, towards, hinge):
        """Bends a limb of two bones so that it ends where wanted, its middle pushed to one side, and
        both bones turned as their hinge needs them."""
        head = self.rig.head
        first, second, last = names
        a, b = head[second] - head[first], head[last] - head[second]
        way = wanted - joint
        whole = a.length + b.length
        soft, near = whole * GIVES, whole * (1 - GIVES)
        far = way.length if way.length < near else near + soft * (1 - math.exp((near - way.length) / soft))
        ahead = way.normalized()
        towards = (towards - ahead * towards.dot(ahead)).normalized()
        cos = min(1.0, max(-1.0, (a.length**2 + far**2 - b.length**2) / (2 * a.length * far)))
        middle = joint + ahead * (a.length * cos) + towards * (a.length * math.sqrt(1 - cos * cos))
        end = joint + ahead * far
        axis = towards.cross(ahead)
        # Knee and elbow bend to opposite sides of their hinge, which the pose at rest shows.
        for name, at_rest, now in ((first, a, middle - joint), (second, b, end - middle)):
            turns[name] = frame(now, axis) @ frame(at_rest, hinge).inverted()
        return end

    def leg(self, turns, hips, t, s):
        head, legs = self.rig.head, self.legs[s]
        thigh, calf, foot, ball = (f"{name}_{s}" for name in ("thigh", "calf", "foot", "ball"))
        side = 1 if s == "l" else -1
        joint = hips + turns["pelvis"] @ (head[thigh] - head["pelvis"])
        # In the air.
        out = turn(Y, -side * legs["out"](t))
        upper = turns["pelvis"] @ out @ turn(X, -legs["hip"](t))
        lower = upper @ turn(X, legs["knee"](t))
        free = joint + upper @ (head[calf] - head[thigh]) + lower @ (head[foot] - head[calf])
        free_foot = lower @ turn(X, legs["toes"](t))
        free_knee = upper @ -Y
        # On the ground: the ball of the foot stays, the heel rises over it.
        flat = self.idle[foot]
        axis = flat @ X
        axis.z = 0
        planted_foot = Quaternion(axis.normalized(), math.radians(self.heel[s](t))) @ flat
        # It stands where `idle` has it, before the roll and 4.5 m farther on.
        first = t < (LEAVES[s] + LANDS[s]) / 2
        gone = self.passed(t, 0, LEAVES[s]) if first else self.passed(t, LANDS[s], SECONDS) - self.travel[-1]
        stands = self.still[ball] - Y * gone
        planted = stands - planted_foot @ (head[ball] - head[foot])
        share = 1 - smooth((t - LEAVES[s]) / LETS_GO) + smooth((t - LANDS[s] + REACHES) / REACHES)
        ankle = free.lerp(planted, share)
        turns_foot = free_foot.slerp(planted_foot, share)
        # The toes stay on the ground while the heel is up.
        toes = (turns_foot @ self.local(self.idle, ball)).slerp(self.idle[ball], share)
        ankle.z = higher(ankle.z, self.sole(turns_foot, toes, s) + CLEAR * (1 - share))
        still = self.still[calf] - (self.still[thigh] + self.still[foot]) / 2
        knee = free_knee.lerp(still.normalized(), share)
        self.limb(turns, (thigh, calf, foot), joint, ankle, knee, self.hinge[f"leg_{s}"])
        turns[foot] = turns_foot
        turns[ball] = toes

    def sole(self, foot, toes, s):
        """How high the ankle has to be for heel, ball and toes to clear the ground."""
        head = self.rig.head
        ankle, joint = head[f"foot_{s}"], head[f"ball_{s}"]
        along = joint - ankle
        flat = lambda v: Vector((v.x, v.y, 0))
        heel, tip = flat(ankle - along * 0.35), flat(joint + along * 0.4)
        places = (foot @ (heel - ankle), foot @ (flat(joint) - ankle), foot @ (joint - ankle) + toes @ (tip - joint))
        return -min(place.z for place in places)

    def shoulder(self, turns, hips, s):
        head, place = self.rig.head, hips
        chain = ("pelvis", *BACK, f"clavicle_{s}", f"upperarm_{s}")
        for above, name in zip(chain, chain[1:]):
            place = place + turns[above] @ (head[name] - head[above])
        return place

    def pole(self, turns, t, s, on_ground=0.0):
        """Where the elbow points: up and outwards while the hand is on the ground."""
        return (turns["spine_03"] @ self.elbows[s](t)).normalized().lerp(Vector((0.3, -0.1, 1)), 0.7 * on_ground)

    def arm(self, turns, hips, t, s):
        head, names = self.rig.head, ARMS[s]
        upper, lower, hand = names
        chest, joint = turns["spine_03"], self.shoulder(turns, hips, s)
        wrist = joint + chest @ self.hands[s](t)
        on_ground = 0.0
        if s == "l":
            on_ground = smooth((t - PUSHES[0]) / 0.1 + 1) * (1 - smooth((t - PUSHES[1]) / 0.12))
            wrist = wrist.lerp(Vector((PUSH_SIDE, self.push - self.passed(t, *PUSHES), PALM)), on_ground)
            wrist.z = higher(wrist.z, PALM)
        self.limb(turns, names, joint, wrist, self.pole(turns, t, s, on_ground), self.hinge[f"arm_{s}"])
        along = head[hand] - head[lower]
        if s == "r":
            turns[hand] = frame(chest @ self.staff(t), turns[lower] @ along) @ frame(self.grip, along).inverted()
        else:
            turns[hand] = self.free_hand(turns[lower], t, on_ground)
        # Half of the hand's twist is the forearm's, as in people, and the same way round as in the
        # picture before.
        twist, axis = turns[lower].inverted() @ turns[hand], along.normalized()
        amount = 2 * math.atan2(Vector((twist.x, twist.y, twist.z)).dot(axis), twist.w)
        self.twists[s] += math.remainder(amount - self.twists[s], 2 * math.pi)
        turns[lower] = turns[lower] @ Quaternion(axis, self.twists[s] / 2)

    def free_hand(self, forearm, t, on_ground):
        """The left hand: as in `idle`, but flat on the ground while it pushes."""
        head = self.rig.head
        ready = smooth((t - PUSHES[0]) / 0.16 + 1) * (1 - smooth((t - PUSHES[1]) / 0.16))
        hand = forearm @ self.local(self.idle, "hand_l").slerp(self.pushing, ready)
        hand = hand.slerp(self.palm_down, on_ground)
        fingers = hand @ (head["middle_01_l"] - head["hand_l"])
        along = forearm @ (head["hand_l"] - head["lowerarm_l"])
        too_far = along.angle(fingers) - math.radians(WRIST)
        return Quaternion(fingers.cross(along), too_far) @ hand if too_far > 0 else hand
