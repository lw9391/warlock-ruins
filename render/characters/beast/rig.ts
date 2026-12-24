import { Quaternion, Vector3, type Object3D } from 'three';
import { boneOf } from '../../heroes/pose.ts';

const MIDDLE = [
  'pelvis',
  'spine_1',
  'spine_2',
  'spine_3',
  'chest',
  'neck_1',
  'neck_2',
  'head',
  'jaw',
  'ribs',
  'belly',
  'tail_1',
  'tail_2',
  'tail_3',
  'tail_4',
  'tail_5',
] as const;
const SIDED = [
  'ear',
  'scapula',
  'upperarm',
  'forearm',
  'hand',
  'fingers',
  'thigh',
  'shin',
  'foot',
  'toes',
] as const;

export type Side = 'l' | 'r';
export type BoneName = (typeof MIDDLE)[number] | `${(typeof SIDED)[number]}_${Side}`;

export const BONE_NAMES: readonly BoneName[] = [
  ...MIDDLE,
  ...SIDED.flatMap((name) => [`${name}_l`, `${name}_r`] as const),
];

interface Joint {
  readonly bone: Object3D;
  readonly parent: Joint | undefined;
  /** Where it lies in the resting body. */
  readonly rest: Vector3;
  /** From the parent, in the resting body. */
  readonly offset: Vector3;
  /** Where it lies now, seen from the body. */
  readonly place: Vector3;
  /** How far the body has turned here since rest. */
  readonly turn: Quaternion;
}

const inverse = new Quaternion();

/**
 * The bones, posed from the hips outwards. No bone of the file is turned at rest (skeleton.py), so
 * a turn seen from the body is all there is to know about a bone. Metres; the left is +X, ahead +Z.
 */
export class Rig {
  readonly #joints: ReadonlyMap<string, Joint>;

  /** `body` is in its resting pose. */
  constructor(body: Object3D) {
    body.updateMatrixWorld(true);
    const joints = new Map<string, Joint>();
    for (const name of BONE_NAMES) {
      const bone = boneOf(body, name);
      const rest = body.worldToLocal(bone.getWorldPosition(new Vector3()));
      const parent = joints.get(bone.parent?.name ?? '');
      const offset = rest.clone().sub(parent?.rest ?? new Vector3());
      const turn = new Quaternion();
      joints.set(name, { bone, parent, rest, offset, place: rest.clone(), turn });
    }
    this.#joints = joints;
  }

  joint(name: BoneName): Joint {
    const joint = this.#joints.get(name);
    if (!joint) throw new Error(`There is no bone "${name}"`);
    return joint;
  }

  /**
   * Turns a bone, as seen from the body, after its parent has been turned. `slide` moves it away
   * from its joint, also seen from the body.
   */
  turn(name: BoneName, turn: Quaternion, slide?: Vector3): void {
    const joint = this.joint(name);
    const { bone, parent, offset, place } = joint;
    joint.turn.copy(turn);
    place.copy(offset);
    if (parent) place.applyQuaternion(parent.turn).add(parent.place);
    if (slide) place.add(slide);
    if (!parent) {
      bone.quaternion.copy(turn);
      bone.position.copy(place);
      return;
    }
    inverse.copy(parent.turn).invert();
    bone.quaternion.multiplyQuaternions(inverse, turn);
    if (slide) bone.position.copy(place).sub(parent.place).applyQuaternion(inverse);
  }

  /** Leaves a bone as its parent carries it. */
  follow(name: BoneName, slide?: Vector3): void {
    const { parent } = this.joint(name);
    if (parent) this.turn(name, parent.turn, slide);
  }
}
