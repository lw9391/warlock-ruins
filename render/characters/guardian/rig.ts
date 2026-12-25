import { Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from 'three';
import { boneOf } from '../../heroes/pose.ts';

export const FINGERS = ['index', 'middle', 'ring', 'little', 'thumb'] as const;
export type Finger = (typeof FINGERS)[number];
/** The stones of one hand: the palm in two parts, what is left of the wrist, three for each finger. */
export const STONES = [
  'palm',
  'edge',
  'wrist',
  ...FINGERS.flatMap((name) => [`${name}_1`, `${name}_2`, `${name}_3`] as const),
] as const;
export type Stone = (typeof STONES)[number];
export type Side = 'l' | 'r';

export const PLATES = ['mask_brow', 'mask_l', 'mask_r'] as const;
export const CRACKS = ['crack_brow', 'crack_l', 'crack_r'] as const;
export const CREST = [1, 2, 3, 4, 5, 6, 7].map((i) => `crest_${i}`);
export const NECK = ['base', 'neck_1', 'neck_2'] as const;
/** The flames in the bowls at the front corners of its plinth. */
export const FLAMES = (['l', 'r'] as const).flatMap((side) =>
  [1, 2, 3].map((i) => `flame_${i}_${side}`),
);
export const HEAD_BONES: readonly string[] = [
  ...NECK,
  'head',
  'jaw',
  'lid_l',
  'lid_r',
  ...PLATES,
  ...CRACKS,
  'ear_l',
  'ear_r',
  ...CREST,
  ...FLAMES,
];
export const BONE_NAMES: readonly string[] = [
  ...HEAD_BONES,
  ...(['l', 'r'] as const).flatMap((side) => STONES.map((name) => `${name}_${side}`)),
];

export interface Joint {
  readonly bone: Object3D;
  readonly parent: Joint | undefined;
  /** Where it lies in the resting body, and from its parent. */
  readonly rest: Vector3;
  readonly offset: Vector3;
  /** Where it lies now and how far it has turned since rest, seen from the root. */
  readonly place: Vector3;
  readonly turn: Quaternion;
  /** The outermost points of its stone at rest, seen from the joint. */
  readonly outline: readonly Vector3[];
}

const inverse = new Quaternion();

/**
 * All bones, each a stone of its own. No bone of the file is turned at rest (bones.py), so a turn
 * seen from the root is all there is to know about one. Metres; its left is +X, ahead is +Z, and the
 * floor is at 0.
 */
export class Rig {
  readonly #joints: ReadonlyMap<string, Joint>;

  /** `body` is in its resting pose. */
  constructor(body: Object3D) {
    body.updateMatrixWorld(true);
    const outlines = outlinesOf(body);
    const joints = new Map<string, Joint>();
    for (const name of BONE_NAMES) {
      const bone = boneOf(body, name);
      const rest = body.worldToLocal(bone.getWorldPosition(new Vector3()));
      const parent = joints.get(bone.parent?.name ?? '');
      const offset = rest.clone().sub(parent?.rest ?? new Vector3());
      const outline = outlines.get(name) ?? [];
      const turn = new Quaternion();
      joints.set(name, { bone, parent, rest, offset, place: rest.clone(), turn, outline });
    }
    this.#joints = joints;
  }

  joint(name: string): Joint {
    const joint = this.#joints.get(name);
    if (!joint) throw new Error(`There is no bone "${name}"`);
    return joint;
  }

  /** Puts a bone somewhere, seen from the root. Its parent has to be in its place already. */
  put(joint: Joint, place: Vector3, turn: Quaternion): void {
    const { bone, parent } = joint;
    joint.place.copy(place);
    joint.turn.copy(turn);
    if (!parent) {
      bone.position.copy(place);
      bone.quaternion.copy(turn);
      return;
    }
    inverse.copy(parent.turn).invert();
    bone.quaternion.multiplyQuaternions(inverse, turn);
    bone.position.copy(place).sub(parent.place).applyQuaternion(inverse);
  }

  /** Turns a bone about its joint and moves it, both as seen from its parent. */
  turn(name: string, turn: Quaternion, slide?: Vector3): void {
    const joint = this.joint(name);
    const { bone, parent, offset } = joint;
    bone.quaternion.copy(turn);
    bone.position.copy(offset);
    if (slide) bone.position.add(slide);
    joint.place.copy(bone.position);
    joint.turn.copy(turn);
    if (!parent) return;
    joint.place.applyQuaternion(parent.turn).add(parent.place);
    joint.turn.premultiply(parent.turn);
  }
}

/** Directions in which the outermost point of a stone is looked for, in so many steps each way. */
const waysOf = (steps: number): Vector3[] => {
  const along = Array.from({ length: 2 * steps + 1 }, (_, i) => i - steps);
  return along.flatMap((x) => along.flatMap((y) => along.map((z) => new Vector3(x, y, z))));
};
const WAYS = waysOf(1);
/** The plates of the mask are bowed and have many points: a few more of them. */
const WAYS_OF_PLATES = waysOf(2);

/** For each bone the outermost points of what follows it, seen from its joint. */
function outlinesOf(body: Object3D): Map<string, Vector3[]> {
  const found = new Map<string, Vector3[]>();
  body.traverse((item) => {
    if (!(item instanceof SkinnedMesh)) return;
    const { geometry, skeleton } = item as SkinnedMesh;
    const [places, bones] = [geometry.getAttribute('position'), geometry.getAttribute('skinIndex')];
    const toJoint = skeleton.boneInverses.map((matrix) =>
      new Matrix4().multiplyMatrices(matrix, item.bindMatrix),
    );
    const ways = skeleton.bones.map(({ name }) =>
      name.startsWith('mask') ? WAYS_OF_PLATES : WAYS,
    );
    const best = ways.map((all) => all.map(() => ({ far: -Infinity, at: new Vector3() })));
    const point = new Vector3();
    for (let i = 0; i < places.count; i++) {
      const bone = bones.getX(i);
      const matrix = toJoint[bone];
      if (!matrix) continue;
      point.fromBufferAttribute(places, i).applyMatrix4(matrix);
      best[bone]?.forEach((most, way) => {
        const far = point.dot(ways[bone]?.[way] ?? point);
        if (far <= most.far) return;
        most.far = far;
        most.at.copy(point);
      });
    }
    skeleton.bones.forEach((bone, i) => {
      const seen = new Map(
        best[i]?.filter(({ far }) => far > -Infinity).map(({ at }) => [at.toArray().join(), at]),
      );
      found.set(bone.name, [...seen.values()]);
    });
  });
  return found;
}
