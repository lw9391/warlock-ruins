import { Vector3 } from 'three';
import { smooth } from './gait.ts';
import type { PawTarget } from './leg.ts';
import { curve, DEATH_TIME, type BeastState } from './posture.ts';
import type { Rig } from './rig.ts';

/** Where a paw is when the ground does not hold it, and how much this counts, from 0 to 1. */
export interface FreePaw extends PawTarget {
  share: number;
}

/** The leap, over its whole length. Metres, from the root, for the tip of the toes. */
const LEAP = {
  front: {
    share: [0, 0, 0.22, 1],
    ahead: [0, 0.4, 0.2, 0.78, 0.45, 1.05, 0.75, 1.06, 1, 0.9],
    height: [0, 0.02, 0.18, 0.28, 0.42, 0.43, 0.72, 0.29, 1, 0],
    fold: [0, 1, 0.2, 0.9, 0.45, 0.1, 1, -0.1],
    roll: [0, 0.6, 0.4, -0.35, 0.8, -0.45, 1, 0],
    limp: [0, 1, 0.35, 0.35, 1, 0],
  },
  hind: {
    // They push for the first part, and are then left behind.
    share: [0.1, 0, 0.34, 1],
    ahead: [0.1, -0.7, 0.34, -1.2, 0.55, -1.05, 0.8, -0.5, 1, -0.12],
    height: [0.1, 0, 0.34, 0.2, 0.6, 0.32, 0.8, 0.26, 1, 0.14],
    fold: [0.1, 0.25, 0.4, 0.3, 0.75, -0.6, 1, -0.3],
    roll: [0.1, 0.9, 0.5, 1.5, 0.8, 0.7, 1, 0.15],
    limp: [0.1, 0.4, 0.4, 1, 1, 0.4],
  },
} as const;
/** No two paws do quite the same: metres that the right one of a pair is behind. */
const RIGHT_BEHIND = 0.07;
const LEAP_WIDE = { front: 1.2, hind: 0.95 };

/** Dead: where the paws lie, seen from a body that still stands. The lower legs fold less. */
const LYING = {
  front: { ahead: 0.62, height: 0.12, fold: 0.35 },
  hind: { ahead: -0.42, height: 0.1, fold: -0.2 },
};
const LETS_GO = { front: [0.08, 0, 0.5, 1], hind: [0.3, 0, 0.7, 1] };
const PAW_THICK = 0.03;

const from = new Vector3();

/** Fills `paw` for the phases in which the body carries the paws, and says how much it counts. */
export function freePaw(
  state: BeastState,
  leg: number,
  rest: Vector3,
  rig: Rig,
  side: number,
  paw: FreePaw,
): void {
  const kind = leg < 2 ? 'front' : 'hind';
  const right = leg % 2 === 1;
  paw.share = 0;
  if (state.phase === 'strike') {
    const t = state.length > 0 ? state.seconds / state.length : 1;
    const act = LEAP[kind];
    paw.share = smooth(0, 1, curve(act.share, t));
    paw.tip.set(
      rest.x * LEAP_WIDE[kind],
      curve(act.height, t) + (right ? 0.05 * Math.sin(Math.PI * t) : 0),
      curve(act.ahead, t) - (right ? RIGHT_BEHIND : 0),
    );
    paw.fold = curve(act.fold, t);
    paw.roll = curve(act.roll, t);
    paw.limp = curve(act.limp, t);
    paw.yaw = 0;
  } else if (state.phase === 'dead') {
    const t = state.seconds / DEATH_TIME;
    const act = LYING[kind];
    paw.share = smooth(0, 1, curve(LETS_GO[kind], t));
    const lower = (rest.x > 0 ? 1 : -1) === side;
    const joint = rig.joint(leg < 2 ? 'chest' : 'pelvis');
    from.copy(joint.rest);
    paw.tip.set(rest.x, act.height, act.ahead + (lower ? 0.09 : -0.05) * (leg < 2 ? 1 : -1));
    paw.tip.sub(from).applyQuaternion(joint.turn).add(joint.place);
    // The upper legs sink onto the lower ones.
    const ground = lower ? PAW_THICK : PAW_THICK * 2.6;
    paw.tip.y = Math.max(ground, lower ? paw.tip.y : ground + (paw.tip.y - ground) * 0.35);
    paw.fold = act.fold;
    paw.roll = 0;
    paw.limp = 1;
    paw.yaw = 0;
  }
}
