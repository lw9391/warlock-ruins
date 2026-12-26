"""What the movements made here from nothing have in common: curves through a few keys, and limbs that
are bent so that hands and feet are where they should be.

Angles are in degrees, places in metres: X left, Y back, Z up, as in Blender.
"""

import math

from mathutils import Matrix, Quaternion, Vector

FPS = 60
SIDES = ("l", "r")
ARMS = {s: tuple(f"{name}_{s}" for name in ("upperarm", "lowerarm", "hand")) for s in SIDES}
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
BACK = ("spine_01", "spine_02", "spine_03")
# Limbs are never quite straight: over this last share of their length they give way.
GIVES = 0.06
# Metres within which two heights go over into each other.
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


class Body:
    """`rig` is the shared skeleton at rest. A pose is the turn of every bone from rest, and the place of
    the hips."""

    def __init__(self, rig):
        self.rig = rig
        head = rig.head
        self.hinge = {}
        for s in SIDES:
            a, b, c = (head[name] for name in ARMS[s])
            self.hinge[f"arm_{s}"] = (b - a).cross(c - b).normalized()
            self.hinge[f"leg_{s}"] = X.copy()
        # Which way a staff lies in each hand: from the little finger to the first.
        self.grip = {s: (head[f"index_01_{s}"] - head[f"pinky_01_{s}"]).normalized() for s in SIDES}
        self.twists = {s: 0.0 for s in SIDES}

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

    def shoulder(self, turns, hips, s):
        head, place = self.rig.head, hips
        chain = ("pelvis", *BACK, f"clavicle_{s}", f"upperarm_{s}")
        for above, name in zip(chain, chain[1:]):
            place = place + turns[above] @ (head[name] - head[above])
        return place

    def twist(self, turns, s):
        """Half of the hand's twist is the forearm's, as in people, and the same way round as in the
        picture before."""
        _, lower, hand = ARMS[s]
        axis = (self.rig.head[hand] - self.rig.head[lower]).normalized()
        turned = turns[lower].inverted() @ turns[hand]
        amount = 2 * math.atan2(Vector((turned.x, turned.y, turned.z)).dot(axis), turned.w)
        self.twists[s] += math.remainder(amount - self.twists[s], 2 * math.pi)
        turns[lower] = turns[lower] @ Quaternion(axis, self.twists[s] / 2)
