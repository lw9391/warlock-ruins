import { Quaternion, Vector3, type Object3D } from 'three';
import { boneOf } from '../../heroes/pose.ts';

/** Every bone after its parent. Each carries whole stones (tools/assets/sentinel/joints.py). */
export const BONE_NAMES = [
  'pelvis',
  'waist',
  'chest',
  'head',
  'core',
  'crest',
  'slab_l',
  'slab_r',
  'ribs_l',
  'ribs_r',
  'shoulder_l',
  'shoulder_r',
  'upperarm_l',
  'forearm_l',
  'shield',
  'upperarm_r',
  'forearm_r',
  'fist',
  'tasset_l',
  'tasset_r',
  'thigh_l',
  'shin_l',
  'foot_l',
  'thigh_r',
  'shin_r',
  'foot_r',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

export interface Joint {
  readonly bone: Object3D;
  readonly parent: Joint | undefined;
  /** Where it lies in the resting body. */
  readonly rest: Vector3;
  /** From the parent, in the resting body. */
  readonly offset: Vector3;
  /** Where it lies now, seen from the root. */
  readonly place: Vector3;
  /** How far the bone has turned since rest, seen from the root. */
  readonly turn: Quaternion;
}

const inverse = new Quaternion();
const hangs = new Vector3();

/**
 * The bones, posed from the hips outwards. None is turned at rest, so a turn seen from the root is
 * all there is to know about a bone. Metres; the left is +X, ahead +Z.
 */
export class Rig {
  readonly #joints: Readonly<Record<BoneName, Joint>>;

  /** `body` is in its resting pose. */
  constructor(body: Object3D) {
    body.updateMatrixWorld(true);
    const joints: Partial<Record<string, Joint>> = {};
    for (const name of BONE_NAMES) {
      const bone = boneOf(body, name);
      const rest = body.worldToLocal(bone.getWorldPosition(new Vector3()));
      const parent = joints[bone.parent?.name ?? ''];
      const offset = rest.clone().sub(parent?.rest ?? new Vector3());
      joints[name] = { bone, parent, rest, offset, place: rest.clone(), turn: new Quaternion() };
    }
    this.#joints = joints as Record<BoneName, Joint>;
  }

  joint(name: BoneName): Joint {
    return this.#joints[name];
  }

  /** Where a joint is while its bone hangs from its parent as at rest. */
  hanging(name: BoneName, target: Vector3): Vector3 {
    const { parent, offset } = this.#joints[name];
    target.copy(offset);
    return parent ? target.applyQuaternion(parent.turn).add(parent.place) : target;
  }

  /** Turns a bone in its joint. `slide` moves it out of it, seen from the root. */
  turn(name: BoneName, turn: Quaternion, slide?: Vector3): void {
    this.hanging(name, hangs);
    if (slide) hangs.add(slide);
    this.put(name, hangs, turn);
  }

  /** Puts a bone anywhere, whatever its parent does. */
  put(name: BoneName, place: Vector3, turn: Quaternion): void {
    const joint = this.#joints[name];
    const { bone, parent } = joint;
    joint.turn.copy(turn);
    joint.place.copy(place);
    if (!parent) {
      bone.quaternion.copy(turn);
      bone.position.copy(place);
      return;
    }
    inverse.copy(parent.turn).invert();
    bone.quaternion.multiplyQuaternions(inverse, turn);
    bone.position.copy(place).sub(parent.place).applyQuaternion(inverse);
  }
}
