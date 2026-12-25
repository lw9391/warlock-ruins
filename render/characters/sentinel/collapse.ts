import { Euler, Quaternion, Vector3 } from 'three';
import { smooth } from '../beast/gait.ts';
import { depthOf, type Outlines } from './outline.ts';
import { BONE_NAMES, type BoneName, type Rig } from './rig.ts';

/** Seconds from the last blow until the last stone lies still, and the most of its phase. */
const DEATH_TIME = 1.36;
const DEATH_SHARE = 0.78;
/** Metres per second, gained in every second. A little more than on earth: stone looks heavy so. */
const GRAVITY = 13;
/** How much of its way and turn a stone has done when it hits the ground; the rest it slides. */
const LANDS_AT = { way: 0.86, turn: 0.86 };
const SLIDES = 0.075;
/** The share of its fall that a stone bounces, and how long that takes, in seconds. */
const BOUNCE = { high: 0.05, time: 0.17 };

/** Seconds that it stays on its knees before the first stone lets go. */
const KNEELS = 0.12;

/** When each stone lets go, in seconds without that, and where it comes to lie: metres to the left, ahead, and
 * above the ground, which is more than 0 on top of others; and turns around X, Y and Z. */
type Rest = readonly [
  lets: number,
  x: number,
  z: number,
  up: number,
  pitch: number,
  yaw: number,
  roll: number,
];
const RESTS: Readonly<Record<BoneName, Rest>> = {
  crest: [0.4, 0.22, -1.12, 0, -1.9, 0.5, 0.2],
  shoulder_l: [0.41, 1.12, 0.1, 0, 0.3, 0.5, -1.3],
  shoulder_r: [0.44, -1.12, -0.42, 0, -0.4, 0.4, 1.4],
  slab_l: [0.43, 0.62, -0.78, 0, -1.5, 0.45, 0],
  slab_r: [0.46, -0.5, -0.86, 0, -1.55, -0.35, 0.1],
  fist: [0.45, -1.02, 0.98, 0, -1.3, -0.4, 0.2],
  forearm_r: [0.46, -1.0, 0.42, 0, 1.5, 0.7, 0.2],
  upperarm_r: [0.47, -0.78, -0.1, 0, 0.6, -0.6, 1.5],
  shield: [0.42, 0.42, 0.82, 0, -0.98, 0.25, 0.1],
  forearm_l: [0.46, 0.98, 0.52, 0, 0.3, 0.6, 0.3],
  upperarm_l: [0.47, 0.98, -0.36, 0, 1.2, 0.4, -1.4],
  head: [0.5, -0.3, 1.2, 0, -0.75, -0.45, 0.35],
  core: [0.48, 0.05, -0.62, 0, -0.9, 0.3, 0.6],
  ribs_l: [0.52, 0.4, 0.5, 0, 1.3, 0.3, 0.3],
  ribs_r: [0.54, -0.42, 0.62, 0, 1.2, -0.4, -0.3],
  chest: [0.52, 0.02, 0.05, 0.06, 0.95, 0.25, -0.15],
  waist: [0.56, 0.05, -0.28, 0, 0.5, 0.3, 0.6],
  pelvis: [0.6, 0, 0.12, 0, 0.25, 0.1, 0.12],
  tasset_l: [0.52, 0.72, 0.18, 0, 0.1, 0.3, -1.4],
  tasset_r: [0.54, -0.66, 0.14, 0, 0.1, -0.2, 1.4],
  thigh_l: [0.6, 0.36, 0.3, 0, -1.3, 0.35, 0],
  shin_l: [0.62, 0.34, -0.05, 0, 1.35, 0.15, 0],
  foot_l: [0.64, 0.36, -0.06, 0, 0, 0.3, 0],
  thigh_r: [0.6, -0.34, 0.32, 0, -1.3, -0.3, 0],
  shin_r: [0.62, -0.33, -0.02, 0, 1.35, -0.2, 0],
  foot_r: [0.64, -0.36, -0.08, 0, 0, -0.35, 0],
};

interface Falling {
  readonly name: BoneName;
  readonly lets: number;
  readonly to: Vector3;
  readonly toTurn: Quaternion;
  readonly from: Vector3;
  readonly fromTurn: Quaternion;
  loose: boolean;
  /** Seconds that it falls. */
  falls: number;
}

const place = new Vector3();
const turn = new Quaternion();

/** Seconds on the clock of a death. However short the rules make it, it is not cut off. */
export const deathClock = (seconds: number, length: number): number =>
  seconds * Math.max(1, DEATH_TIME / (DEATH_SHARE * (length || Infinity)));

/**
 * The body comes apart: from its knees on, every stone falls by itself. Where it lies at a moment
 * follows from the moment alone, so it is the same at any frame rate.
 */
export class Collapse {
  readonly #outlines: Outlines;
  readonly #stones: readonly Falling[];

  constructor(outlines: Outlines) {
    this.#outlines = outlines;
    this.#stones = BONE_NAMES.map((name) => {
      const [lets, x, z, up, pitch, yaw, roll] = RESTS[name];
      const toTurn = new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'));
      const to = new Vector3(x, up + depthOf(outlines[name], toTurn), z);
      const [from, fromTurn] = [new Vector3(), new Quaternion()];
      return { name, lets: lets + KNEELS, to, toTurn, from, fromTurn, loose: false, falls: 1 };
    });
  }

  /** Forgets the last death. */
  whole(): void {
    for (const stone of this.#stones) stone.loose = false;
  }

  /** Goes over a body that has been posed, and takes away from it what has let go. */
  pose(rig: Rig, clock: number): void {
    for (const stone of this.#stones) {
      const joint = rig.joint(stone.name);
      if (clock < stone.lets) {
        // What it hangs from may have gone. It stays where the body holds it.
        rig.put(stone.name, joint.place, joint.turn);
        continue;
      }
      if (!stone.loose) this.#letGo(stone, joint.place, joint.turn);
      this.#fall(stone, clock - stone.lets);
      rig.put(stone.name, place, turn);
    }
  }

  #letGo(stone: Falling, from: Vector3, fromTurn: Quaternion): void {
    stone.loose = true;
    stone.from.copy(from);
    stone.fromTurn.copy(fromTurn);
    stone.falls = Math.max(0.12, Math.sqrt((2 * Math.max(0, from.y - stone.to.y)) / GRAVITY));
  }

  #fall({ name, from, to, fromTurn, toTurn, falls }: Falling, seconds: number): void {
    const t = seconds / falls;
    const after = 1 - Math.exp(-Math.max(0, seconds - falls) / SLIDES);
    const share = (landed: number): number => (t < 1 ? landed * t : landed + (1 - landed) * after);
    place.lerpVectors(from, to, share(LANDS_AT.way));
    turn.slerpQuaternions(fromTurn, toTurn, share(LANDS_AT.turn));
    const high = Math.max(0, from.y - to.y);
    place.y = Math.max(to.y, from.y - (GRAVITY * seconds * seconds) / 2);
    if (from.y < to.y) place.y = from.y + (to.y - from.y) * smooth(0, 1, t);
    if (t > 1) {
      const bounce = Math.min(1, (seconds - falls) / BOUNCE.time);
      place.y += BOUNCE.high * high * 4 * bounce * (1 - bounce);
    }
    // A corner that is lower than the rest carries it until it has tipped over.
    place.y = Math.max(place.y, depthOf(this.#outlines[name], turn));
  }
}
