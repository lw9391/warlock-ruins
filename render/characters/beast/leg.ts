import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Rig, Side } from './rig.ts';

/** What a paw should do, seen from the body. */
export interface PawTarget {
  /** The point of the toes on the ground. */
  readonly tip: Vector3;
  /** Radians that the paw points to the left. */
  yaw: number;
  /** Radians that the paw is raised on its toes. */
  roll: number;
  /** From 0, flat on what it stands on, to 1, hanging from the leg. */
  limp: number;
  /** Radians that the joint above the paw folds: the wrist of a front leg, the heel of a hind one. */
  fold: number;
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
/** A leg never becomes quite straight, or it would snap at the knee. */
const STRAIGHTEST = 0.985;
/** The share of that at which the paw should let go of the ground. */
const STRAINED = 0.995;
/** Metres that a shoulder blade gives way when its paw is far off. */
const BLADE_REACH = 0.06;
/** The share of the leg's swing that the shoulder blade does. */
const BLADE_SHARE = 0.36;
const BLADE_MOST = 0.5;
/** Elbows and knees point a little outwards. */
const OUTWARDS = 0.1;
/** Radians that the heel unfolds for each radian of the knee: one tendon runs over both. */
const HEEL_FOLLOWS = 0.85;
/** Radians that hanging toes curl. */
const CURL = 0.35;

/** Metres from the ball of a paw to the tip of its toes. */
export const TOES = 0.105;

const basis = new Matrix4();
const [side, third] = [new Vector3(), new Vector3()];

/** A turn that brings +Y onto `along`, and +X as near to `across` as it can. */
function frame(along: Vector3, across: Vector3, target: Quaternion): Quaternion {
  side.copy(across).addScaledVector(along, -across.dot(along)).normalize();
  third.crossVectors(side, along);
  return target.setFromRotationMatrix(basis.makeBasis(side, along, third));
}

const [to, dir, pole, lateral, bone, joint, slide, ball] = Array.from(
  { length: 8 },
  () => new Vector3(),
) as [Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3];
const [now, bent, upperTurn, lowerTurn, endTurn, flat, blade] = Array.from(
  { length: 7 },
  () => new Quaternion(),
) as [Quaternion, Quaternion, Quaternion, Quaternion, Quaternion, Quaternion, Quaternion];

/**
 * One leg: finds the turns of its bones for a place of the paw. The lower two bones are first bent
 * against each other, which makes them one, and then two bones have to reach over a distance.
 */
export class Leg {
  readonly #rig: Rig;
  readonly #front: boolean;
  readonly #sign: number;
  readonly #names: readonly [
    'upperarm_l' | 'upperarm_r' | 'thigh_l' | 'thigh_r',
    'forearm_l' | 'forearm_r' | 'shin_l' | 'shin_r',
    'hand_l' | 'hand_r' | 'foot_l' | 'foot_r',
    'fingers_l' | 'fingers_r' | 'toes_l' | 'toes_r',
  ];
  readonly #blade: 'scapula_l' | 'scapula_r';
  /** Bones as they lie at rest, from joint to joint. */
  readonly #upper: Vector3;
  readonly #lower: Vector3;
  readonly #end: Vector3;
  /** From the ball of the paw to the tip of the toes on the ground. */
  readonly #toes: Vector3;
  readonly #restKnee: number;
  readonly #restReach: Vector3;
  /** Where the tip of the toes stands at rest. */
  readonly restTip: Vector3;

  constructor(rig: Rig, front: boolean, letter: Side) {
    this.#rig = rig;
    this.#front = front;
    this.#sign = letter === 'l' ? 1 : -1;
    this.#blade = `scapula_${letter}`;
    this.#names = front
      ? [`upperarm_${letter}`, `forearm_${letter}`, `hand_${letter}`, `fingers_${letter}`]
      : [`thigh_${letter}`, `shin_${letter}`, `foot_${letter}`, `toes_${letter}`];
    const [root, knee, ankle, paw] = this.#names.map((name) => rig.joint(name).rest) as [
      Vector3,
      Vector3,
      Vector3,
      Vector3,
    ];
    this.#upper = knee.clone().sub(root);
    this.#lower = ankle.clone().sub(knee);
    this.#end = paw.clone().sub(ankle);
    this.#toes = new Vector3(0, -paw.y, TOES);
    this.restTip = paw.clone().add(this.#toes);
    this.#restKnee = this.#upper.angleTo(this.#lower.clone().add(this.#end));
    this.#restReach = paw.clone().sub(rig.joint(this.#blade).rest);
  }

  /**
   * `load`, from 0 to 1, is how much of the body the leg carries: it pushes the shoulder up.
   * Returns whether the leg only just reaches the paw, or no more.
   */
  pose(target: PawTarget, load: number, hold: { readonly bladeUp: number }): boolean {
    const rig = this.#rig;
    const [upperName, lowerName, endName, pawName] = this.#names;
    flat.setFromAxisAngle(Y, target.yaw).multiply(now.setFromAxisAngle(X, target.roll));
    ball.copy(this.#toes).negate().applyQuaternion(flat).add(target.tip);
    if (this.#front) this.#slideBlade(load, hold.bladeUp);

    const root = rig.joint(upperName);
    const { parent } = root;
    if (!parent) throw new Error('A leg hangs from something');
    joint.copy(root.offset).applyQuaternion(parent.turn).add(parent.place);
    to.copy(ball).sub(joint);

    const long = this.#upper.length();
    let distance = to.length();
    const fold = this.#front ? target.fold : this.#heel(distance, target.fold);
    // Bent at the wrist or heel, the lower two bones are one that runs straight to the paw.
    bone.copy(this.#end).applyAxisAngle(X, fold).add(this.#lower);
    const short = bone.length();
    const most = (long + short) * STRAIGHTEST;
    const strained = distance > most * STRAINED;
    distance = Math.min(most, Math.max(Math.abs(long - short) * 1.02, distance));
    dir.copy(to).normalize();
    // Elbows bend backwards, knees forwards, both in a plane that leans a little outwards.
    pole.set(this.#sign * OUTWARDS, 0, this.#front ? -1 : 1).applyQuaternion(parent.turn);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    lateral.crossVectors(this.#front ? dir : pole, this.#front ? pole : dir).normalize();
    const cos = (long * long + distance * distance - short * short) / (2 * long * distance);
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));

    third.copy(dir).multiplyScalar(cos).addScaledVector(pole, sin);
    const knee = side.copy(joint).addScaledVector(third, long).clone();
    this.#aim(this.#upper, third.clone(), upperTurn);
    third.copy(joint).addScaledVector(dir, distance).sub(knee).normalize();
    this.#aim(bone, third.clone(), lowerTurn);
    rig.turn(upperName, upperTurn);
    rig.turn(lowerName, lowerTurn);
    endTurn.copy(lowerTurn).multiply(bent.setFromAxisAngle(X, fold));
    rig.turn(endName, endTurn);
    bent.setFromAxisAngle(X, CURL).premultiply(endTurn);
    rig.turn(pawName, flat.slerp(bent, target.limp));
    return strained;
  }

  /** The turn that brings a bone from its resting direction to `way`, in the plane of the leg. */
  #aim(rest: Vector3, way: Vector3, target: Quaternion): void {
    const direction = rest.clone().normalize();
    frame(way, lateral, target);
    target.multiply(frame(direction, X, now).invert());
  }

  /** The shoulder blade turns with the leg, rises under load, and reaches for a far paw. */
  #slideBlade(load: number, up: number): void {
    const { offset, parent } = this.#rig.joint(this.#blade);
    if (!parent) throw new Error('A shoulder blade hangs from something');
    joint.copy(offset).applyQuaternion(parent.turn).add(parent.place);
    to.copy(ball).sub(joint).applyQuaternion(now.copy(parent.turn).invert());
    const swing = Math.atan2(-to.z, -to.y) - Math.atan2(-this.#restReach.z, -this.#restReach.y);
    const turn = Math.max(-BLADE_MOST, Math.min(BLADE_MOST, swing * BLADE_SHARE));
    blade.setFromAxisAngle(X, turn);
    const far = to.length() - this.#restReach.length();
    const reach = Math.max(-1, Math.min(1, far / 0.12)) * BLADE_REACH;
    slide.copy(to).normalize().multiplyScalar(Math.max(-0.02, reach));
    slide.y += up * load;
    // It lies on the ribs, so it slides along them and never sideways.
    slide.x = 0;
    slide.applyQuaternion(parent.turn);
    this.#rig.turn(this.#blade, blade.premultiply(parent.turn), slide);
  }

  /** How far the heel is folded, given that it opens and closes together with the knee. */
  #heel(distance: number, extra: number): number {
    const long = this.#upper.length();
    let [low, high] = [-1.9, 1.1];
    for (let i = 0; i < 12; i++) {
      const fold = (low + high) / 2;
      const short = bone.copy(this.#end).applyAxisAngle(X, fold).add(this.#lower).length();
      const reach = Math.min((long + short) * STRAIGHTEST, distance);
      const cos = (reach * reach - long * long - short * short) / (2 * long * short);
      const straightness = this.#restKnee - Math.acos(Math.max(-1, Math.min(1, cos)));
      if (fold < straightness * HEEL_FOLLOWS + extra) low = fold;
      else high = fold;
    }
    return (low + high) / 2;
  }
}
