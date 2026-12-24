"""How much each vertex follows each bone."""

import numpy as np

from shape import HEAD, TAIL, along, smoothstep


def by_distance(p, lines, power=6, floor=0.004):
    """`lines`: (bone, from, to). The nearer a line, the more of its bone."""
    total = {}
    for bone, a, b in lines:
        _, distance = along(p, np.asarray(a, float), np.asarray(b, float))
        total[bone] = total.get(bone, 0) + 1 / (distance + floor) ** power
    return normal(total)


def normal(weights):
    whole = sum(weights.values())
    return {bone: weight / whole for bone, weight in weights.items()}


def smooth(weights, faces, count, rounds):
    """Averages each vertex with its neighbours."""
    edges = np.concatenate([np.stack([np.asarray(f), np.roll(f, -1)], -1) for f in faces])
    edges = np.unique(np.concatenate([edges, edges[:, ::-1]]), axis=0)
    neighbours = np.bincount(edges[:, 0], minlength=count)
    table = np.stack(list(weights.values()), -1)
    for _ in range(rounds):
        around = np.stack([np.bincount(edges[:, 0], table[edges[:, 1], i], count) for i in range(table.shape[1])], -1)
        table = 0.5 * table + 0.5 * around / np.maximum(neighbours, 1)[:, None]
    return dict(zip(weights, table.T))


def between(x, places):
    """Shares between neighbours in a row of (bone, position), positions rising."""
    result = {}
    for i, (bone, at) in enumerate(places):
        share = np.ones_like(x)
        if i > 0:
            share = share * smoothstep(places[i - 1][1], at, x)
        if i < len(places) - 1:
            share = share * (1 - smoothstep(at, places[i + 1][1], x))
        result[bone] = result.get(bone, 0) + share
    return result


SPINE = (("pelvis", 0.98), ("spine_01", 1.08), ("spine_02", 1.145), ("spine_03", 1.25))


def trunk(p):
    return between(p[:, 2], SPINE)


ROBE_BONES = ("robe_front_l", "robe_side_l", "robe_back_l", "robe_back_r", "robe_side_r", "robe_front_r")
KNEE = HEAD["calf_l"][2]


def skirt(p, height=None):
    """From the belt down the swinging bones take over, shared between the two nearest places."""
    height = p[:, 2] if height is None else height
    share = 1 - smoothstep(0.80, 1.00, height)
    result = {bone: weight * (1 - share) for bone, weight in trunk(p).items()}
    angle = np.arctan2(p[:, 0], -p[:, 1]) / (2 * np.pi) % 1 * 6 - 0.5  # 0 at front_l, 1 at side_l ...
    lower = 1 - smoothstep(KNEE - 0.10, KNEE + 0.10, height)
    for i, bone in enumerate(ROBE_BONES):
        away = np.abs((angle - i + 3) % 6 - 3)
        near = share * (1 - smoothstep(0.0, 1.0, away))
        result[f"{bone}_1"] = near * (1 - lower)
        result[f"{bone}_2"] = near * lower
    return normal(result)


def hand_and_wrist():
    lines = [("lowerarm_l", HEAD["lowerarm_l"], HEAD["hand_l"])]
    for finger in ("index", "middle", "ring", "pinky", "thumb"):
        lines.append(("hand_l", HEAD["hand_l"], HEAD[f"{finger}_01_l"]))
        lines += [(f"{finger}_0{i}_l", HEAD[f"{finger}_0{i}_l"], TAIL[f"{finger}_0{i}_l"]) for i in (1, 2, 3)]
    return lines


def leg():
    foot = HEAD["foot_l"]
    return [("calf_l", HEAD["calf_l"], foot), ("foot_l", foot, HEAD["ball_l"]), ("foot_l", foot, foot + [0, 0.05, -0.05]),
            ("ball_l", HEAD["ball_l"] + [0, -0.02, 0], TAIL["ball_l"])]


def head_and_neck(p):
    """The jaw goes with the head, the nape bends."""
    height = p[:, 2] - 1.585 - 0.6 * (p[:, 1] + 0.04)
    return between(height, (("spine_03", -0.13), ("neck_01", -0.05), ("head", 0.03)))


def hood(p):
    height = p[:, 2] - 0.25 * (p[:, 1] + 0.04)
    return between(height, (("spine_03", 1.47), ("neck_01", 1.54), ("head", 1.61)))


def cape(p):
    """Lies on the chest. Only what is out along the arms goes with them: the tops of the shoulders
    stay, or they would turn square when the arms hang."""
    result = {"neck_01": 0.5 * smoothstep(1.46, 1.53, p[:, 2])}
    for side in "lr":
        shoulder, elbow = HEAD[f"upperarm_{side}"], TAIL[f"upperarm_{side}"]
        way = (elbow - shoulder) / np.linalg.norm(elbow - shoulder)
        out = (p - shoulder) @ way
        aside = smoothstep(0.10, 0.20, np.abs(p[:, 0])) * (p[:, 0] * shoulder[0] > 0)
        result[f"upperarm_{side}"] = 0.90 * smoothstep(-0.06, 0.12, out) * aside
        result[f"clavicle_{side}"] = 0.40 * (1 - smoothstep(-0.04, 0.10, out)) * aside
    result["spine_03"] = 1 - sum(result.values())
    return normal(result)


def sleeve(p, side, lengthwise):
    """`lengthwise`: metres from the shoulder along the sleeve."""
    elbow = np.linalg.norm(TAIL[f"upperarm_{side}"] - HEAD[f"upperarm_{side}"]) + 0.03
    root = 1 - smoothstep(0.0, 0.10, lengthwise)
    lower = smoothstep(elbow - 0.075, elbow + 0.075, lengthwise)
    return normal({"spine_03": 0.45 * root, f"clavicle_{side}": 0.30 * root,
                   f"upperarm_{side}": (1 - lower) * (1 - 0.75 * root), f"lowerarm_{side}": lower})


def mirrored(weights):
    return {bone[:-2] + "_r" if bone.endswith("_l") else bone: w for bone, w in weights.items()}
