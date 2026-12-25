import { Quaternion, Vector3 } from 'three';
import { swing, type Spring } from '../../heroes/spring.ts';
import type { Gait, PerLeg } from './gait.ts';
import type { Posture } from './posture.ts';
import type { BoneName, Rig } from './rig.ts';
import { mixed } from '../curves.ts';

const TAU = Math.PI * 2;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const [part, turn, middle] = [new Quaternion(), new Quaternion(), new Quaternion()];
const [at, wanted, slide] = [new Vector3(), new Vector3(), new Vector3()];

/** The spine from hips to shoulders: how much of its rounding and of its bending each part does. */
const SPINE = [
  ['pelvis', -0.6, -0.5],
  ['spine_1', -0.34, -0.3],
  ['spine_2', -0.02, -0.02],
  ['spine_3', 0.2, 0.24],
  ['chest', 0.4, 0.5],
] as const satisfies readonly (readonly [BoneName, number, number])[];

/** How the body moves with the legs, in metres and radians, for each way of going. */
const WITH_LEGS = {
  // The hips drop on the side whose paw is in the air, and swing ahead with it.
  walk: { drop: 0.075, sway: 0.075, aside: 0.013, rise: 0.009 },
  trot: { drop: 0.035, sway: 0.04, aside: 0.004, rise: -0.02 },
} as const;
/** In a gallop both ends of the body sink when they land, and the back rounds and stretches. */
const GALLOP = { sinkHips: 0.042, sinkWithers: 0.058, flex: 0.25, flexEarly: 0.03 };
/** Heavy in front when it brakes, behind when it starts: height for each metre of surge. */
const DIVES = 0.3;
/** The share of the lean that would balance the body in a curve. */
const LEAN = 0.6;
const LEAN_MOST = 0.38;
const BEND_MOST = 0.6;
const GRAVITY = 9.81;
/** Metres of trunk that bend along the curve of the way, neck included. */
const BENDS_ALONG = 1.1;
/** Slower than this, in metres per second, a turn is one on the spot. */
const SLOWEST_CURVE = 1.2;
const NECK_REST = Math.atan2(0.065, 0.24);

/** What the trunk has to know besides its posture. */
export interface Moment {
  readonly gait: Gait;
  /** For each leg, the share of its cycle since its paw should have landed. */
  readonly phases: PerLeg;
  /** From 0, standing, to 1, when the legs swing fully. */
  readonly going: number;
  readonly speed: number;
  /** Radians to the left in one second. */
  readonly turning: number;
  /** Metres that the body is ahead of where it should be, because it is heavy. */
  readonly surge: number;
  /** Seconds since the first picture. */
  readonly age: number;
}

/** How far both legs of a pair move alike, and how far against each other, from -1 to 1. */
function pair(left: number, right: number, shift: number): readonly [number, number] {
  const [a, b] = [Math.cos(TAU * (left - shift)), Math.cos(TAU * (right - shift))];
  return [(a + b) / 2, (a - b) / 2];
}

/** Hips, spine, chest, neck and head: everything between the legs. */
export class Trunk {
  readonly #rig: Rig;
  readonly #middle: Vector3;
  readonly #long: number;
  readonly #neck: number;
  readonly #belly: Spring = { value: 0, speed: 0 };
  readonly #bellyAside: Spring = { value: 0, speed: 0 };
  /** How far the head is up and round, a little behind the body. */
  readonly #headUp: Spring = { value: NECK_REST, speed: 0 };
  readonly #headRound: Spring = { value: 0, speed: 0 };

  constructor(rig: Rig) {
    this.#rig = rig;
    const [hips, chest] = [rig.joint('pelvis').rest, rig.joint('chest').rest];
    this.#middle = hips.clone().add(chest).multiplyScalar(0.5);
    this.#long = chest.z - hips.z;
    this.#neck = rig.joint('head').rest.distanceTo(rig.joint('neck_1').rest);
  }

  pose(posture: Posture, moment: Moment, seconds: number): void {
    const { gait, phases, going, speed, turning, surge } = moment;
    const [frontLeft, frontRight, hindLeft, hindRight] = phases;
    const { walk, trot } = WITH_LEGS;
    const steps = (name: 'drop' | 'sway' | 'aside' | 'rise'): number =>
      going * (gait.walk * walk[name] + gait.trot * trot[name]);
    const gallop = going * gait.gallop;
    const { front, hind } = gait.duty;

    // At the middle of a paw's time on the ground its side of the body is highest.
    const [hipsAlike, hipsApart] = pair(hindLeft, hindRight, hind / 2);
    const [chestAlike, chestApart] = pair(frontLeft, frontRight, front / 2);
    const [, hipsAhead] = pair(hindLeft, hindRight, 0);
    const [, chestAhead] = pair(frontLeft, frontRight, 0);
    const twice = (left: number, right: number, shift: number): number =>
      (Math.cos(2 * TAU * (left - shift)) + Math.cos(2 * TAU * (right - shift))) / 2;
    const hipsY =
      posture.hips +
      surge * DIVES * 0.5 +
      steps('rise') * twice(hindLeft, hindRight, hind / 2) -
      gallop * GALLOP.sinkHips * hipsAlike;
    const withersY =
      posture.withers -
      surge * DIVES +
      steps('rise') * twice(frontLeft, frontRight, front / 2) -
      gallop * GALLOP.sinkWithers * chestAlike;
    const gathered =
      pair(hindLeft, hindRight, -GALLOP.flexEarly)[0] -
      pair(frontLeft, frontRight, -GALLOP.flexEarly)[0];

    const curve = turning / Math.max(SLOWEST_CURVE, Math.abs(speed));
    const lean = -Math.atan((speed * turning) / GRAVITY) * LEAN;
    const roll = posture.roll + Math.max(-LEAN_MOST, Math.min(LEAN_MOST, lean));
    const bend =
      posture.bend + Math.max(-BEND_MOST, Math.min(BEND_MOST, curve * BENDS_ALONG)) * 0.7;
    const arch = posture.arch + gallop * GALLOP.flex * gathered;
    const pitch = Math.asin(
      Math.max(-1, Math.min(1, ((hipsY - withersY) * SHOULDER_SHARE) / this.#long)),
    );
    const [hipsYaw, chestYaw] = [-steps('sway') * hipsAhead, -steps('sway') * chestAhead];
    const [hipsRoll, chestRoll] = [
      steps('drop') * hipsApart,
      steps('drop') * CHEST_DROPS * chestApart,
    ];

    // First from the hips at the origin, then moved to where the middle of the back belongs.
    middle.setFromAxisAngle(X, pitch).multiply(part.setFromAxisAngle(Z, roll));
    const turns = SPINE.map(([, rounds, bends]) => {
      const share = bends + 0.5;
      return middle
        .clone()
        .multiply(part.setFromAxisAngle(Z, mixed(hipsRoll, chestRoll, share)))
        .multiply(part.setFromAxisAngle(Y, bends * bend + mixed(hipsYaw, chestYaw, share)))
        .multiply(part.setFromAxisAngle(X, rounds * arch));
    });
    at.set(0, 0, 0);
    for (let i = 1; i < SPINE.length; i++) {
      const [[name], before] = [SPINE[i] ?? SPINE[0], turns[i - 1]];
      if (before) at.add(slide.copy(this.#rig.joint(name).offset).applyQuaternion(before));
    }
    wanted.set(
      posture.aside + steps('aside') * (hipsApart + chestApart),
      (hipsY + withersY) / 2,
      posture.ahead + surge,
    );
    wanted.add(this.#middle).addScaledVector(at, -0.5);
    wanted.sub(this.#rig.joint('pelvis').offset);
    SPINE.forEach(([name], i) => {
      const own = turns[i];
      if (own) this.#rig.turn(name, own, i === 0 ? wanted : undefined);
    });

    this.#hang(posture, moment, seconds);
    this.#hold(posture, moment, bend, roll, seconds);
  }

  /** Ribs that breathe, and a belly that swings after the back. */
  #hang(posture: Posture, moment: Moment, seconds: number): void {
    const rig = this.#rig;
    const quick = mixed(
      BREATH.calm,
      BREATH.running,
      Math.min(1, moment.going * moment.gait.gallop),
    );
    const breath = 0.5 + 0.5 * Math.sin(moment.age * quick);
    const ribs = rig.joint('ribs').bone;
    const wide = 1 + BREATH.size * breath;
    ribs.scale.set(wide, 1 + (wide - 1) * 0.6, 1);
    rig.follow('ribs');
    const { place } = rig.joint('spine_2');
    if (seconds > 0) {
      swing(this.#belly, place.y, BELLY.pace, BELLY.damping, seconds);
      swing(this.#bellyAside, place.x, BELLY.pace, BELLY.damping, seconds);
    } else {
      Object.assign(this.#belly, { value: place.y, speed: 0 });
      Object.assign(this.#bellyAside, { value: place.x, speed: 0 });
    }
    const within = (x: number): number => Math.max(-BELLY.most, Math.min(BELLY.most, x));
    slide.set(
      within((this.#bellyAside.value - place.x) * BELLY.amount - posture.roll * 0.03),
      within((this.#belly.value - place.y) * BELLY.amount),
      0,
    );
    rig.follow('belly', slide);
  }

  /** The neck reaches for the height that the head wants to keep; the head itself stays level. */
  #hold(posture: Posture, moment: Moment, bend: number, roll: number, seconds: number): void {
    const rig = this.#rig;
    rig.follow('neck_1');
    const base = rig.joint('neck_1').place;
    const up = Math.asin(Math.max(-0.98, Math.min(0.98, (posture.head - base.y) / this.#neck)));
    // It looks to where the curve leads.
    const round = bend * 0.75 + posture.look;
    if (seconds > 0) {
      swing(this.#headUp, up, HEAD.pace, HEAD.damping, seconds);
      swing(this.#headRound, round, HEAD.pace, HEAD.damping, seconds);
    } else {
      Object.assign(this.#headUp, { value: up, speed: 0 });
      Object.assign(this.#headRound, { value: round, speed: 0 });
    }
    const pitch = NECK_REST - this.#headUp.value;
    const yaw = this.#headRound.value;
    // The nape bends in an S: the lower half does more of the way up, the upper less.
    const s = NECK_BOW + 0.25 * Math.max(0, -pitch);
    for (const [name, yaws, pitches] of [
      ['neck_1', 0.45, pitch - s],
      ['neck_2', 0.72, pitch + s * 1.15],
    ] as const) {
      turn.setFromAxisAngle(Y, yaw * yaws);
      turn.multiply(part.setFromAxisAngle(X, pitches));
      turn.multiply(part.setFromAxisAngle(Z, mixed(roll, posture.tilt, yaws)));
      rig.turn(name, turn);
    }
    turn.setFromAxisAngle(Y, yaw + 0.1 * Math.max(-1.5, Math.min(1.5, moment.turning)) * 0.5);
    turn.multiply(part.setFromAxisAngle(X, posture.nod));
    turn.multiply(part.setFromAxisAngle(Z, posture.tilt + roll * HEAD_ROLLS));
    rig.turn('head', turn);
    rig.turn('jaw', turn.multiply(part.setFromAxisAngle(X, posture.jaw)));
    for (const side of ['l', 'r'] as const) {
      const out = side === 'l' ? 1 : -1;
      const flick = earFlick(moment.age, out);
      turn.copy(rig.joint('head').turn);
      turn.multiply(part.setFromAxisAngle(Y, out * (posture.ears * 0.5 + flick)));
      turn.multiply(part.setFromAxisAngle(X, -posture.ears * EARS_BACK - flick * 0.4));
      rig.turn(`ear_${side}`, turn);
    }
  }
}

/** Heights are given for hips and shoulders, which lie further apart than the ends of the back. */
const SHOULDER_SHARE = 0.86;
const CHEST_DROPS = 0.6;
const NECK_BOW = 0.06;
const HEAD_ROLLS = 0.25;
const EARS_BACK = 0.95;
const HEAD = { pace: 24, damping: 0.75 };
const BELLY = { pace: 19, damping: 0.28, amount: 0.9, most: 0.035 };
/** Breaths in radians per second, and how much wider the ribs become. */
const BREATH = { calm: 1.9, running: 13, size: 0.045 };

/** Now and then one ear twitches: short, and at moments that never fall into a beat. */
function earFlick(age: number, side: number): number {
  const beat = Math.sin(age * 0.83 + side * 1.7) * Math.sin(age * 1.31 + side * 0.4);
  const awake = Math.max(0, beat - 0.72) / 0.28;
  return awake * 0.5 * Math.sin(age * 34);
}
