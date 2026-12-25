import { Quaternion, Vector3 } from 'three';
import { swing, type Spring } from '../../heroes/spring.ts';
import type { Pull } from './cloth.ts';
import type { Posture } from './posture.ts';
import { ARM, type Held, type Rig, type Side } from './rig.ts';

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/** The hand swings a little past where it is wanted. */
const HAND_DAMPING = 0.68;
/** How much of the way that the root goes the hand is left behind at first. */
const LEFT_BEHIND = 0.55;
/** An arm is never quite straight. */
const LONGEST = 0.97;
/** Between shoulder and hand it hangs through to the outside, the back and below, by this share. */
const BOW = { share: 0.44, way: new Vector3(0.75, -0.5, -0.45).normalize() } as const;
/** How strongly the joints between are pulled there (1/s²), and how the air holds them (1/s). */
const JOINTS = { pull: 260, drag: 9 } as const;
/**
 * Air makes waves in an empty sleeve too, that run from the shoulder to the hand: m/s² in still air
 * and in a wind of `full` metres per second, radians per second, and radians from joint to joint.
 */
const WAVES = { calm: 8, strong: 38, full: 3, slow: 2.3, pace: 7.4, later: 0.95 } as const;
/** The same for the rag, which is held less. */
const RAG_WAVES = 0.3;
/** Seconds in which the rag loses the twist that it got when it was blown about. */
const UNTWISTS = 0.3;
/** The rag below the sleeve: the same, and m/s² of its weight and of the stream in the wind-up. */
const RAG = { pull: 30, drag: 2.2, weight: 12, stream: 7, fastest: 14 } as const;
const DEAD = { weight: 10.5, drag: 1, friction: 0.35 } as const;
/** Metres above the floor of a sleeve that lies on it, of one that hangs, and of its long rag. */
const FLOOR = { dead: 0.06, held: 0.07, rag: 0.24 } as const;
/** Wrist to finger ends, as a share of wrist to knuckles; and metres above the floor when they lie. */
const FINGERS = 2.5;
const LYING = 0.035;
/** How much the hand turns as it wants, and not as the arm does. */
const OWN_TURN = 0.7;
const WRIST = { pace: 15, damping: 0.75 } as const;
const ROUNDS = 5;
const SPREAD_OUT = 0.05;
/** Joints of an empty sleeve on the floor can be so near each other, as a share of its length. */
const CRUMPLES = 0.35;

/** Shoulder, joints and hand. */
const POINTS = ARM + 1;

const [goal, line, bow, turnedBow, way] = [
  new Vector3(),
  new Vector3(),
  new Vector3(),
  new Vector3(),
  new Vector3(),
];
const [bent, wanted, turn, handTurn, part] = [
  new Quaternion(),
  new Quaternion(),
  new Quaternion(),
  new Quaternion(),
  new Quaternion(),
];

interface Knot {
  readonly bone: Held;
  readonly rest: Vector3;
  readonly place: Vector3;
  readonly next: Vector3;
  readonly speed: Vector3;
}

/**
 * An empty sleeve with a hand of splinters at its end. The hand is what wants something: it is
 * pulled to where the posture has it. The sleeve hangs between it and the shoulder, and a long rag
 * trails from the wrist.
 */
export class Arm {
  /** 1 on the left, -1 on the right. */
  readonly #sign: number;
  readonly #knots: readonly Knot[];
  readonly #rag: readonly Knot[];
  readonly #lengths: readonly number[];
  readonly #ragLengths: readonly number[];
  readonly #whole: number;
  readonly #hand: readonly [Spring, Spring, Spring] = [spring(), spring(), spring()];
  readonly #wrist = spring();
  readonly #clasp = spring();
  readonly #fingers: Vector3;
  readonly #thumb: Vector3;
  readonly #fingerBone: Held;
  readonly #thumbBone: Held;
  /** From the wrist to the ends of the fingers, at rest. */
  readonly #tips: Vector3;
  #grip = 0;
  #fresh = true;

  constructor(rig: Rig, side: Side) {
    this.#sign = side === 'l' ? 1 : -1;
    const knot = (name: string): Knot => ({
      bone: rig.held(name),
      rest: rig.rest(name),
      place: rig.rest(name),
      next: new Vector3(),
      speed: new Vector3(),
    });
    this.#knots = Array.from({ length: POINTS }, (_, i) =>
      knot(i < ARM ? `arm_${side}_${i}` : `hand_${side}`),
    );
    this.#rag = [0, 1].map((i) => knot(`flap_${side}_${i}`));
    const between = (knots: readonly Knot[]): number[] =>
      knots.slice(1).map(({ rest }, i) => rest.distanceTo(knots[i]?.rest ?? rest));
    this.#lengths = between(this.#knots);
    this.#ragLengths = between(this.#rag);
    this.#whole = this.#lengths.reduce((sum, length) => sum + length, 0);
    this.#fingers = rig.rest(`fingers_${side}`).sub(rig.rest(`hand_${side}`));
    this.#tips = this.#fingers.clone().multiplyScalar(FINGERS);
    this.#fingerBone = rig.held(`fingers_${side}`);
    this.#thumbBone = rig.held(`thumb_${side}`);
    this.#thumb = rig.rest(`thumb_${side}`).sub(rig.rest(`hand_${side}`));
  }

  reset(): void {
    this.#fresh = true;
  }

  /** Where the hand is, against the root and with the axes of the world. */
  get hand(): Vector3 {
    return this.#knots[ARM]?.place ?? goal;
  }

  /** `seam` is where the cloth has its shoulder: when nothing holds the sleeve, it falls with that. */
  step(seconds: number, pull: Pull, posture: Posture, pace: number, seam: Vector3): void {
    const { shoulders, hold } = pull;
    const [shoulder, hand] = [this.#knots[0], this.#knots[ARM]];
    if (!shoulder || !hand) return;
    const sign = this.#sign;

    // The shoulder goes with the frame, the hand to its goal within reach of it.
    shoulder.next.copy(shoulder.rest);
    shoulder.next.x += sign * SPREAD_OUT * (posture.spread - posture.fold);
    toWorld(shoulder.next, pull);
    // However the shoulders lean, ahead is ahead for the hand.
    goal.copy(hand.rest).sub(shoulders.pivot);
    const uneven = (sign * posture.uneven) / 2;
    goal.add(line.set(sign * posture.apart, posture.lift + uneven / 2, posture.reach + uneven));
    goal.applyAxisAngle(Y, pull.yaw + Math.PI).add(shoulders.place);
    line
      .copy(goal)
      .sub(shoulder.next)
      .clampLength(0, this.#whole * LONGEST);
    goal.copy(shoulder.next).add(line);
    goal.y = Math.max(goal.y, FLOOR.held * 3);

    if (this.#fresh) this.#hangStill(shoulder.next, goal, pull, posture);
    this.#grip = posture.grip;
    if (seconds <= 0) return;
    swing(this.#wrist, posture.wrist, WRIST.pace, WRIST.damping, seconds);
    swing(this.#clasp, posture.clasp, WRIST.pace, WRIST.damping, seconds);

    const { moved } = pull;
    const axes = [goal.x, goal.y, goal.z] as const;
    const steps = [moved.x, 0, moved.z] as const;
    this.#hand.forEach((axis, k) => {
      axis.value -= (steps[k] ?? 0) * LEFT_BEHIND;
      swing(axis, axes[k] ?? 0, pace, HAND_DAMPING, seconds);
    });

    this.#bowFor(shoulder.next, hand.place, pull);
    const held = way.copy(shoulder.next);
    if (hold < 1) {
      shoulder.next.copy(seam).lerp(held, hold);
    }
    this.#knots.forEach((knot, i) => {
      if (i === 0) return;
      const share = i / ARM;
      const free = i === ARM ? 1 - hold : 1;
      way.copy(shoulder.next).lerp(hand.place, share).addScaledVector(bow, bowAt(share));
      way.sub(knot.place).multiplyScalar(JOINTS.pull * hold);
      way.y -= DEAD.weight * (1 - hold);
      if (i < ARM) this.#waves(knot, i, pull, hold * bowAt(share));
      const drag = JOINTS.drag * hold + DEAD.drag * (1 - hold);
      this.#move(knot, way, drag, seconds, pull);
      if (free < 1) {
        line.set(this.#hand[0].value, this.#hand[1].value, this.#hand[2].value);
        knot.next.lerp(line, hold);
      }
    });
    this.#rag.forEach((knot, i) => {
      const above = i === 0 ? hand : this.#rag[0];
      if (!above) return;
      way.copy(knot.rest).sub(above.rest).applyQuaternion(shoulders.turn);
      way.add(above.place).sub(knot.place);
      way.multiplyScalar(RAG.pull * (i === 0 ? 6 : 1) * hold);
      way.y -= RAG.weight * hold + DEAD.weight * (1 - hold);
      this.#waves(knot, ARM + i, pull, hold * RAG_WAVES);
      if (pull.stream > 0) {
        line
          .copy(pull.towards)
          .sub(knot.place)
          .setLength(RAG.stream * pull.stream * i);
        way.add(line);
      }
      this.#move(knot, way, RAG.drag * hold + DEAD.drag * (1 - hold), seconds, pull);
    });

    for (let round = 0; round < ROUNDS; round++) this.#constrain(hold);
    for (const { place, next, speed } of this.#knots) {
      speed.copy(next).sub(place).add(moved).divideScalar(seconds);
      place.copy(next);
    }
    for (const { place, next, speed } of this.#rag) {
      speed.copy(next).sub(place).add(moved).divideScalar(seconds);
      speed.clampLength(0, RAG.fastest);
      place.sub(moved).addScaledVector(speed, seconds);
    }
    if (hold < 1) {
      // It falls with the sleeve now, and would start from there if it were held again.
      this.#hand[0].value = hand.place.x;
      this.#hand[1].value = hand.place.y;
      this.#hand[2].value = hand.place.z;
    }
  }

  write(pull: Pull, seconds: number): void {
    const { shoulders, hold } = pull;
    const last = this.#knots.length - 1;
    this.#knots.forEach(({ bone, place }, i) => {
      const [from, to] = [this.#knots[Math.max(i - 1, 0)], this.#knots[Math.min(i + 1, last)]];
      if (!from || !to) return;
      this.#follow(from, to, shoulders.turn, turn);
      if (i < last) {
        put(bone, place, turn);
        return;
      }
      handTurn.copy(shoulders.turn);
      handTurn.multiply(part.setFromAxisAngle(Y, -this.#sign * this.#clasp.value));
      handTurn.multiply(part.setFromAxisAngle(X, -this.#wrist.value));
      handTurn.slerp(turn, 1 - OWN_TURN * hold);
      this.#layDown(place, shoulders.turn);
      put(bone, place, handTurn);
      finger(this.#fingerBone, this.#fingers, place, -this.#grip);
      finger(this.#thumbBone, this.#thumb, place, -this.#grip * 0.6);
    });
    const [first, second] = this.#rag;
    const before = this.#knots[ARM - 1];
    if (!first || !second || !before) return;
    this.#trail(first.bone, before, second, before.bone.turn, seconds);
    first.bone.place.copy(first.place);
    this.#trail(second.bone, first, second, first.bone.turn, seconds);
    second.bone.place.copy(second.place);
  }

  /** Fingers are hard: a hand that comes near the floor turns up until they lie on it. */
  #layDown(hand: Vector3, shoulders: Quaternion): void {
    way.copy(this.#tips).applyQuaternion(handTurn);
    const least = LYING - hand.y;
    if (way.y >= least) return;
    const long = way.length();
    // Straight down is no direction to turn away from, so it always goes a little ahead as well.
    line
      .set(0, 0, long * 0.1)
      .applyQuaternion(shoulders)
      .add(way)
      .setY(0);
    line.setLength(Math.sqrt(Math.max(0, long * long - least * least))).setY(least);
    handTurn.premultiply(part.setFromUnitVectors(way.normalize(), line.normalize()));
  }

  /** Adds to `way` what the air does to a joint. Both sleeves do it in their own time. */
  #waves(knot: Knot, i: number, { wind, age, shoulders }: Pull, strong: number): void {
    const air = Math.hypot(wind.x - knot.speed.x, wind.z - knot.speed.z);
    const own = i * WAVES.later + this.#sign * 1.1;
    const breeze = WAVES.calm * Math.sin(age * WAVES.slow - own);
    const wave = WAVES.strong * Math.min(1, air / WAVES.full);
    line.set(this.#sign * 0.55, 0.8, 0.25).applyQuaternion(shoulders.turn);
    way.addScaledVector(line, strong * (breeze + wave * Math.sin(age * WAVES.pace - own)));
  }

  /**
   * Turns a piece of the rag along the line between two knots. It streams anywhere, even back over
   * the sleeve, where the shortest way round from the piece `above` leaps from one side to the
   * other. So it only bends as far as it has moved since the last step, and untwists slowly.
   */
  #trail(bone: Held, from: Knot, to: Knot, above: Quaternion, seconds: number): void {
    this.#follow(from, to, above, turn);
    if (seconds > 0) {
      wanted.copy(turn);
      this.#follow(from, to, bone.turn, turn);
      turn.slerp(wanted, 1 - Math.exp(-seconds / UNTWISTS));
    }
    bone.turn.copy(turn);
  }

  /** The turn that brings the line between two knots to where it is now, from the turn `above`. */
  #follow(from: Knot, to: Knot, above: Quaternion, result: Quaternion): void {
    way.copy(to.rest).sub(from.rest).applyQuaternion(above).normalize();
    line.copy(to.place).sub(from.place).normalize();
    bent.setFromUnitVectors(way, line);
    result.multiplyQuaternions(bent, above);
  }

  /** How far the sleeve hangs through between shoulder and hand, and which way. */
  #bowFor(from: Vector3, to: Vector3, { shoulders }: Pull): void {
    line.copy(to).sub(from);
    const far = Math.min(line.length(), this.#whole);
    const spare = Math.sqrt(Math.max(0, this.#whole * this.#whole - far * far));
    turnedBow.copy(BOW.way);
    turnedBow.x *= this.#sign;
    turnedBow.applyQuaternion(shoulders.turn);
    line.normalize();
    bow.copy(turnedBow).addScaledVector(line, -turnedBow.dot(line));
    if (bow.lengthSq() > 1e-6) bow.setLength(spare * BOW.share);
  }

  #move(knot: Knot, push: Vector3, drag: number, seconds: number, { wind, moved }: Pull): void {
    const { place, next, speed } = knot;
    line.copy(wind).sub(speed).multiplyScalar(drag).add(push);
    speed.addScaledVector(line, seconds);
    next.copy(place).addScaledVector(speed, seconds).sub(moved);
  }

  #constrain(hold: number): void {
    const [knots, rag] = [this.#knots, this.#rag];
    const least = FLOOR.dead + (FLOOR.held - FLOOR.dead) * hold;
    for (let i = 0; i < ARM; i++) {
      const [a, b] = [knots[i], knots[i + 1]];
      // Shoulder and hand are where they are; the joints between make up for it.
      const share = i === 0 ? 1 : i === ARM - 1 ? 0.5 * (1 - hold) : 0.5;
      const length = this.#lengths[i] ?? 0;
      // An empty sleeve does not stand on the floor: it crumples.
      if (a && b) apart(a.next, b.next, length, share, length * (hold + CRUMPLES * (1 - hold)));
    }
    const [first, second, hand, before] = [rag[0], rag[1], knots[ARM], knots[ARM - 1]];
    if (first && second && hand && before) {
      apart(hand.next, first.next, first.rest.distanceTo(hand.rest), 1);
      apart(first.next, second.next, this.#ragLengths[0] ?? 0, 1);
    }
    for (const knot of knots) stayAbove(knot, least, DEAD.friction * (1 - hold));
    const leastRag = FLOOR.dead + (FLOOR.rag - FLOOR.dead) * hold;
    for (const knot of rag) stayAbove(knot, leastRag, DEAD.friction * (1 - hold));
  }

  #hangStill(shoulder: Vector3, hand: Vector3, pull: Pull, posture: Posture): void {
    this.#fresh = false;
    this.#bowFor(shoulder, hand, pull);
    this.#knots.forEach(({ place, speed }, i) => {
      place
        .copy(shoulder)
        .lerp(hand, i / ARM)
        .addScaledVector(bow, bowAt(i / ARM));
      speed.set(0, 0, 0);
    });
    this.#rag.forEach(({ rest, place, speed }) => {
      place.copy(rest).sub(this.#knots[ARM]?.rest ?? rest);
      place.applyQuaternion(pull.shoulders.turn).add(hand);
      speed.set(0, 0, 0);
    });
    [hand.x, hand.y, hand.z].forEach((value, k) => {
      const axis = this.#hand[k];
      if (axis) Object.assign(axis, { value, speed: 0 });
    });
    Object.assign(this.#wrist, { value: posture.wrist, speed: 0 });
    Object.assign(this.#clasp, { value: posture.clasp, speed: 0 });
  }
}

function put(bone: Held, place: Vector3, turned: Quaternion): void {
  bone.place.copy(place);
  bone.turn.copy(turned);
}

/** Fingers bend at the end of the hand, whose turn is `handTurn`. */
function finger(bone: Held, offset: Vector3, hand: Vector3, bends: number): void {
  bone.place.copy(offset).applyQuaternion(handTurn).add(hand);
  bone.turn.copy(handTurn).multiply(part.setFromAxisAngle(X, bends));
}

/** What touches the floor slides on it with so much friction. */
function stayAbove({ place, next }: Knot, least: number, friction: number): void {
  if (next.y >= least) return;
  next.y = least;
  next.x += (place.x - next.x) * friction;
  next.z += (place.z - next.z) * friction;
}

function spring(): Spring {
  return { value: 0, speed: 0 };
}

/** The sleeve hangs through most in its middle. */
const bowAt = (share: number): number => Math.sin(Math.PI * share);

/** From the resting body to where the shoulders have it. */
function toWorld(point: Vector3, { shoulders }: Pull): void {
  point.sub(shoulders.pivot).applyQuaternion(shoulders.turn).add(shoulders.place);
}

/** Brings two points to so many metres of each other. The second gives way by `share`. */
function apart(a: Vector3, b: Vector3, length: number, share: number, least = length): void {
  line.copy(b).sub(a);
  const far = Math.max(1e-6, line.length());
  if (far >= least && far <= length) return;
  if (far < least) length = least;
  line.multiplyScalar((length - far) / far);
  b.addScaledVector(line, share);
  a.addScaledVector(line, share - 1);
}
