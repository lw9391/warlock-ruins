"""Writes skeleton.json: MakeHuman's game_engine rig fitted to BODY, with bones for robe and staff."""

import importlib
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import addon_utils  # comes with bpy, so it has to be after it
from common import BODY, SKELETON, activate, new_scene

MPFB = "bl_ext.user_default.mpfb"


def make_human():
    """The MakeHuman body and its rig. The builder of `makehuman` starts from the same one."""
    addon_utils.extensions_refresh()
    addon_utils.enable(MPFB, default_set=True)
    service = importlib.import_module(MPFB + ".services.humanservice").HumanService
    body = service.create_human(macro_detail_dict=json.loads(json.dumps(BODY)))
    rig = service.add_builtin_rig(body, "game_engine") or body.parent
    return body, rig


def main():
    new_scene()
    _, rig = make_human()
    activate(rig)
    bpy.ops.object.mode_set(mode="EDIT")
    bones = [
        {
            "name": bone.name,
            "parent": bone.parent.name if bone.parent else None,
            "head": [round(v, 5) for v in bone.head],
            "tail": [round(v, 5) for v in bone.tail],
            "roll": round(bone.roll, 5),
        }
        for bone in rig.data.edit_bones
    ]
    bpy.ops.object.mode_set(mode="OBJECT")
    by_name = {bone["name"]: bone for bone in bones}

    # The staff stands upright in the resting fist.
    x, y, z = [sum(by_name[f"{f}_01_r"]["head"][k] for f in ("index", "middle", "ring")) / 3 for k in range(3)]
    grip = [round(v, 5) for v in (x + 0.02, y, z - 0.03)]
    bones.append({"name": "weapon_r", "parent": "hand_r", "head": grip,
                  "tail": [grip[0], grip[1], round(grip[2] + 0.1, 5)], "roll": 0.0})

    # Skirts of the robe: two bones in a row, from the hips to the shins.
    hips = by_name["pelvis"]["head"]
    top, knee, hem = hips[2] - 0.02, by_name["calf_l"]["head"][2], 0.12
    for place, turn in (("front", 24), ("side", 90), ("back", 156)):
        for side, sign in (("l", 1), ("r", -1)):
            angle = math.radians(turn)
            out = (sign * math.sin(angle), -math.cos(angle))
            points = [(hips[0] + out[0] * w, hips[1] + out[1] * d, z)
                      for w, d, z in ((0.17, 0.13, top), (0.22, 0.18, knee), (0.27, 0.23, hem))]
            for k in (0, 1):
                bones.append({
                    "name": f"robe_{place}_{side}_{k + 1}",
                    "parent": f"robe_{place}_{side}_1" if k else "pelvis",
                    "head": [round(v, 5) for v in points[k]],
                    "tail": [round(v, 5) for v in points[k + 1]],
                    "roll": 0.0,
                })
    with open(SKELETON, "w", encoding="utf8") as file:
        file.write("[\n" + ",\n".join("  " + json.dumps(bone) for bone in bones) + "\n]\n")
    print(f"{SKELETON}: {len(bones)} bones")


if __name__ == "__main__":
    main()
