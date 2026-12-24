"""Makes public/assets/characters/heroes/motion.glb: the shared skeleton with every movement.

    python tools/assets/heroes/motion/build.py kaykit <path to Mage.glb>
    python tools/assets/heroes/motion/build.py quaternius <path to the library> --list

`--list` only shows the bones and clips of the file, and which names of the table it lacks.
A new pack needs only a new table in sources.py. The bones of both sides are compared by how far
they are turned from their own resting pose, so resting poses and proportions may differ.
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
from sources import FINGERS, SOURCES

FPS = 60
UP = Vector((0, 0, 1))
SIDES = ("l", "r")
LIMBS = ("upperarm", "lowerarm", "hand", "thigh", "calf")
# How thick the trunk is around its bones, in metres, to lay it on the ground.
THICKNESS = {"pelvis": 0.12, "spine_02": 0.12, "spine_03": 0.13, "head": 0.1}
# The wrist may bend this far to keep the staff in its direction.
WRIST = math.radians(50)
# How far each finger is bent at its three joints: around the staff, and hanging loose.
FIST = {"thumb": (15, 40, 35), "index": (50, 58, 55), "middle": (54, 58, 55),
        "ring": (57, 58, 55), "pinky": (46, 50, 45)}
LOOSE = {"thumb": (0, 8, 10), "index": (12, 18, 12), "middle": (17, 22, 14), "ring": (22, 25, 16),
         "pinky": (26, 28, 18)}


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
        self.scale = self.world.to_scale().x
        turn = self.world.to_quaternion()
        self.rest = {b.name: turn @ b.matrix_local.to_quaternion() for b in item.data.bones}
        self.head = {b.name: self.world @ b.head_local for b in item.data.bones}
        self.tail = {b.name: self.world @ b.tail_local for b in item.data.bones}
        self.parent = {b.name: b.parent.name if b.parent else None for b in item.data.bones}
        self.order = [b.name for b in item.data.bones]


def soles(rig, foot, ball):
    """Heel, ball and tip of the toes at rest, each with the bone it moves with."""
    ankle, joint, tip = rig.head[foot], rig.head[ball], rig.tail[ball]
    behind = (ankle - joint) * 0.35
    flat = lambda v: Vector((v.x, v.y, 0))
    return [(foot, flat(ankle + behind)), (foot, flat(joint)), (ball, flat(joint + (tip - joint) * 0.8))]


class Pack:
    """A file with movements, and its table."""

    def __init__(self, path, table):
        before = set(bpy.data.objects)
        if path.endswith(".fbx"):
            bpy.ops.import_scene.fbx(filepath=path)
        elif path.endswith(".blend"):
            with bpy.data.libraries.load(path) as (there, here):
                here.objects, here.actions = there.objects, there.actions
            for item in here.objects:
                bpy.context.scene.collection.objects.link(item)
        else:
            bpy.ops.import_scene.gltf(filepath=path)
        new = [item for item in bpy.data.objects if item not in before]
        rigs = [item for item in new if item.type == "ARMATURE"]
        if not rigs:
            raise SystemExit(f"No skeleton in {path}")
        self.item = max(rigs, key=lambda rig: len(rig.data.bones))
        bpy.context.view_layer.update()
        self.rig = Rig(self.item)
        self.table = table
        self.names = {plain(name): name for name in self.rig.order}
        self.actions = {plain(action.name.split("|")[-1]): action for action in bpy.data.actions}
        self.bones, self.missing = {}, []
        for ours, theirs in table["bones"].items():
            theirs = [theirs] if isinstance(theirs, str) else theirs
            found = [self.names[plain(name)] for name in theirs if plain(name) in self.names]
            if len(found) == len(theirs):
                self.bones[ours] = found
            else:
                self.missing.append(ours)

    def wanted(self):
        for clip in self.table["clips"].values():
            yield from [clip["from"]] if isinstance(clip["from"], str) else clip["from"]

    def show(self):
        print("Bones:", ", ".join(self.rig.order))
        print("Clips:", ", ".join(sorted(action.name for action in self.actions.values())))
        print("Bones of ours without one:", ", ".join(self.missing) or "none")
        print("Clips not found:", ", ".join(n for n in self.wanted() if plain(n) not in self.actions) or "none")

    def frames(self, clip):
        """For every frame, how each bone is turned from rest, and where it is."""
        names = [clip["from"]] if isinstance(clip["from"], str) else clip["from"]
        found = []
        for name in names:
            action = self.actions.get(plain(name))
            if not action:
                raise SystemExit(f"The pack has no clip {name}. --list shows what it has.")
            self.item.animation_data_create()
            self.item.animation_data.action = action
            self.item.animation_data.action_slot = action.slots[0]
            start, end = action.frame_range
            for k in range(int(round(end - start)) + 1):
                if found and k == 0:
                    continue  # the last picture of one clip is the first of the next
                bpy.context.scene.frame_set(int(round(start)) + k)
                turns, heads = {}, {}
                for bone in self.item.pose.bones:
                    now = (self.rig.world @ bone.matrix).to_quaternion()
                    turns[bone.name] = now @ self.rig.rest[bone.name].inverted()
                    heads[bone.name] = self.rig.world @ bone.head
                found.append((turns, heads))
        if "seconds" in clip:
            start, end = (int(round(s * FPS)) for s in clip["seconds"])
            found = found[start:end + 1]
        if clip.get("mirror"):
            found = [self.mirrored(*frame) for frame in found]
        return found[::-1] if clip.get("reverse") else found

    def mirrored(self, turns, heads):
        """Left for right."""
        other = {}
        for ours, theirs in self.bones.items():
            across = {"_l": "_r", "_r": "_l"}.get(ours[-2:])
            other.update(zip(theirs, self.bones[ours[:-2] + across] if across else theirs))
        turned, placed = {}, {}
        for bone in self.rig.order:
            twin = other.get(bone, bone)
            w, x, y, z = turns[twin]
            turned[bone] = Quaternion((w, x, -y, -z))
            placed[bone] = Vector((-heads[twin].x, heads[twin].y, heads[twin].z))
        return turned, placed


def mix(turns):
    """The middle of several turns that are not far apart."""
    first, total = turns[0], Vector((0, 0, 0, 0))
    for turn in turns:
        total += Vector(turn) if first.dot(turn) >= 0 else -Vector(turn)
    return Quaternion(total.normalized())


def part(turn, amount):
    return Quaternion().slerp(turn if turn.w >= 0 else -turn, amount)


class Retarget:
    def __init__(self, armature, pack):
        self.ours, self.pack = Rig(armature), pack
        rest, theirs, bones = self.ours, pack.rig, pack.bones
        for name in ("pelvis", "thigh_l", "calf_l", "foot_l", "foot_r", "ball_l", "ball_r"):
            if name not in bones:
                raise SystemExit(f"The table must name a bone for {name}. --list shows the pack's.")
        # Limbs are first turned so that they point as the pack's do at rest, from the trunk out.
        self.align = {name: Quaternion() for name in rest.order}
        after = {"upperarm": "lowerarm", "lowerarm": "hand", "hand": "middle_01", "thigh": "calf", "calf": "foot"}
        for side in SIDES:
            for limb in LIMBS:
                name, end = f"{limb}_{side}", f"{after[limb]}_{side}"
                if name not in bones:
                    continue
                above = self.align[rest.parent[name]] if limb not in ("upperarm", "thigh") else Quaternion()
                mine = above @ (rest.head[end] - rest.head[name])
                source = bones[name][0]
                far = theirs.head[bones[end][0]] if end in bones else theirs.tail[source]
                self.align[name] = mine.rotation_difference(far - theirs.head[source]) @ above
            for finger in FINGERS:
                for k in (1, 2, 3):
                    self.align[f"{finger}_0{k}_{side}"] = self.align[f"hand_{side}"]
        length = lambda rig, names: sum((rig.head[a] - rig.head[b]).length for a, b in zip(names, names[1:]))
        self.legs = {s: (length(rest, (f"thigh_{s}", f"calf_{s}")), length(rest, (f"calf_{s}", f"foot_{s}"))) for s in SIDES}
        self.size = sum(self.legs["l"]) / length(theirs, [bones[f"{n}_l"][0] for n in ("thigh", "calf", "foot")])
        self.soles = {s: soles(rest, f"foot_{s}", f"ball_{s}") for s in SIDES}
        self.their_soles = {s: soles(theirs, bones[f"foot_{s}"][0], bones[f"ball_{s}"][0]) for s in SIDES}
        # The staff lies across the palm, from the little finger out past the thumb.
        self.grip = (rest.head["index_01_r"] - rest.head["pinky_01_r"]).normalized()

    # Turns

    def turns(self, frame, clip):
        """The world turn from rest of every bone of ours, before the legs are placed."""
        theirs, _ = frame
        adjust, point = clip.get("adjust", {}), clip.get("point", {})
        found, extra = {}, {None: Quaternion()}
        for name in self.ours.order:
            parent = self.ours.parent[name]
            above = found[parent] if parent else Quaternion()
            if name in self.pack.bones:
                turn = mix([theirs[bone] for bone in self.pack.bones[name]]) @ self.align[name]
            else:
                turn = above.copy()
            # What the table adds to a bone also moves what hangs from it, unless that has its own.
            added = extra[parent] if name in self.pack.bones else Quaternion()
            if name in adjust:
                x, y, z = (math.radians(angle) for angle in adjust[name])
                added = Quaternion((0, 0, 1), z) @ Quaternion((0, 1, 0), y) @ Quaternion((1, 0, 0), x)
            if name in point:
                wanted, amount = point[name]
                now = turn @ (self.ours.tail[name] - self.ours.head[name])
                added = part(now.rotation_difference(Vector(wanted)), amount)
            extra[name] = added
            turn = added @ turn
            found[name] = turn
            if name == "hand_r":
                self.hold(found, theirs, clip.get("staff"))
            self.finger(found, name, above)
        return found

    def hold(self, found, theirs, staff):
        """Bends the wrist so that the staff points as the table or the pack says, or else up."""
        weapon = self.pack.table["weapon"]
        if staff:
            wanted = Vector(staff)
        elif weapon:
            bone = self.pack.names[plain(weapon)]
            rig = self.pack.rig
            wanted = theirs[bone] @ (rig.tail[bone] - rig.head[bone])
        else:
            wanted = UP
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
        side = name[-1]
        # The staff hand is always closed. The other follows the pack, if that has fingers.
        if side == "l" and name in self.pack.bones:
            return
        k = int(rest[0]) - 1
        head = self.ours.head
        across = (head[f"index_01_{side}"] - head[f"pinky_01_{side}"]).normalized()
        along = (head[f"middle_02_{side}"] - head[f"middle_01_{side}"]).normalized()
        # Bending is towards the palm, which is the side of the thumb.
        palm = across.cross(along)
        if palm.dot(head[f"thumb_02_{side}"] - head[f"middle_01_{side}"]) < 0:
            palm = -palm
        axis = along.cross(palm).normalized()
        if finger == "thumb":
            axis = -across if side == "l" else across
            thumb = head[f"thumb_03_{side}"] - head[f"thumb_02_{side}"]
            towards = head[f"index_02_{side}"] - head[f"thumb_03_{side}"]
            axis = thumb.cross(towards).normalized()
        angle = (FIST if side == "r" else LOOSE)[finger][k]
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
        rest, theirs, bones = self.ours, self.pack.rig, self.pack.bones
        turns = [self.turns(frame, clip) for frame in frames]
        for name, amount in clip.get("calm", {}).items():
            middle = mix([turn[name] for turn in turns[:-1]])
            for turn in turns:
                turn[name] = middle.slerp(turn[name], amount)
        hip_bone = bones["pelvis"][0]
        travel = [(heads[hip_bone] - theirs.head[hip_bone]) * self.size for _, heads in frames]
        # The game moves the player, so what crosses the ground is taken out.
        stays = clip.get("in_place", "gait" in clip)
        removed = [Vector((t.x, t.y, 0)) if stays else Vector((0, 0, 0)) for t in travel]
        height = sum(t.z for t in travel) / len(travel)
        bob, lower = clip.get("bob", 1), clip.get("lower", 0)
        hips = []
        for t, gone in zip(travel, removed):
            moved = t - gone
            moved.z = (height + (t.z - height) * bob if bob != 1 else t.z) - lower
            hips.append(rest.head["pelvis"] + moved)
        ankles = {}
        for s in SIDES:
            bone = bones[f"foot_{s}"][0]
            ankles[s] = [rest.head[f"foot_{s}"] + (heads[bone] - theirs.head[bone]) * self.size - gone
                         for (_, heads), gone in zip(frames, removed)]
        clear = []
        for turned, heads in frames:
            low = min(self.lowest(self.their_soles[s], turned, heads[bones[f"foot_{s}"][0]], theirs)[0] for s in SIDES)
            clear.append(max(0.0, low * self.size - 0.02))

        if "gait" in clip:
            turns, hips, ankles = self.lock(clip["gait"], frames, turns, hips, ankles)
        else:
            for k, turn in enumerate(turns):
                low = {s: self.lowest(self.soles[s], turn, ankles[s][k], rest)[0] for s in SIDES}
                shift = clear[k] - min(low.values())
                if clip.get("ground") == "body":
                    trunk, lying = self.trunk(turn, hips[k])
                    shift = -min(low.values()) * (1 - lying) - trunk * lying
                hips[k] = hips[k] + UP * shift
                for s in SIDES:
                    ankles[s][k] = ankles[s][k] + UP * (shift + max(0.0, -(low[s] + shift)))
        self.reach(turns, hips, ankles, loop="gait" in clip)
        for k, turn in enumerate(turns):
            for s in SIDES:
                self.leg(turn, hips[k], ankles[s][k], s)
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
        """Height of the lowest part of the trunk, and how far it lies down, from 0 to 1."""
        at = self.places(turn, hip)
        ends = {name: at[name] + turn[name] @ (self.ours.tail[name] - self.ours.head[name]) for name in THICKNESS}
        low = min(min(at[name].z, ends[name].z) - thick for name, thick in THICKNESS.items())
        tilt = math.degrees((ends["head"] - at["pelvis"]).angle(UP))
        return low, smooth((tilt - 35) / 35)

    def lock(self, gait, frames, turns, hips, ankles):
        """Makes each foot stand still on the ground while it carries, and puts the left step first."""
        count = len(frames) - 1  # the last picture is the first again
        turns, hips = turns[:count], hips[:count]
        rest, bones, theirs = self.ours, self.pack.bones, self.pack.rig
        spans = {}
        for s in SIDES:
            bone = bones[f"foot_{s}"][0]
            heights = [self.lowest(self.their_soles[s], turned, heads[bone], theirs)[0] * self.size
                       for turned, heads in frames[:count]]
            limit = min(heights) + 0.035
            down = [h < limit for h in heights]
            starts = [k for k in range(count) if down[k] and not down[k - 1]]
            length = lambda k: next((n for n in range(count) if not down[(k + n) % count]), count)
            start = max(starts, key=length)
            spans[s] = [start, length(start)]
        if "contact" in gait:
            for s in SIDES:
                middle = spans[s][0] + spans[s][1] / 2
                spans[s][1] = round(gait["contact"] * count)
                spans[s][0] = round(middle - spans[s][1] / 2)
        speeds = []
        for s in SIDES:
            start, length = spans[s]
            path = [ankles[s][(start + k) % count].y for k in range(length)]
            speeds.append((path[-1] - path[0]) / max(1, length - 1))
        step = gait["stride"] / count if "stride" in gait else sum(speeds) / 2
        for s in SIDES:
            start, length = spans[s]
            order = [(start + k) % count for k in range(count)]
            small, home = gait.get("swing", 1), rest.head[f"foot_{s}"]
            raw = [home + (ankles[s][k] - home) * small for k in order]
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
            leave = (new[-1] - new[-2]) - (raw[length - 1] - raw[length - 2])
            arrive = (new[1] - new[0]) - (raw[1] - raw[0])
            for k in range(1, rests):
                x = k / rests
                offset = (before * (2 * x**3 - 3 * x**2 + 1) + leave * rests * (x**3 - 2 * x**2 + x)
                          + after * (3 * x**2 - 2 * x**3) + arrive * rests * (x**3 - x**2))
                place = raw[length - 1 + k] + offset
                low = min(relative(length - 1 + k, i).z for i in range(3)) + place.z
                place.z += max(0.0, 0.05 * smooth(min(x, 1 - x) / 0.12) - low)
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
        rest = self.ours
        thigh, calf, foot = (f"{name}_{side}" for name in ("thigh", "calf", "foot"))
        upper, lower = self.legs[side]
        joint = hip + turn["pelvis"] @ (rest.head[thigh] - rest.head["pelvis"])
        to = ankle - joint
        far = min(to.length, (upper + lower) * 0.9995)
        ahead = to.normalized()
        # Knees point where the thigh's own front points: away from the back of the leg.
        front = turn[thigh] @ Vector((0, -1, 0))
        front = (front - ahead * front.dot(ahead)).normalized()
        cos = (upper**2 + far**2 - lower**2) / (2 * upper * far)
        cos = min(1.0, max(-1.0, cos))
        knee = joint + ahead * (upper * cos) + front * (upper * math.sqrt(1 - cos * cos))
        end = joint + ahead * far
        for name, start, stop, child in ((thigh, joint, knee, calf), (calf, knee, end, foot)):
            now = turn[name] @ (rest.head[child] - rest.head[name])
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
    arguments = [a for a in arguments if not a.startswith("--")]
    if len(arguments) != 2 or arguments[0] not in SOURCES:
        raise SystemExit(__doc__)
    new_scene()
    bpy.context.scene.render.fps = FPS
    pack = Pack(os.path.abspath(arguments[1]), SOURCES[arguments[0]])
    if only_list:
        pack.show()
        return
    if pack.missing:
        print("Bones of ours without one in the pack:", ", ".join(pack.missing))
    armature = load_skeleton()
    work = Retarget(armature, pack)
    actions = []
    for name, clip in pack.table["clips"].items():
        turns, hips = work.clip(clip)
        actions.append((name, turns, hips))
        print(f"{name}: {(len(turns) - 1) / FPS:.2f} s, hips lowered by up to {work.dropped * 100:.0f} cm")
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    export(armature, [work.key(*action) for action in actions])


if __name__ == "__main__":
    main(sys.argv[1:])
