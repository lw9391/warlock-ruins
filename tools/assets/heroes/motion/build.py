"""Makes public/assets/characters/heroes/motion.glb: the shared skeleton with every movement.

    python tools/assets/heroes/motion/build.py ual1=<path to UAL1_Standard.glb> ual2=<path to UAL2_Standard.glb>
    python tools/assets/heroes/motion/build.py ual1=<path> --list

`--list` only shows the bones and clips of a file, and which names of its table it lacks.
A new pack needs only a new table in sources.py. Its resting pose, size and proportions may differ:
limbs and back are first turned to point as the pack's do at rest, and feet are flat where they are
flat in its standing clip. What cannot be used stops the script and says why. The roll backwards comes
from no pack, but from roll_back.py.
"""

import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import bpy
from mathutils import Matrix, Quaternion, Vector
from common import OUTPUT, activate, load_skeleton, new_scene
from roll_back import RollBack
from sources import FINGERS, SOURCES

FPS = 60
UP = Vector((0, 0, 1))
SIDES = ("l", "r")
LIMBS = {"upperarm": "lowerarm", "lowerarm": "hand", "hand": "middle_01", "thigh": "calf", "calf": "foot"}
BACK = ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head")
# Backs lean this much more or less from one body to the next. More is a resting pose that is bent.
SAME_BACK = math.radians(12)
# How much each bone takes part when a clip leans less than the pack: the hips most, because the
# robe hangs from them and shows what they do.
LEAN = {"pelvis": 1.0, "spine_01": 0.75, "spine_02": 0.5, "spine_03": 0.5}
# How thick the trunk is around its bones, in metres, to lay it on the ground.
THICKNESS = {"pelvis": 0.12, "spine_02": 0.12, "spine_03": 0.13, "head": 0.1}
# Where the wrist of a drinking hand goes, from the start of the head bone.
MOUTH = Vector((0.06, -0.19, -0.03))
# The wrist may bend this far to keep the staff in its direction.
WRIST = math.radians(50)
# How far each finger is bent at its three joints around the staff.
FIST = {"thumb": (15, 40, 35), "index": (50, 58, 55), "middle": (54, 58, 55),
        "ring": (57, 58, 55), "pinky": (46, 50, 45)}


def plain(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def smooth(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


class Rig:
    """Places and turns of bones in the resting pose, in metres and world directions."""

    def __init__(self, item):
        self.item = item
        self.world = item.matrix_world.copy()
        turn = self.world.to_quaternion()
        self.rest = {b.name: turn @ b.matrix_local.to_quaternion() for b in item.data.bones}
        self.head = {b.name: self.world @ b.head_local for b in item.data.bones}
        self.tail = {b.name: self.world @ b.tail_local for b in item.data.bones}
        self.parent = {b.name: b.parent.name if b.parent else None for b in item.data.bones}
        self.order = [b.name for b in item.data.bones]


def flat(v):
    return Vector((v.x, v.y, 0))


def soles(rig, foot, ball):
    """Heel, ball and toes at rest, each with the bone it moves with. As in render/heroes/feet.ts."""
    ankle, joint = rig.head[foot], rig.head[ball]
    along = joint - ankle
    return [(foot, flat(ankle - along * 0.35)), (foot, flat(joint)), (ball, flat(joint + along * 0.4))]


class Pack:
    """A file with movements, and its table."""

    def __init__(self, path, table):
        before, known = set(bpy.data.objects), set(bpy.data.actions)
        render = bpy.context.scene.render
        if path.endswith(".fbx"):
            bpy.ops.import_scene.fbx(filepath=path)
        elif path.endswith(".blend"):
            with bpy.data.libraries.load(path) as (there, here):
                here.objects, here.actions, here.scenes = there.objects, there.actions, there.scenes
            if here.scenes:
                render = here.scenes[0].render
            for item in here.objects:
                bpy.context.scene.collection.objects.link(item)
        else:
            bpy.ops.import_scene.gltf(filepath=path)
        # Frames of the file in one second. Fbx sets it in the scene, and glTF follows the scene.
        self.fps = render.fps / render.fps_base
        bpy.context.scene.render.fps, bpy.context.scene.render.fps_base = FPS, 1
        new = [item for item in bpy.data.objects if item not in before]
        rigs = [item for item in new if item.type == "ARMATURE"]
        if not rigs:
            raise SystemExit(f"No skeleton in {path}")
        self.item = max(rigs, key=lambda rig: len(rig.data.bones))
        bpy.context.view_layer.update()
        self.rig = Rig(self.item)
        self.table = table
        self.names = {plain(name): name for name in self.rig.order}
        self.actions = {plain(action.name.split("|")[-1]): action for action in bpy.data.actions if action not in known}
        self.bones, self.missing = {}, []
        for ours, theirs in table["bones"].items():
            if plain(theirs) in self.names:
                self.bones[ours] = self.names[plain(theirs)]
            else:
                self.missing.append(ours)

    def show(self):
        wanted = [self.table["stands"]]
        for clip in self.table["clips"].values():
            wanted += [clip["from"]] if isinstance(clip["from"], str) else clip["from"]
        print("Bones:", ", ".join(self.rig.order))
        print("Clips:", ", ".join(sorted(action.name for action in self.actions.values())))
        print("Bones of ours without one:", ", ".join(self.missing) or "none")
        print("Clips not found:", ", ".join(n for n in wanted if plain(n) not in self.actions) or "none")

    def frames(self, clip):
        """For every frame of ours, how each bone is turned from rest, and where it is."""
        parts, long = [], 0
        for name in [clip["from"]] if isinstance(clip["from"], str) else clip["from"]:
            action = self.actions.get(plain(name))
            if not action:
                raise SystemExit(f"The pack has no clip {name}. --list shows what it has.")
            start, end = action.frame_range
            parts.append((long, action))
            long += (end - start) / self.fps
        times = clip.get("times", [(0, 0), (long, long)])
        count = round(times[-1][0] * FPS)
        moments = [between(times, times[-1][0] * k / count) for k in range(count + 1)]
        return [self.frame(parts, min(long, max(0, moment))) for moment in moments]

    def frame(self, parts, seconds):
        begin, action = next(part for part in reversed(parts) if part[0] <= seconds)
        self.item.animation_data_create()
        self.item.animation_data.action = action
        self.item.animation_data.action_slot = action.slots[0]
        at = action.frame_range[0] + (seconds - begin) * self.fps
        bpy.context.scene.frame_set(math.floor(at), subframe=at % 1)
        turns, heads = {}, {}
        for bone in self.item.pose.bones:
            now = (self.rig.world @ bone.matrix).to_quaternion()
            turns[bone.name] = now @ self.rig.rest[bone.name].inverted()
            heads[bone.name] = self.rig.world @ bone.head
        return turns, heads

    def swapped(self, turns):
        """The same with left and right changed over from the waist up."""
        found = dict(turns)
        for ours, theirs in self.bones.items():
            if ours == "pelvis" or ours.startswith(("thigh", "calf", "foot", "ball")):
                continue
            across = {"_l": "_r", "_r": "_l"}.get(ours[-2:], "")
            w, x, y, z = turns[self.bones[ours[:-2] + across] if across else theirs]
            found[theirs] = Quaternion((w, x, -y, -z))
        return found


def between(points, x):
    """The value at x of a line through points (x, value)."""
    for (a, first), (b, second) in zip(points, points[1:]):
        if x <= b:
            share = (x - a) / (b - a)
            if isinstance(first, tuple):
                return Vector(first).lerp(Vector(second), share)
            return first + (second - first) * share
    return points[-1][1] if not isinstance(points[-1][1], tuple) else Vector(points[-1][1])


def mix(turns):
    """The middle of several turns that are not far apart."""
    first, total = turns[0], Vector((0, 0, 0, 0))
    for turn in turns:
        total += Vector(turn) if first.dot(turn) >= 0 else -Vector(turn)
    return Quaternion(total / total.length)


def part(turn, amount):
    return Quaternion().slerp(turn if turn.w >= 0 else -turn, amount)


def heading(v):
    """Radians to the left of -Y, which is ahead."""
    return math.atan2(v.x, -v.y)


class Retarget:
    def __init__(self, armature, pack):
        self.ours, self.pack = Rig(armature), pack
        rest, theirs, bones = self.ours, pack.rig, pack.bones
        needed = ["pelvis"] + [f"{name}_{s}" for name in ("thigh", "calf", "foot", "ball") for s in SIDES]
        if lost := [name for name in needed if name not in bones]:
            raise SystemExit(f"The table must name bones for {', '.join(lost)}. --list shows the pack's.")
        self.check()
        # First every bone is turned so that it points as the pack's does at rest.
        self.align = {name: Quaternion() for name in rest.order}
        at = lambda name: theirs.head[bones[name]]
        # Not the hips: where their bone ends is a matter of taste, and says nothing about their tilt.
        back = [name for name in BACK[1:] if name in bones]
        along = lambda low, high: (rest.head[high] - rest.head[low]).rotation_difference(at(high) - at(low))
        if len(back) > 1 and along(back[0], back[-1]).to_axis_angle()[1] > SAME_BACK:
            for name, above in zip(back, back[1:]):
                self.align[name] = along(name, above)
            self.align[back[-1]] = self.align[back[-2]]
        for side in SIDES:
            for limb, end in LIMBS.items():
                name, end = f"{limb}_{side}", f"{end}_{side}"
                if name not in bones:
                    continue
                above = self.align[rest.parent[name]] if limb not in ("upperarm", "thigh") else Quaternion()
                self.align[name] = above
                if end in bones:
                    mine = above @ (rest.head[end] - rest.head[name])
                    self.align[name] = mine.rotation_difference(at(end) - at(name)) @ above
            for finger in FINGERS:
                for k in (1, 2, 3):
                    self.align[f"{finger}_0{k}_{side}"] = self.align[f"hand_{side}"]
        self.stand()
        length = lambda rig, names: sum((rig.head[a] - rig.head[b]).length for a, b in zip(names, names[1:]))
        self.legs = {s: (length(rest, (f"thigh_{s}", f"calf_{s}")), length(rest, (f"calf_{s}", f"foot_{s}"))) for s in SIDES}
        self.size = sum(self.legs["l"]) / length(theirs, [bones[f"{n}_l"] for n in ("thigh", "calf", "foot")])
        self.soles = {s: soles(rest, f"foot_{s}", f"ball_{s}") for s in SIDES}
        # The staff lies across the palm, from the little finger out past the thumb.
        self.grip = (rest.head["index_01_r"] - rest.head["pinky_01_r"]).normalized()

    def check(self):
        """Stops at a resting pose that tells nothing about how the pack's body stands."""
        rig, bones = self.pack.rig, self.pack.bones
        at = lambda name: rig.head[bones[name]]
        wrong = []
        if at("thigh_l").x <= at("thigh_r").x:
            wrong.append("its left leg is on the right: names swapped, or it does not face -Y")
        for s in SIDES:
            leg, foot = at(f"foot_{s}") - at(f"thigh_{s}"), at(f"ball_{s}") - at(f"foot_{s}")
            if leg.length < 1e-6 or foot.length < 1e-6:
                wrong.append(f"the leg {s} has no length")
                continue
            if (angle := math.degrees(leg.angle(-UP))) > 50:
                wrong.append(f"the leg {s} points {angle:.0f} degrees away from down")
            if flat(foot).length > 0.2 * foot.length and abs(heading(foot)) > math.radians(60):
                wrong.append(f"the foot {s} does not point ahead, to -Y")
        if "head" in bones and (angle := math.degrees((at("head") - at("pelvis")).angle(UP))) > 50:
            wrong.append(f"the back leans {angle:.0f} degrees")
        if wrong:
            raise SystemExit("The resting pose of the pack cannot be used:\n- " + "\n- ".join(wrong))

    def stand(self):
        """Learns from the standing clip how high the pack's hips and ankles are, and its flat feet."""
        frames = self.pack.frames({"from": self.pack.table["stands"]})
        middle = lambda values: sum(values, Vector()) / len(values)
        bones = self.pack.bones
        self.their_seat = middle([self.seat(heads) for _, heads in frames])
        self.their_ankle = middle([heads[bones[f"foot_{s}"]] for _, heads in frames for s in SIDES]).z
        self.flat = {}
        for s in SIDES:
            foot, ball = bones[f"foot_{s}"], bones[f"ball_{s}"]
            ahead = middle([heads[ball] - heads[foot] for _, heads in frames])
            mine = self.ours.head[f"ball_{s}"] - self.ours.head[f"foot_{s}"]
            level = Quaternion(UP, heading(ahead) - heading(mine))
            for name in (f"foot_{s}", f"ball_{s}"):
                self.flat[name] = level
                still = mix([turns[bones[name]] for turns, _ in frames])
                self.align[name] = still.inverted() @ level

    def seat(self, heads):
        """The middle between the pack's hip joints, which lie alike in every body."""
        return (heads[self.pack.bones["thigh_l"]] + heads[self.pack.bones["thigh_r"]]) / 2

    # Turns

    def turns(self, frame, clip, seconds):
        """The world turn from rest of every bone of ours, before the legs are placed."""
        theirs = self.pack.swapped(frame[0]) if clip.get("swap") else frame[0]
        point = clip.get("point", {})
        staff = clip.get("staff", UP)
        staff = between(staff, seconds) if isinstance(staff, list) else Vector(staff)
        found, extra = {}, {None: Quaternion()}
        for name in self.ours.order:
            parent = self.ours.parent[name]
            above = found[parent] if parent else Quaternion()
            if name in self.pack.bones:
                turn = theirs[self.pack.bones[name]] @ self.align[name]
                if name in LEAN:
                    tilt = UP.rotation_difference(turn @ UP)
                    turn = part(tilt, 1 - LEAN[name] * (1 - clip.get("lean", 1))) @ tilt.inverted() @ turn
                if name in self.flat:
                    turn = part(turn @ self.flat[name].inverted(), clip.get("tread", 1)) @ self.flat[name]
            else:
                turn = above.copy()
            # What the table adds to a bone also moves what hangs from it, unless that has its own.
            added = extra[parent] if name in self.pack.bones else Quaternion()
            if name in point:
                wanted, amount = point[name]
                now = turn @ (self.ours.tail[name] - self.ours.head[name])
                added = part(now.rotation_difference(Vector(wanted)), amount)
            extra[name] = added
            turn = added @ turn
            found[name] = turn
            if name == "hand_r":
                self.hold(found, staff)
            self.finger(found, name, above)
            if name == "weapon_r" and clip.get("loose"):
                now = found[name] @ self.ours.rest[name] @ Vector((0, 1, 0))
                found[name] = now.rotation_difference(staff) @ found[name]
        return found

    def hold(self, found, wanted):
        """Bends the wrist towards the direction that the staff should have."""
        bend = (found["hand_r"] @ self.grip).rotation_difference(wanted)
        axis, angle = bend.to_axis_angle()
        found["hand_r"] = Quaternion(axis, min(angle, WRIST)) @ found["hand_r"]

    def finger(self, found, name, above):
        finger, _, rest = name.partition("_0")
        if finger not in FINGERS:
            if name == "weapon_r":
                along = self.ours.rest[name] @ Vector((0, 1, 0))
                found[name] = above @ along.rotation_difference(self.grip)
            return
        # The staff hand is always closed. The other follows the pack.
        if name.endswith("_l"):
            return
        k = int(rest[0]) - 1
        head = self.ours.head
        across = (head["index_01_r"] - head["pinky_01_r"]).normalized()
        along = (head["middle_02_r"] - head["middle_01_r"]).normalized()
        # Bending is towards the palm, which is the side of the thumb.
        palm = across.cross(along)
        if palm.dot(head["thumb_02_r"] - head["middle_01_r"]) < 0:
            palm = -palm
        axis = along.cross(palm).normalized()
        if finger == "thumb":
            thumb = head["thumb_03_r"] - head["thumb_02_r"]
            axis = thumb.cross(head["index_02_r"] - head["thumb_03_r"]).normalized()
        angle = FIST[finger][k]
        found[name] = above @ Quaternion(axis, math.radians(angle))

    # Places

    def lowest(self, points, turns, ankle, rest):
        """Height of the lowest point of a sole, and that point."""
        found = []
        for index, (bone, point) in enumerate(points):
            foot, ball = points[0][0], points[2][0]
            if bone == foot:
                place = ankle + turns[foot] @ (point - rest.head[foot])
            else:
                joint = ankle + turns[foot] @ (rest.head[ball] - rest.head[foot])
                place = joint + turns[ball] @ (point - rest.head[ball])
            found.append((place.z, index, place))
        return min(found)

    def clip(self, clip):
        frames = self.pack.frames(clip)
        rest, bones = self.ours, self.pack.bones
        turns = [self.turns(frame, clip, k / FPS) for k, frame in enumerate(frames)]
        joints = {s: rest.head[f"thigh_{s}"] for s in SIDES}
        seat = (joints["l"] + joints["r"]) / 2
        travel = [(self.seat(heads) - self.their_seat) * self.size for _, heads in frames]
        tall = rest.head["foot_l"].z + (self.their_seat.z - self.their_ankle) * self.size
        hips = []
        for t, turn in zip(travel, turns):
            place = Vector((seat.x + t.x, seat.y + t.y, tall + t.z))
            hips.append(place - turn["pelvis"] @ (seat - rest.head["pelvis"]))
        # From its hip joint, each ankle lies where the pack's does, whatever the width of the hips.
        ankles = {}
        for s in SIDES:
            foot, thigh = bones[f"foot_{s}"], bones[f"thigh_{s}"]
            ankles[s] = [hip + turn["pelvis"] @ (joints[s] - rest.head["pelvis"]) + (heads[foot] - heads[thigh]) * self.size
                         for hip, turn, (_, heads) in zip(hips, turns, frames)]
        if "stance" in clip:
            wide = lambda k: ankles["l"][k].x - ankles["r"][k].x
            now = sum(wide(k) for k in range(len(frames))) / len(frames) if "gait" in clip else wide(0)
            for s in SIDES:
                for ankle in ankles[s]:
                    ankle.x = seat.x + (ankle.x - seat.x) * clip["stance"] / now
        height = sum(hip.z for hip in hips) / len(hips)
        for hip in hips:
            hip.z = height + (hip.z - height) * clip.get("bob", 1)

        if "gait" in clip:
            turns, hips, ankles = self.lock(clip["gait"], turns, hips, ankles)
        else:
            lows = [min(self.lowest(self.soles[s], turn, ankles[s][k], rest)[0] for s in SIDES)
                    for k, turn in enumerate(turns)]
            for k, turn in enumerate(turns):
                if clip.get("ground") == "free":
                    # As high as in the pack, or less, but nothing goes into the ground.
                    above = max(0.0, hips[k].z - rest.head["pelvis"].z)
                    shift = max(above * (clip.get("leap", 1) - 1), -lows[k], -self.trunk(turn, hips[k]))
                    hips[k] = hips[k] + UP * shift
                    for s in SIDES:
                        ankles[s][k] = ankles[s][k] + UP * shift
                    continue
                low = {s: self.lowest(self.soles[s], turn, ankles[s][k], rest)[0] for s in SIDES}
                # At some moment of every clip a foot is on the ground. Small rises are no jumps.
                shift = max(0.0, lows[k] - min(lows) - 0.02) - lows[k]
                hips[k] = hips[k] + UP * shift
                for s in SIDES:
                    ankles[s][k] = ankles[s][k] + UP * (shift + max(0.0, -(low[s] + shift)))
        self.reach(turns, hips, ankles, loop="gait" in clip)
        for k, turn in enumerate(turns):
            for s in SIDES:
                self.leg(turn, hips[k], ankles[s][k], s)
            if "drink" in clip and (amount := smooth(between(clip["drink"], k / FPS))) > 0:
                self.drink(turn, hips[k], amount)
        return turns, hips

    def places(self, turn, hip):
        """Where every bone starts, for a pose."""
        found = {}
        for name in self.ours.order:
            parent = self.ours.parent[name]
            if name == "pelvis":
                found[name] = hip
            elif parent:
                found[name] = found[parent] + turn[parent] @ (self.ours.head[name] - self.ours.head[parent])
            else:
                found[name] = self.ours.head[name]
        return found

    def trunk(self, turn, hip):
        """Height of the lowest part of the trunk."""
        at = self.places(turn, hip)
        ends = {name: at[name] + turn[name] @ (self.ours.tail[name] - self.ours.head[name]) for name in THICKNESS}
        return min(min(at[name].z, ends[name].z) - thick for name, thick in THICKNESS.items())

    def lock(self, gait, turns, hips, ankles):
        """Makes each foot stand still on the ground while it carries, and puts the left step first."""
        count = len(turns) - 1  # the last picture is the first again
        turns, hips = turns[:count], hips[:count]
        rest = self.ours
        spans = {}
        for s in SIDES:
            heights = [self.lowest(self.soles[s], turn, ankles[s][k], rest)[0] for k, turn in enumerate(turns)]
            limit = min(heights) + 0.035
            # A foot that carries also goes back with the ground. One that waits just above it does not.
            back = [ankles[s][(k + 1) % count].y - ankles[s][k].y for k in range(count)]
            down = [h < limit and b > max(back) / 3 for h, b in zip(heights, back)]
            starts = [k for k in range(count) if down[k] and not down[k - 1]]
            length = lambda k: next((n for n in range(count) if not down[(k + n) % count]), count)
            start = max(starts, key=length)
            spans[s] = [start, length(start)]
        if "contact" in gait:
            for s in SIDES:
                middle = spans[s][0] + spans[s][1] / 2
                spans[s][1] = round(gait["contact"] * count)
                spans[s][0] = round(middle - spans[s][1] / 2)
        # Nobody limps: the right foot lands half a cycle after the left one.
        late = (spans["r"][0] - spans["l"][0]) % count - count // 2
        spans["l"][0] += late // 2
        spans["r"][0] = spans["l"][0] + count // 2
        speeds = []
        for s in SIDES:
            start, length = spans[s]
            path = [ankles[s][(start + k) % count].y for k in range(length)]
            speeds.append((path[-1] - path[0]) / max(1, length - 1))
        step = gait["stride"] / count if "stride" in gait else sum(speeds) / 2
        for s in SIDES:
            start, length = spans[s]
            order = [(start + k) % count for k in range(count)]
            home = rest.head[f"foot_{s}"]
            small = lambda place: Vector((place.x, home.y + (place.y - home.y) * gait.get("swing", 1),
                                          home.z + (place.z - home.z) * gait.get("lift", 1)))
            raw = [small(ankles[s][k]) for k in order]
            turn = [turns[k] for k in order]
            # While the foot rolls from heel to toes, the point that touches is the one that stays.
            relative = lambda k, index: self.sole(turn[k], s, index)
            new = [raw[0].copy()]
            for k in range(1, length):
                index = min(range(3), key=lambda i: relative(k - 1, i).z + relative(k, i).z)
                new.append(new[-1] + Vector((0, step, 0)) - (relative(k, index) - relative(k - 1, index)))
            middle = sum((v.y for v in new), 0.0) / length
            wanted = rest.head[f"foot_{s}"].y + gait["centre"] if "centre" in gait else sum(v.y for v in raw[:length]) / length
            side = sum(v.x for v in raw[:length]) / length - sum(v.x for v in new) / length
            for k, place in enumerate(new):
                place.y += wanted - middle
                place.x += side
                place.z = -min(relative(k, i).z for i in range(3))
            # In the air the foot follows the pack, with the difference faded from one step to the next.
            rests = count - length + 1
            before, after = new[-1] - raw[length - 1], new[0] - raw[0]
            along = lambda v: Vector((0, v.y, 0))
            # Over two pictures, because a pack with few of them moves in little jerks.
            leave = along((new[-1] - new[-3]) - (raw[length - 1] - raw[length - 3])) / 2
            arrive = along((new[2] - new[0]) - (raw[2] - raw[0])) / 2
            for k in range(1, rests):
                x = k / rests
                offset = (before * (2 * x**3 - 3 * x**2 + 1) + leave * rests * (x**3 - 2 * x**2 + x)
                          + after * (3 * x**2 - 2 * x**3) + arrive * rests * (x**3 - x**2))
                place = raw[length - 1 + k] + offset
                low = min(relative(length - 1 + k, i).z for i in range(3)) + place.z
                place.z += max(0.0, 0.05 * min(1.0, min(x, 1 - x) / 0.08) - low)
                new.append(place)
            for place, k in zip(new, order):
                ankles[s][k] = place
        first = spans["l"][0]
        order = [(first + k) % count for k in range(count + 1)]
        return ([turns[k].copy() for k in order], [hips[k].copy() for k in order],
                {s: [ankles[s][k].copy() for k in order] for s in SIDES})

    def sole(self, turn, side, index):
        """One of the three points of a sole, from the ankle."""
        rest, (bone, point) = self.ours, self.soles[side][index]
        foot, ball = f"foot_{side}", f"ball_{side}"
        if bone == foot:
            return turn[foot] @ (point - rest.head[foot])
        return turn[foot] @ (rest.head[ball] - rest.head[foot]) + turn[ball] @ (point - rest.head[ball])

    def reach(self, turns, hips, ankles, loop):
        """Lowers the hips, smoothly, where a leg would be too short."""
        count = len(hips)
        drops = []
        for k in range(count):
            need = 0.0
            for s in SIDES:
                if self.lowest(self.soles[s], turns[k], ankles[s][k], self.ours)[0] > 0.02:
                    continue  # in the air a foot may fall short
                joint = hips[k] + turns[k]["pelvis"] @ (self.ours.head[f"thigh_{s}"] - self.ours.head["pelvis"])
                away = ankles[s][k] - joint
                flat2 = away.x**2 + away.y**2
                most = (sum(self.legs[s]) * 0.992) ** 2
                if flat2 < most:
                    need = max(need, -away.z - math.sqrt(most - flat2))
            drops.append(need)
        wide = round(FPS / 10)
        at = lambda list_, k: list_[k % (count - 1)] if loop else list_[min(count - 1, max(0, k))]
        most = [max(at(drops, k + n) for n in range(-wide, wide + 1)) for k in range(count)]
        even = [sum(at(most, k + n) for n in range(-wide, wide + 1)) / (2 * wide + 1) for k in range(count)]
        for k in range(count):
            hips[k] = hips[k] - UP * even[k]
        self.dropped = max(even)

    def leg(self, turn, hip, ankle, side):
        """Bends hip and knee so that the ankle is where it should be, the knee pointing as before."""
        head, names = self.ours.head, [f"{name}_{side}" for name in ("thigh", "calf", "foot")]
        joint = hip + turn["pelvis"] @ (head[names[0]] - head["pelvis"])
        # The knee of a bent leg goes to its side of the line from hip to ankle. That of a straight
        # one goes to the front of the thigh.
        knee = turn[names[0]] @ (head[names[1]] - head[names[0]])
        line = (knee + turn[names[1]] @ (head[names[2]] - head[names[1]])).normalized()
        front = turn[names[0]] @ Vector((0, -1, 0))
        self.bend(turn, joint, ankle, names, knee - line * knee.dot(line) + front * 0.04)

    def drink(self, turn, hip, amount):
        """Brings the left hand to the mouth, the elbow hanging, and tips the head back."""
        turn["head"] = Quaternion((1, 0, 0), math.radians(-14) * amount) @ turn["head"]
        at = self.places(turn, hip)
        mouth = at["hand_l"].lerp(at["head"] + turn["head"] @ MOUTH, amount)
        names = ["upperarm_l", "lowerarm_l", "hand_l"]
        self.bend(turn, at[names[0]], mouth, names, (at[names[1]] - at[names[0]]).lerp(Vector((0.2, 0, -0.3)), amount))

    def bend(self, turn, joint, wanted, names, towards):
        """Turns the two bones of a limb so that it ends where wanted, its middle pushed to one side."""
        head = self.ours.head
        first, second, last = names
        upper, lower = (head[second] - head[first]).length, (head[last] - head[second]).length
        to = wanted - joint
        far = min(to.length, (upper + lower) * 0.9995)
        ahead = to.normalized()
        towards = (towards - ahead * towards.dot(ahead)).normalized()
        cos = min(1.0, max(-1.0, (upper**2 + far**2 - lower**2) / (2 * upper * far)))
        middle = joint + ahead * (upper * cos) + towards * (upper * math.sqrt(1 - cos * cos))
        end = joint + ahead * far
        for name, start, stop, child in ((first, joint, middle, second), (second, middle, end, last)):
            now = turn[name] @ (head[child] - head[name])
            turn[name] = now.rotation_difference(stop - start) @ turn[name]

    def key(self, name, turns, hips):
        """Writes a clip as an action of our skeleton."""
        item, rest = self.ours.item, self.ours
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        item.animation_data_create()
        item.animation_data.action = action
        last = {}
        for k, turn in enumerate(turns):
            for bone in rest.order:
                if bone == "Root" or bone.startswith("robe_"):
                    continue
                pose, parent = item.pose.bones[bone], rest.parent[bone]
                still = turn[parent] @ rest.rest[bone]
                basis = still.inverted() @ (turn[bone] @ rest.rest[bone])
                if bone in last and last[bone].dot(basis) < 0:
                    basis.negate()
                last[bone] = basis
                pose.rotation_mode = "QUATERNION"
                pose.rotation_quaternion = basis
                pose.keyframe_insert("rotation_quaternion", frame=k)
            pose = item.pose.bones["pelvis"]
            pose.location = rest.rest["pelvis"].inverted() @ (hips[k] - rest.head["pelvis"])
            pose.keyframe_insert("location", frame=k)
        return action


def export(armature, actions):
    os.makedirs(OUTPUT, exist_ok=True)
    path = os.path.join(OUTPUT, "motion.glb")
    for item in list(bpy.data.objects):
        if item != armature:
            bpy.data.objects.remove(item)
    for action in list(bpy.data.actions):
        if action not in actions:
            bpy.data.actions.remove(action)
    activate(armature)
    armature.animation_data.action = None
    bpy.ops.export_scene.gltf(
        filepath=path, use_selection=True, export_yup=True, export_animations=True,
        export_animation_mode="ACTIONS", export_force_sampling=True, export_def_bones=False,
        export_optimize_animation_size=True, export_reset_pose_bones=True,
    )
    print(f"{path}: {len(actions)} clips, {os.path.getsize(path) / 1024:.0f} KB")


def main(arguments):
    only_list = "--list" in arguments
    files = dict(a.split("=", 1) for a in arguments if "=" in a)
    if not files or not files.keys() <= SOURCES.keys():
        raise SystemExit(__doc__)
    if not only_list and files.keys() != SOURCES.keys():
        raise SystemExit(f"Clips come from all of these: {', '.join(SOURCES)}")
    new_scene()
    made = {}
    armature = load_skeleton()
    for source, path in files.items():
        pack = Pack(os.path.abspath(path), SOURCES[source])
        if only_list:
            pack.show()
            continue
        if pack.missing:
            print("Bones of ours without one in the pack:", ", ".join(pack.missing))
        work = Retarget(armature, pack)
        for name, clip in pack.table["clips"].items():
            made[name] = work.clip(clip)
            print(f"{name}: {(len(made[name][0]) - 1) / FPS:.2f} s, hips lowered by up to {work.dropped * 100:.0f} cm")
    if only_list:
        return
    # Ours begins and ends in the pose in which `idle` begins.
    turns, hips = made["idle"]
    made["roll-back"] = RollBack(work.ours, (turns[0], hips[0])).clip()
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    export(armature, [work.key(name, *made[name]) for name in sorted(made)])


if __name__ == "__main__":
    main(sys.argv[1:])
