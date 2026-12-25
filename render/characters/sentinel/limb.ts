import { Matrix4, Quaternion, Vector3 } from 'three';
import type { BoneName, Rig } from './rig.ts';

/** An arm or a leg never becomes quite straight, or it would snap at the joint. */
const STRAIGHTEST = 0.992;
/** Nor does it fold flat: stones are in the way. */
const FOLDED = 0.42;
/** Metres before its full length in which an arm already gives way. An elbow that comes out of a
 * straight arm would shoot out otherwise. */
const GIVES = 0.02;

const basis = new Matrix4();
const third = new Vector3();
const [dir, side, elbow, lateral, from] = Array.from({ length: 5 }, () => new Vector3()) as [
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
];
const turned = new Quaternion();

/** The turn that brings +Y onto `along` and +X onto `across`, which are at right angles. */
function frame(along: Vector3, across: Vector3, target: Quaternion): Quaternion {
  third.crossVectors(across, along);
  return target.setFromRotationMatrix(basis.makeBasis(across, along, third));
}

/** Two bones that reach from a joint to a point. */
export class Limb {
  readonly #rig: Rig;
  readonly #upper: BoneName;
  readonly #lower: BoneName;
  readonly #long: number;
  readonly #short: number;
  /** Undo how the two bones lie at rest. */
  readonly #upperRest = new Quaternion();
  readonly #lowerRest = new Quaternion();
  /** At rest: from the first joint to the last, and to the one between them. */
  readonly #straight = new Vector3();
  readonly #bent = new Vector3();

  readonly #soft: boolean;

  /** A `soft` one does not reach the furthest places exactly. */
  constructor(rig: Rig, upper: BoneName, lower: BoneName, end: BoneName, soft = false) {
    this.#rig = rig;
    this.#soft = soft;
    this.#upper = upper;
    this.#lower = lower;
    const [a, b, c] = [upper, lower, end].map((name) => rig.joint(name).rest) as [
      Vector3,
      Vector3,
      Vector3,
    ];
    const [first, second] = [b.clone().sub(a), c.clone().sub(b)];
    this.#straight.copy(c).sub(a).normalize();
    this.#bent.copy(first);
    this.#long = first.length();
    this.#short = second.length();
    first.normalize();
    second.normalize();
    const across = new Vector3().crossVectors(second, first).normalize();
    frame(first, across, this.#upperRest).invert();
    frame(second, across, this.#lowerRest).invert();
  }

  /** Metres that it reaches at most. */
  get reach(): number {
    return (this.#long + this.#short) * STRAIGHTEST;
  }

  #within(wanted: number): number {
    const over = (wanted - this.reach) / GIVES;
    if (!this.#soft) return Math.min(this.reach, wanted);
    // Far below its length this is `wanted`, far above it `reach`, and in between without a corner.
    return over > 30 ? this.reach : wanted - GIVES * Math.log1p(Math.exp(over));
  }

  /** Where the joint between them points if the whole limb is only turned from rest to `target`. */
  poleTo(target: Vector3, pole: Vector3): Vector3 {
    this.#rig.hanging(this.#upper, from);
    dir.copy(target).sub(from).normalize();
    return pole.copy(this.#bent).applyQuaternion(turned.setFromUnitVectors(this.#straight, dir));
  }

  /**
   * Turns both bones so that the far end comes to `target`, which is moved there where they do not
   * reach. The joint between them points to `pole`.
   */
  pose(target: Vector3, pole: Vector3): void {
    const rig = this.#rig;
    rig.hanging(this.#upper, from);
    dir.copy(target).sub(from);
    const wanted = dir.length();
    const [long, short] = [this.#long, this.#short];
    const distance = Math.max((long + short) * FOLDED, this.#within(wanted));
    dir.multiplyScalar(1 / Math.max(wanted, 1e-6));
    side.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    const cos = (long * long + distance * distance - short * short) / (2 * long * distance);
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    target.copy(from).addScaledVector(dir, distance);
    lateral.crossVectors(dir, side).normalize();
    elbow.copy(dir).multiplyScalar(cos).addScaledVector(side, sin);
    rig.turn(this.#upper, frame(elbow, lateral, turned).multiply(this.#upperRest));
    elbow.multiplyScalar(long).add(from);
    dir.copy(target).sub(elbow).normalize();
    rig.turn(this.#lower, frame(dir, lateral, turned).multiply(this.#lowerRest));
  }
}
