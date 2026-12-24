# Assets

Every file in this folder, where it comes from and its licence.

| File | Source | Licence | Changes |
|---|---|---|---|
| `characters/warlock.glb` | `Mage.glb` from [KayKit: Adventurers Character Pack 1.0](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg, www.kaylousberg.com (commit `672074b`) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), from the pack's `LICENSE.txt` | Made by `tools/assets/build-warlock.ts`: recoloured without the texture, head and hat replaced by a hood, a new staff, one merged mesh, 9 of the 76 clips |
| `characters/heroes/motion.glb` | Clips of the same `Mage.glb` (commit `672074b`), on a skeleton measured from the `game_engine` rig of [MakeHuman's MPFB](https://github.com/makehumancommunity/mpfb2) | CC0 1.0 for both: the pack's `LICENSE.txt`, and section C of MPFB's `LICENSE.md` | Made by `tools/assets/heroes/motion/build.py`: 11 clips moved onto the shared skeleton, feet locked to the ground, staff hand closed. Stand-ins until the Universal Animation Library is here |

Everything else that is seen so far is built by code.
