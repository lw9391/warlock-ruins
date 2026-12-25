import { Quaternion, Vector3 } from 'three';
import { swing, type Spring } from '../../heroes/spring.ts';
import type { Posture } from './posture.ts';
import type { BoneName, Rig } from './rig.ts';

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const [turn, part, back] = [new Quaternion(), new Quaternion(), new Vector3()];

const BONES = [
  'tail_1',
  'tail_2',
  'tail_3',
  'tail_4',
  'tail_5',
] as const satisfies readonly BoneName[];
/** How fast each part swings by itself, in radians per second: slower towards the tip. */
const PACES = [16, 13.5, 11.5, 10, 9];
const DAMPING = 0.42;
/** How much of the swing of the part before it reaches the next one. */
const HANDED_ON = 0.92;
/** When the hips jump up, the tail stays behind: radians for each metre per second. */
const HEAVY = 0.9;
/** Raised this far, in radians, it is a straight stiff line instead of a hanging curve. */
const STRAIGHT_AT = 1.2;
/** So much quicker a straight tail moves: its muscles are tight. */
const STIFF = 0.7;
/** No part turns further than this against the one before it, in radians. */
const BENDS_MOST = 0.42;
const RADIUS = 0.035;
/** Where the tail ends, from its last joint. */
const TIP = new Vector3(0, -0.005, -0.13);

const near = (value: number, to: number): number =>
  Math.max(to - BENDS_MOST, Math.min(to + BENDS_MOST, value));

/** A chain that follows the hips, each part a little later than the one before it. */
export class Tail {
  readonly #rig: Rig;
  /** How far up and round each part points, seen from the root. */
  readonly #parts: readonly { readonly up: Spring; readonly round: Spring }[];
  readonly #rest: readonly { readonly up: number; readonly long: number }[];
  #hips: number | undefined;
  #rising = 0;

  constructor(rig: Rig) {
    this.#rig = rig;
    const joints = BONES.map((name) => rig.joint(name).rest);
    this.#rest = joints.map((from, i) => {
      const to = joints[i + 1] ?? from.clone().add(TIP);
      return { up: Math.atan2(to.y - from.y, from.z - to.z), long: from.distanceTo(to) };
    });
    this.#parts = this.#rest.map(({ up }) => ({
      up: { value: up, speed: 0 },
      round: { value: 0, speed: 0 },
    }));
  }

  /** The root has turned to the left; the tail stays where it was in the world. */
  turnGround(angle: number): void {
    for (const { round } of this.#parts) round.value -= angle;
  }

  pose(posture: Posture, seconds: number): void {
    const hips = this.#rig.joint('pelvis');
    if (seconds > 0) {
      const rising = this.#hips === undefined ? 0 : (hips.place.y - this.#hips) / seconds;
      const jolt = Math.max(-1, Math.min(1, rising - this.#rising)) * HEAVY;
      for (const { up } of this.#parts) up.speed -= jolt;
      this.#rising = rising;
    }
    this.#hips = hips.place.y;
    back.set(0, 0, -1).applyQuaternion(hips.turn);
    const [hipsUp, hipsRound] = [Math.asin(back.y), Math.atan2(-back.x, -back.z)];

    const straight = Math.min(1, Math.max(0, posture.tail / STRAIGHT_AT));
    const root = (this.#rest[0]?.up ?? 0) + posture.tail;
    let [aheadUp, aheadRound] = [hipsUp * 0.8, hipsRound];
    this.#parts.forEach(({ up, round }, i) => {
      const { up: rest, long } = this.#rest[i] ?? { up: 0, long: 0 };
      const hanging = rest + posture.tail * 0.75;
      const wantedUp = hanging + (root - hanging) * straight + posture.curl * i;
      const wantedRound = (posture.wag * (i + 1)) / 3;
      const pace = (PACES[i] ?? 9) * (1 + STIFF * straight);
      if (seconds > 0) {
        swing(up, wantedUp + aheadUp * HANDED_ON, pace, DAMPING, seconds);
        swing(round, wantedRound + aheadRound * HANDED_ON, pace, DAMPING, seconds);
      }
      const before = this.#parts[i - 1];
      if (before) {
        up.value = near(up.value, before.up.value + rest - (this.#rest[i - 1]?.up ?? 0));
        round.value = near(round.value, before.round.value);
      }
      aheadUp = up.value - wantedUp;
      aheadRound = round.value - wantedRound;

      const name = BONES[i] ?? 'tail_5';
      const { offset, parent } = this.#rig.joint(name);
      if (!parent) return;
      back.copy(offset).applyQuaternion(parent.turn).add(parent.place);
      // It lies on the ground rather than in it.
      const lowest = Math.asin(Math.max(-1, Math.min(1, (RADIUS - back.y) / long)));
      const shown = Math.max(lowest, up.value);
      turn.setFromAxisAngle(Y, round.value).multiply(part.setFromAxisAngle(X, shown - rest));
      this.#rig.turn(name, turn);
    });
  }
}
