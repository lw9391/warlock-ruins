import { Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { boneOf } from '../../heroes/pose.ts';

/** The net that the cloth is stretched over: see tools/assets/wraith/joints.py. */
export const COLUMNS = 10;
export const ROWS = 9;
/** The first row in which the back is closed. */
export const CLOSED = 3;
/** Joints of an arm before the hand, and of the rag that hangs from its sleeve. */
export const ARM = 4;
export const FLAP = 2;

export type Side = 'l' | 'r';
export const SIDES = ['l', 'r'] as const;

const count = (length: number): number[] => Array.from({ length }, (_, i) => i);
export const clothBone = (column: number, row: number): string => `cloth_${column}_${row}`;

export const BONE_NAMES: readonly string[] = [
  'mask',
  ...SIDES.flatMap((side) => [
    ...count(ARM).map((i) => `arm_${side}_${i}`),
    ...['hand', 'fingers', 'thumb'].map((name) => `${name}_${side}`),
    ...count(FLAP).map((i) => `flap_${side}_${i}`),
  ]),
  ...count(COLUMNS).flatMap((column) => count(ROWS).map((row) => clothBone(column, row))),
];

/** Metres that the whole figure hangs above where it rests in the file, whose lowest tip is at 0. */
export const HOVER = 0.15;

const [across, up, ahead] = [new Vector3(), new Vector3(), new Vector3()];
const frame = new Matrix4();

/** The turn of something that points `down` and has `side` to its left. Neither has to be exact. */
export function facing(down: Vector3, side: Vector3, result: Quaternion): Quaternion {
  up.copy(down).negate().normalize();
  across.copy(side).addScaledVector(up, -side.dot(up));
  if (across.lengthSq() < 1e-8) across.set(1, 0, 0).addScaledVector(up, -up.x);
  across.normalize();
  ahead.crossVectors(across, up);
  return result.setFromRotationMatrix(frame.makeBasis(across, up, ahead));
}

const [spot, turned] = [new Vector3(), new Quaternion()];

/** A bone, and where the last two steps of the movement had it. */
export interface Held {
  readonly bone: Object3D;
  readonly rest: Vector3;
  readonly place: Vector3;
  readonly turn: Quaternion;
  readonly placeBefore: Vector3;
  readonly turnBefore: Quaternion;
}

/**
 * All bones hang side by side in the body's own space, unturned at rest, so each is simply put
 * where it belongs. Everything that moves is worked out with the axes of the world and the root as
 * its middle, and only comes back into the body's turn here. The movement goes on in steps that are
 * always equally long, whatever the screen does, so what is shown lies between two of them.
 */
export class Rig {
  readonly #bones: ReadonlyMap<string, Held>;
  readonly #all: readonly Held[];
  readonly #back = new Quaternion();

  /** `body` is in its resting pose. */
  constructor(body: Object3D) {
    this.#bones = new Map(
      BONE_NAMES.map((name) => {
        const bone = boneOf(body, name);
        const held = {
          bone,
          rest: bone.position.clone(),
          place: new Vector3(),
          turn: new Quaternion(),
          placeBefore: new Vector3(),
          turnBefore: new Quaternion(),
        };
        return [name, held];
      }),
    );
    this.#all = [...this.#bones.values()];
  }

  /** Where a bone is at rest, seen from the body, and hanging as high as in the game. */
  rest(name: string): Vector3 {
    const { rest } = this.held(name);
    return rest.clone().setY(rest.y + HOVER);
  }

  held(name: string): Held {
    const held = this.#bones.get(name);
    if (!held) throw new Error(`There is no bone "${name}"`);
    return held;
  }

  /** What has been put so far is the step before from now on. */
  keep(): void {
    for (const { place, turn, placeBefore, turnBefore } of this.#all) {
      placeBefore.copy(place);
      turnBefore.copy(turn);
    }
  }

  /** Moves the bones to between the last two steps. `root` is the turn of the root. */
  show(root: Quaternion, share: number): void {
    const back = this.#back.copy(root).invert();
    for (const { bone, place, turn, placeBefore, turnBefore } of this.#all) {
      bone.position.copy(spot.lerpVectors(placeBefore, place, share).applyQuaternion(back));
      turned.copy(turnBefore);
      if (share > 0) turned.slerp(turn, share);
      bone.quaternion.copy(back).multiply(turned);
    }
  }
}
