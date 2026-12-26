import { Vector3 } from 'three';
import type { PawTarget } from './leg.ts';
import { fallen, hopOf, type BeastState } from './posture.ts';
import type { Rig } from './rig.ts';
import { curve, mixed, smooth, type Curve } from '../curves.ts';

/** Where a paw is when the ground does not hold it, and how much this counts, from 0 to 1. */
export interface FreePaw extends PawTarget {
  share: number;
}

/** The leap, over its whole length. Metres, from the root, for the tip of the toes. */
const LEAP = {
  front: {
    share: [0, 0, 0.34, 1],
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
/**
 * A hop, for the paws of the side to which it goes and for those that push it off. The ground rushes
 * past below the body, so a paw that stays on it falls behind: metres along the way of the hop.
 */
const HOP = {
  leads: {
    share: [0, 0, 0.16, 1],
    along: [0, -0.02, 0.14, -0.06, 0.5, 0.18, 0.8, 0.2, 1, 0.08],
    height: [0, 0.02, 0.14, 0.08, 0.42, 0.19, 0.65, 0.12, 0.82, 0],
    fold: [0, 0.2, 0.35, 0.8, 0.8, 0],
  },
  pushes: {
    share: [0, 0, 0.1, 1],
    along: [0, 0, 0.1, -0.3, 0.3, -0.3, 0.68, 0.0, 0.9, 0.07, 1, 0.02],
    height: [0, 0, 0.12, 0, 0.45, 0.16, 0.7, 0.11, 0.92, 0],
    fold: [0, 0, 0.12, 0, 0.45, 0.8, 0.92, 0],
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
  } else if (state.phase === 'dodge') {
    const t = state.length > 0 ? state.seconds / state.length : 1;
    const { ahead, left } = hopOf(state);
    const { leads, pushes } = HOP;
    const lies = Math.sign(rest.x) * left + (leg < 2 ? 1 : -1) * ahead;
    const first = smooth(-0.5, 0.5, lies);
    const at = (one: Curve, other: Curve): number => mixed(curve(other, t), curve(one, t), first);
    const along = at(leads.along, pushes.along);
    paw.share = smooth(0, 1, at(leads.share, pushes.share));
    paw.tip.set(rest.x + left * along, at(leads.height, pushes.height), rest.z + ahead * along);
    paw.fold = at(leads.fold, pushes.fold);
    paw.roll = 0;
    paw.limp = Math.min(1, paw.tip.y * 4);
    paw.yaw = 0;
  } else if (state.phase === 'dead') {
    const t = fallen(state);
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
