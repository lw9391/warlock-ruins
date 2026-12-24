# Assets

Every file in this folder, where it comes from and its licence.

| File | Source | Licence | Changes |
|---|---|---|---|
| `characters/warlock.glb` | `Mage.glb` from [KayKit: Adventurers Character Pack 1.0](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg, www.kaylousberg.com (commit `672074b`) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), from the pack's `LICENSE.txt` | Made by `tools/assets/build-warlock.ts`: recoloured without the texture, head and hat replaced by a hood, a new staff, one merged mesh, 9 of the 76 clips |
| `characters/heroes/motion.glb` | Clips of [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) and [Universal Animation Library 2](https://quaternius.com/packs/universalanimationlibrary2.html), Standard editions, by Quaternius, on a skeleton measured from the `game_engine` rig of [MakeHuman's MPFB](https://github.com/makehumancommunity/mpfb2) (commit `30c159e`) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) for all: `License.txt` of each pack, and section C of MPFB's `LICENSE.md` | Made by `tools/assets/heroes/motion/build.py`: 11 clips moved onto the shared skeleton, feet locked to the ground, right hand closed around a staff, timing and stance changed |
| `characters/heroes/makehuman.glb` | Base mesh, targets and `game_engine` rig weights of MakeHuman, from [MPFB](https://github.com/makehumancommunity/mpfb2) by the MakeHuman team (commit `30c159e`) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) for the assets, from `LICENSE.md` section C and `LICENSE.ASSETS.md`. The add-on's code is GPLv3 and none of it is included | Made by `tools/assets/heroes/makehuman/build.py`: face and fingers reshaped with MakeHuman's targets, only face, neck and hands kept and simplified; clothes, boots, belt, pouch and both pictures are our own |

Everything else that is seen so far is built by code.
