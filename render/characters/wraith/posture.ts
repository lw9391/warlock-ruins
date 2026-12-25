import { curve } from '../beast/posture.ts';
import { smooth } from '../beast/gait.ts';
import type { WraithPhase, WraithState } from './state.ts';

/** How the wraith holds itself. Metres and radians against its rest, seen from the body. */
export interface Posture {
  /** The mask: up, ahead and to the left; nose down, to the left, crown to the right. */
  rise: number;
  ahead: number;
  aside: number;
  nod: number;
  look: number;
  tilt: number;
  /** The shoulders lean ahead, and over to the right. */
  lean: number;
  roll: number;
  /** From 0 to 1: spread like a kite, and folded up around nothing. */
  spread: number;
  fold: number;
  /** Both hands: outwards, ahead and up. */
  apart: number;
  reach: number;
  lift: number;
  /** The hands turn up at the wrist, palms to each other, and the fingers bend. */
  wrist: number;
  clasp: number;
  grip: number;
  /** From 0 to 1: everything streams to the mask; a wind from ahead. */
  stream: number;
  gust: number;
  /** Red eyes, from 0 to 1. */
  eyes: number;
}

export type Trait = keyof Posture;

const RESTING: Posture = {
  rise: 0,
  ahead: 0,
  aside: 0,
  nod: 0,
  look: 0,
  tilt: 0,
  lean: 0,
  roll: 0,
  spread: 0,
  fold: 0,
  apart: 0,
  reach: 0,
  lift: 0,
  wrist: 0,
  clasp: 0,
  grip: 0.25,
  stream: 0,
  gust: 0,
  eyes: 0,
};

/** Radians per second with which each phase pulls the body into its posture. */
export const PACE: Readonly<Record<WraithPhase, number>> = {
  idle: 4.5,
  notice: 11,
  approach: 6.5,
  windup: 20,
  strike: 46,
  recover: 13,
  stagger: 24,
  dead: 12,
};
/** The mask is quicker than what hangs from it, and stops without swinging. */
export const MASK_TRAITS: ReadonlySet<Trait> = new Set(['look', 'nod', 'tilt', 'eyes']);
export const MASK_QUICKER = 1.8;

type Curves = Partial<Record<Trait, readonly number[]>>;

/** The mask turns to the player at once and much too exactly. Then nothing on it moves. */
const NOTICE: Curves = {
  look: [0, 0],
  tilt: [0, 0],
  aside: [0, 0],
  nod: [0, 0, 0.5, 0.1, 1, 0.12],
  rise: [0, 0, 0.35, 0.02, 1, 0.12],
  ahead: [0, 0, 0.4, 0.05, 1, 0.03],
  grip: [0, 0.3, 0.6, -0.15, 1, -0.1],
  wrist: [0, 0, 1, 0.35],
  apart: [0, 0, 1, 0.05],
};

/** Up it goes and opens like a kite; then the hands close around something before its chest. */
const WINDUP: Curves = {
  rise: [0, 0.05, 0.35, 0.3, 0.82, 0.36, 1, 0.3],
  ahead: [0, 0, 0.4, -0.12, 0.86, -0.22, 1, -0.12],
  nod: [0, 0, 0.35, -0.24, 0.8, 0.06, 1, 0.16],
  look: [0, 0],
  tilt: [0, 0],
  lean: [0, 0, 0.4, -0.22, 0.86, -0.28, 1, -0.1],
  spread: [0, 0.3, 0.3, 1, 1, 1],
  apart: [0, 0.2, 0.2, 0.55, 0.48, 0.52, 0.74, -0.1, 1, -0.18],
  lift: [0, 0.25, 0.2, 0.95, 0.48, 1.0, 0.74, 0.6, 1, 0.5],
  reach: [0, 0, 0.3, -0.05, 0.48, 0.05, 0.74, 0.42, 1, 0.52],
  wrist: [0, 0.4, 0.3, 2.2, 0.6, 1.7, 1, 1.45],
  clasp: [0, 0, 0.35, -0.2, 0.6, 0, 1, 0.3],
  grip: [0, 0, 0.3, -0.25, 0.85, 0.5, 1, 0.3],
  stream: [0, 0, 0.4, 0.15, 0.85, 1, 1, 1],
  eyes: [0, 0.3, 0.08, 1],
};

/** Mask first, then the arms, and the cloth cracks behind them. */
const STRIKE: Curves = {
  rise: [0, 0.26, 0.4, 0.06, 1, 0.02],
  ahead: [0, 0.1, 0.3, 0.52, 1, 0.5],
  nod: [0, 0.2, 0.3, 0.3, 1, 0.24],
  lean: [0, 0.1, 0.4, 0.7, 1, 0.66],
  spread: [0, 0.7, 0.3, 0.1, 1, 0],
  apart: [0, -0.16, 0.35, -0.14, 1, -0.04],
  lift: [0, 0.54, 0.3, 0.64, 1, 0.5],
  reach: [0, 0.66, 0.25, 0.85, 1, 0.8],
  wrist: [0, 1.5, 0.4, 1.35, 1, 1.0],
  clasp: [0, 0.3, 0.4, 0, 1, -0.1],
  grip: [0, 0.2, 0.25, -0.3, 1, -0.2],
  eyes: [0, 1, 0.12, 0],
};

/** Spent, it folds up over its hands and sinks. */
const RECOVER: Curves = {
  rise: [0, 0.0, 0.22, -0.2, 0.5, -0.36, 0.72, -0.3, 1, -0.03],
  ahead: [0, 0.5, 0.3, 0.34, 0.7, 0.1, 1, 0],
  nod: [0, 0.3, 0.3, 0.62, 0.6, 0.6, 1, 0.04],
  tilt: [0, 0, 0.45, 0.2, 0.8, 0.1, 1, 0],
  lean: [0, 0.62, 0.35, 0.5, 0.7, 0.3, 1, 0.02],
  fold: [0, 0.1, 0.35, 1, 0.65, 0.9, 1, 0],
  apart: [0, 0, 0.4, -0.2, 0.7, -0.16, 1, 0],
  lift: [0, 0.46, 0.4, 0.12, 0.7, 0.08, 1, 0],
  reach: [0, 0.75, 0.4, 0.2, 0.7, 0.1, 1, 0],
  wrist: [0, 1.0, 0.4, 0.2, 1, 0],
  grip: [0, 0, 0.4, 0.8, 0.8, 0.6, 1, 0.25],
};

/** Hit, it flies back like a sheet; hands and rags stay where they were and come after. */
const STAGGER: Curves = {
  rise: [0, 0, 0.16, 0.14, 0.45, -0.06, 0.75, -0.02, 1, 0],
  ahead: [0, 0, 0.17, -0.58, 0.45, -0.44, 0.75, -0.12, 1, 0],
  aside: [0, 0, 0.2, 0.16, 0.6, 0.08, 1, 0],
  nod: [0, 0, 0.12, -0.75, 0.4, 0.22, 0.65, -0.06, 1, 0],
  look: [0, 0, 0.14, 0.7, 0.42, -0.3, 0.75, 0.05, 1, 0],
  tilt: [0, 0, 0.16, 0.55, 0.45, -0.3, 0.8, 0.04, 1, 0],
  lean: [0, 0, 0.2, -0.62, 0.5, -0.3, 0.8, 0.06, 1, 0],
  roll: [0, 0, 0.2, 0.35, 0.55, -0.14, 1, 0],
  apart: [0, 0, 0.18, 0.22, 0.5, 0.16, 1, 0],
  reach: [0, 0.1, 0.16, 0.56, 0.45, 0.22, 1, 0],
  lift: [0, 0.1, 0.18, 0.48, 0.5, 0.16, 1, 0],
  wrist: [0, 0.3, 0.2, 0.9, 0.6, 0.2, 1, 0],
  grip: [0, -0.3, 0.6, -0.1, 1, 0.25],
  gust: [0, 1, 0.28, 0.85, 0.6, 0, 1, 0],
};

/** Metres per second at which it glides as fast as it can (DESIGN, section 6). */
const FULL = 3;

/** Something that comes now and then, stays a while, and goes: 0 to 1. */
const now = (age: number, pace: number, offset: number, rare: number): number =>
  smooth(rare, rare + 0.16, Math.sin(age * pace + offset));

/** Drifting on the spot, and gliding: `ahead` and `aside` are its speeds, as seen from itself. */
function drifting(state: WraithState, age: number, ahead: number, aside: number): Posture {
  const fast = Math.max(-1, Math.min(1, ahead / FULL));
  const slides = Math.max(-1, Math.min(1, aside / FULL));
  const still = 1 - Math.min(1, Math.hypot(fast, slides) * 2.5);
  const calm = state.phase === 'idle' ? still : 0;
  const wander = Math.sin(age * 0.53) + 0.6 * Math.sin(age * 0.87 + 2);
  // It listens: the head lies over to one side, stays there, and suddenly to the other.
  const listens = now(age, 0.61, 0.4, 0.25) - now(age, 0.47, 3.7, 0.35);
  const glance = now(age, 0.39, 5.2, 0.4) - now(age, 0.31, 1.9, 0.45);
  return {
    ...RESTING,
    rise: 0.035 * Math.sin(age * 1.15) + 0.02 * wander * calm - 0.05 * Math.abs(fast),
    ahead: 0.1 * fast + 0.03 * Math.sin(age * 0.71 + 1) * calm,
    aside: 0.055 * wander * calm + 0.06 * slides,
    nod: (0.08 + 0.12 * Math.abs(listens)) * calm + 0.1 * fast,
    look: 0.7 * glance * calm,
    tilt: 0.42 * listens * calm - 0.16 * slides,
    lean: 0.42 * fast,
    roll: -0.3 * slides + 0.05 * wander * calm,
    apart: 0.03 * Math.sin(age * 0.8 + 0.5) + 0.05 * Math.abs(fast),
    reach: -0.48 * fast + 0.03 * Math.sin(age * 0.93) * calm,
    lift: 0.04 * Math.sin(age * 0.67 + 2) * calm + 0.05 * Math.abs(fast),
    wrist: 0.12 + 0.12 * Math.sin(age * 0.9) * calm - 0.45 * fast,
    grip: 0.25 + 0.2 * Math.sin(age * 0.73 + 1) * calm,
  };
}

function along(base: Posture, curves: Curves, t: number): Posture {
  const posture = { ...base };
  for (const [name, points] of Object.entries(curves) as [Trait, readonly number[]][]) {
    posture[name] = curve(points, t);
  }
  return posture;
}

/** `age` is that of the picture, for what never stops. `side` is 1 or -1: the way it is pushed. */
export function postureOf(
  state: WraithState,
  age: number,
  [ahead, aside]: readonly [number, number],
  side: number,
): Posture {
  const base = drifting(state, age, ahead, aside);
  const t = state.length > 0 ? state.seconds / state.length : 1;
  switch (state.phase) {
    case 'idle':
    case 'approach':
      return base;
    case 'notice':
      return along(base, NOTICE, t);
    case 'windup':
      return along(RESTING, WINDUP, t);
    case 'strike':
      return along(RESTING, STRIKE, t);
    case 'recover':
      return along(base, RECOVER, t);
    case 'stagger':
      return mirrored(along(RESTING, STAGGER, t), side);
    case 'dead':
      return RESTING;
  }
}

/** The same towards the right when `side` is -1. */
function mirrored(posture: Posture, side: number): Posture {
  const result = { ...posture };
  for (const name of ['aside', 'look', 'tilt', 'roll'] as const) result[name] *= side;
  return result;
}
