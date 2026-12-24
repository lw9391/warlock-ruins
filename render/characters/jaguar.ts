import {
  Bone,
  Matrix4,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { MeshBuilder } from '../mesh-builder.ts';
import { PALETTE } from '../palette.ts';
import { seededRandom } from '../random.ts';

/** Where each bone sits in the resting pose, in metres. It faces -Z, like everything else. */
const BONES = {
  hips: { parent: null, at: [0, 0.78, 0.45] },
  chest: { parent: 'hips', at: [0, 0.8, -0.35] },
  head: { parent: 'chest', at: [0, 0.92, -0.8] },
  jaw: { parent: 'head', at: [0, 0.78, -0.9] },
  tail: { parent: 'hips', at: [0, 0.85, 0.72] },
  tailTip: { parent: 'tail', at: [0, 0.85, 1.2] },
  legFrontLeft: { parent: 'chest', at: [-0.24, 0.72, -0.45] },
  pawFrontLeft: { parent: 'legFrontLeft', at: [-0.24, 0.36, -0.42] },
  legFrontRight: { parent: 'chest', at: [0.24, 0.72, -0.45] },
  pawFrontRight: { parent: 'legFrontRight', at: [0.24, 0.36, -0.42] },
  legBackLeft: { parent: 'hips', at: [-0.24, 0.74, 0.5] },
  pawBackLeft: { parent: 'legBackLeft', at: [-0.24, 0.36, 0.6] },
  legBackRight: { parent: 'hips', at: [0.24, 0.74, 0.5] },
  pawBackRight: { parent: 'legBackRight', at: [0.24, 0.36, 0.6] },
} as const satisfies Record<
  string,
  { parent: string | null; at: readonly [number, number, number] }
>;

type BoneName = keyof typeof BONES;
const BONE_NAMES = Object.keys(BONES) as BoneName[];

let shape: BufferGeometry | undefined;

/** A long basalt body under an oversized bone-white mask. About 1,900 triangles. */
export function jaguarGeometry(): BufferGeometry {
  if (shape) return shape;
  const builder = new MeshBuilder(seededRandom(41));
  const stone = PALETTE.basalt;
  const add = (
    bone: BoneName,
    size: readonly [number, number, number],
    at: readonly [number, number, number],
    more: { colour?: string; taper?: number; tilt?: number; roll?: number } = {},
  ): void => {
    builder.block({
      size,
      at,
      colour: more.colour ?? stone,
      bone: BONE_NAMES.indexOf(bone),
      wear: 0.01,
      chamfer: 0.04,
      taper: more.taper ?? 1,
      turn: new Matrix4()
        .makeRotationX(more.tilt ?? 0)
        .multiply(new Matrix4().makeRotationZ(more.roll ?? 0)),
    });
  };

  add('hips', [0.46, 0.44, 0.6], [0, 0.8, 0.45], { taper: 0.8 });
  add('hips', [0.38, 0.34, 0.36], [0, 0.78, 0.08], { taper: 0.85 });
  add('chest', [0.54, 0.54, 0.62], [0, 0.82, -0.35], { taper: 0.8 });
  add('chest', [0.36, 0.36, 0.34], [0, 0.92, -0.7], { tilt: 0.4 });
  // Shoulders, and plates along the back: monsters are sharp triangles.
  for (const side of [-1, 1]) {
    add('chest', [0.2, 0.42, 0.34], [side * 0.27, 0.78, -0.42], { taper: 0.6 });
    add('hips', [0.2, 0.4, 0.38], [side * 0.24, 0.78, 0.5], { taper: 0.6 });
  }
  for (let i = 0; i < 6; i++) {
    const z = -0.55 + i * 0.23;
    add(z < 0.05 ? 'chest' : 'hips', [0.08, 0.26 - i * 0.02, 0.18], [0, 1.12 - i * 0.015, z], {
      taper: 0.1,
      tilt: 0.35,
    });
  }

  const bone = { colour: PALETTE.bone };
  add('head', [0.62, 0.5, 0.2], [0, 1.0, -1.0], { ...bone, taper: 0.8 });
  add('head', [0.4, 0.2, 0.3], [0, 0.9, -1.16], { ...bone, taper: 0.7 });
  add('head', [0.44, 0.4, 0.32], [0, 0.98, -0.8]);
  add('head', [0.5, 0.1, 0.12], [0, 1.18, -1.09], { ...bone, taper: 0.8, tilt: -0.3 });
  for (const side of [-1, 1]) {
    add('head', [0.2, 0.36, 0.1], [side * 0.27, 1.34, -0.95], { ...bone, taper: 0.1 });
    add('head', [0.13, 0.08, 0.06], [side * 0.16, 1.05, -1.1], { colour: '#15141B' });
    add('head', [0.1, 0.34, 0.1], [side * 0.33, 0.88, -1.02], { ...bone, taper: 0.4 });
    add('head', [0.05, 0.14, 0.05], [side * 0.13, 0.76, -1.24], {
      ...bone,
      taper: 0.2,
      tilt: Math.PI,
    });
  }
  add('jaw', [0.32, 0.1, 0.34], [0, 0.74, -1.08], { colour: '#26252E' });

  add('tail', [0.11, 0.11, 0.5], [0, 0.85, 0.95]);
  add('tailTip', [0.09, 0.09, 0.46], [0, 0.85, 1.4]);
  add('tailTip', [0.16, 0.16, 0.2], [0, 0.85, 1.66], { taper: 0.5 });

  for (const [leg, paw, x, z, foot] of [
    ['legFrontLeft', 'pawFrontLeft', -0.24, -0.45, -0.42],
    ['legFrontRight', 'pawFrontRight', 0.24, -0.45, -0.42],
    ['legBackLeft', 'pawBackLeft', -0.24, 0.5, 0.6],
    ['legBackRight', 'pawBackRight', 0.24, 0.5, 0.6],
  ] as const) {
    add(leg, [0.17, 0.44, 0.22], [x, 0.54, (z + foot) / 2], { taper: 1.2 });
    add(paw, [0.13, 0.34, 0.15], [x, 0.22, foot], { taper: 1.15 });
    add(paw, [0.2, 0.1, 0.28], [x, 0.05, foot - 0.06], { taper: 0.8 });
  }

  shape = builder.buildSkinned({ darkBase: 0.3 });
  return shape;
}

/** The Jaguar Husk: rigid stone parts moved by code. One mesh, one draw call. */
export class Jaguar {
  readonly mesh: SkinnedMesh;
  readonly #bones: Readonly<Record<BoneName, Bone>>;

  constructor(material: Material) {
    const bones = Object.fromEntries(BONE_NAMES.map((name) => [name, new Bone()])) as Record<
      BoneName,
      Bone
    >;
    for (const name of BONE_NAMES) {
      const { parent, at } = BONES[name];
      const from = parent === null ? [0, 0, 0] : BONES[parent].at;
      bones[name].position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      if (parent !== null) bones[parent].add(bones[name]);
    }
    this.#bones = bones;
    this.mesh = new SkinnedMesh(jaguarGeometry(), material);
    this.mesh.add(bones.hips);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new Skeleton(BONE_NAMES.map((name) => bones[name])));
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    // Room for every pose, so it need not be measured again each frame.
    this.mesh.boundingSphere = new Sphere(new Vector3(0, 0.8, 0.2), 2.2);
  }

  /** `stride` counts gallops; `effort` goes from 0, standing, to 1, at full speed. */
  pose(stride: number, effort: number): void {
    const bones = this.#bones;
    const phase = stride * Math.PI * 2;
    const swing = (shift: number, size: number): number => Math.sin(phase + shift) * size * effort;
    const breath = Math.sin(phase * 0.5) * 0.03 * (1 - effort);

    bones.hips.position.y = BONES.hips.at[1] + swing(0.6, 0.07) + breath;
    turn(bones.hips, swing(0, 0.16));
    turn(bones.chest, swing(Math.PI, 0.26));
    turn(bones.head, swing(0.3, 0.14) - 0.05 + breath);
    turn(bones.jaw, 0.12 + 0.1 * effort + breath);
    turn(bones.tail, 0.35 + swing(0.8, 0.3), Math.sin(phase * 0.5) * 0.25);
    turn(bones.tailTip, 0.3 + swing(1.6, 0.35), Math.sin(phase * 0.5 - 0.8) * 0.35);
    // The front pair reaches while the back pair pushes, each with one leg a little ahead.
    turn(bones.legFrontLeft, swing(0, 0.8));
    turn(bones.legFrontRight, swing(-0.5, 0.8));
    turn(bones.legBackLeft, swing(Math.PI, 0.8));
    turn(bones.legBackRight, swing(Math.PI - 0.5, 0.8));
    turn(bones.pawFrontLeft, effort * (-0.45 + 0.45 * Math.sin(phase + 1.2)));
    turn(bones.pawFrontRight, effort * (-0.45 + 0.45 * Math.sin(phase + 0.7)));
    turn(bones.pawBackLeft, effort * (0.35 + 0.4 * Math.sin(phase + Math.PI + 1.2)));
    turn(bones.pawBackRight, effort * (0.35 + 0.4 * Math.sin(phase + Math.PI + 0.7)));
  }
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const sideways = new Quaternion();

function turn(bone: Bone, pitch: number, yaw = 0): void {
  bone.quaternion.setFromAxisAngle(X, pitch);
  if (yaw !== 0) bone.quaternion.premultiply(sideways.setFromAxisAngle(Y, yaw));
}
