import { Matrix4, Vector3, type Object3D } from 'three';
import { boneOf, placeIn } from './pose.ts';

const SIDES = ['l', 'r'] as const;

/** The points of the soles that touch the ground, found from the resting pose. */
export class Feet {
  readonly #space: Object3D;
  /** For each foot: heel, ball and toes, each with its bone and its place in that bone. */
  readonly #soles: readonly (readonly (readonly [Object3D, Vector3])[])[];

  /** `space` is the body, with its feet at height 0 and in its resting pose. */
  constructor(space: Object3D) {
    this.#space = space;
    space.updateMatrixWorld(true);
    this.#soles = SIDES.map((side) => {
      const [foot, ball] = [boneOf(space, `foot_${side}`), boneOf(space, `ball_${side}`)];
      const [ankle, joint] = [new Vector3(), new Vector3()];
      placeIn(space, foot, ankle);
      placeIn(space, ball, joint);
      const along = joint.clone().sub(ankle);
      return [
        [foot, ankle.clone().addScaledVector(along, -0.35)] as const,
        [foot, joint.clone()] as const,
        [ball, joint.clone().addScaledVector(along, 0.4)] as const,
      ].map(([bone, point]) => {
        point.y = 0;
        const inverse = new Matrix4().copy(bone.matrixWorld).invert();
        return [bone, space.localToWorld(point).applyMatrix4(inverse)] as const;
      });
    });
  }

  /** Every point of every sole, seen from the body. Its matrices must be up to date. */
  places(): Vector3[][] {
    return this.#soles.map((points) =>
      points.map(([bone, point]) =>
        this.#space.worldToLocal(point.clone().applyMatrix4(bone.matrixWorld)),
      ),
    );
  }

  /**
   * Metres that the ground passes under the body in one cycle of a clip: how fast a foot goes
   * backwards while it carries. `pose` puts the body at a share of the cycle, from 0 to 1.
   */
  stride(pose: (phase: number) => void): number {
    const STEPS = 120;
    const TOUCHING = 0.012;
    const passed: number[] = [];
    let before: Vector3[][] | undefined;
    for (let i = 0; i <= STEPS; i++) {
      pose(i / STEPS);
      this.#space.updateMatrixWorld(true);
      const now = this.places();
      now.forEach((points, foot) => {
        const old = before?.[foot];
        if (!old) return;
        // The lowest point is the one that stands still on the ground.
        const height = (k: number): number => (points[k]?.y ?? 0) + (old[k]?.y ?? 0);
        const lowest = points.reduce((best, _, k) => (height(k) < height(best) ? k : best), 0);
        const [from, to] = [old[lowest], points[lowest]];
        if (!from || !to || Math.max(from.y, to.y) > TOUCHING) return;
        passed.push(from.z - to.z);
      });
      before = now;
    }
    // The middle one, because a foot that is just landing or leaving also comes close to the ground.
    const step = passed.sort((a, b) => a - b)[Math.floor(passed.length / 2)] ?? 0;
    if (step <= 0) throw new Error('A walking clip whose feet carry nothing');
    return step * STEPS;
  }
}
