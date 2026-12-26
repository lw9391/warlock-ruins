import type { Gait } from './gait.ts';
import { curve, mixed, smooth, type Curve } from '../curves.ts';

/** What the rules say about a jaguar at one moment, and nothing else. */
export interface BeastState {
  readonly phase: BeastPhase;
  /** Seconds since the phase began. */
  readonly seconds: number;
  /** Seconds that the phase takes in all. */
  readonly length: number;
  /** Metres per second, ahead. */
  readonly speed: number;
  /** Radians to the left; at 0 it faces -Z, like everyone in the game. */
  readonly yaw: number;
  /** The direction in which it hops when it dodges. Without it that is to its left. */
  readonly dodgeYaw?: number;
}

/** The way of a hop as the body sees it: the parts that go ahead and to the left make 1 together. */
export function hopOf({ yaw, dodgeYaw = yaw + Math.PI / 2 }: BeastState): {
  readonly ahead: number;
  readonly left: number;
} {
  return { ahead: Math.cos(dodgeYaw - yaw), left: Math.sin(dodgeYaw - yaw) };
}

export type BeastPhase =
  'idle' | 'notice' | 'approach' | 'dodge' | 'windup' | 'strike' | 'recover' | 'stagger' | 'dead';

/** How the body is held, apart from what the gait does to it. Metres and radians; 0 is standing. */
export interface Posture {
  /** Height of hips and shoulders. */
  hips: number;
  withers: number;
  /** The whole trunk, against the paws. */
  ahead: number;
  aside: number;
  /** Lying over to the right. */
  roll: number;
  /** The back rounds up. */
  arch: number;
  /** The spine bends to the left. */
  bend: number;
  /** Height of the skull above the ground, however the shoulders move. */
  head: number;
  /** The nose points down, to the left, and the crown leans to the right. */
  nod: number;
  look: number;
  tilt: number;
  jaw: number;
  /** Ears laid back. */
  ears: number;
  /** The tail at its root and along its length, both upwards, and to the left. */
  tail: number;
  curl: number;
  wag: number;
  /** How far apart the paws stand; 1 is as at rest. */
  wide: number;
  /** Red eyes, from 0 to 1. */
  eyes: number;
}

export type Trait = keyof Posture;

const HEAD = 0.69;
const STANDING: Posture = {
  hips: 0,
  withers: 0,
  ahead: 0,
  aside: 0,
  roll: 0,
  arch: 0,
  bend: 0,
  head: HEAD,
  nod: 0,
  look: 0,
  tilt: 0,
  jaw: 0.04,
  ears: 0,
  tail: 0,
  curl: 0,
  wag: 0,
  wide: 1,
  eyes: 0,
};

/** Radians per second with which each phase pulls the body into its posture. */
export const PACE: Readonly<Record<BeastPhase, number>> = {
  idle: 7,
  notice: 15,
  approach: 9,
  dodge: 30,
  windup: 24,
  strike: 34,
  recover: 22,
  stagger: 26,
  dead: 24,
};

type Curves = Partial<Record<Trait, Curve>>;

/** Fills a posture from curves, over what the body does anyway. */
function along(base: Posture, curves: Curves, t: number): Posture {
  const posture = { ...base };
  for (const [name, points] of Object.entries(curves) as [Trait, Curve][]) {
    posture[name] = curve(points, t);
  }
  return posture;
}

/** The head comes up at once, and then nothing moves. */
const NOTICE: Curves = {
  head: [0, HEAD, 0.28, 0.815, 1, 0.795],
  withers: [0, 0, 0.3, 0.018, 1, 0.012],
  nod: [0, 0, 0.25, -0.1, 1, 0.04],
  ears: [0, 0, 0.2, -0.35],
  tail: [0, 0, 0.4, 0.28],
};

/**
 * A hop to the left: it dips, throws itself over, and lands on the paws of that side. It never takes
 * its eyes off whoever shoots.
 */
const DODGE: Curves = {
  withers: [0, -0.06, 0.12, -0.15, 0.36, 0.06, 0.6, 0.04, 0.88, -0.13, 1, -0.09],
  hips: [0, -0.05, 0.12, -0.14, 0.4, 0.05, 0.64, 0.03, 0.9, -0.12, 1, -0.08],
  aside: [0, 0, 0.14, -0.1, 0.5, 0.02, 0.86, 0.13, 1, 0.05],
  roll: [0, 0, 0.18, -0.34, 0.5, -0.22, 0.84, 0.2, 1, 0.08],
  bend: [0, 0, 0.2, 0.22, 0.7, -0.12, 1, 0],
  arch: [0, 0.1, 0.4, 0.22, 1, 0.12],
  head: [0, 0.6, 0.3, 0.66, 1, 0.6],
  tilt: [0, 0, 0.25, -0.2, 0.8, 0.1, 1, 0],
  jaw: [0, 0.1, 0.25, 0.4, 1, 0.15],
  ears: [0, 0.4, 0.2, 1, 1, 0.6],
  tail: [0, 0.4, 0.4, 1.1, 1, 0.5],
  wag: [0, 0, 0.25, -0.95, 0.7, 0.6, 1, 0.2],
  wide: [0, 1.1, 0.3, 1.0, 0.85, 1.3, 1, 1.2],
};

/** The same straight ahead: a short leap, off the hind paws and onto the front ones. */
const SPRING: Curves = {
  withers: [0, -0.06, 0.14, -0.07, 0.36, 0.1, 0.62, 0.05, 0.88, -0.12, 1, -0.07],
  hips: [0, -0.06, 0.14, -0.15, 0.4, 0.03, 0.66, 0.09, 0.9, -0.03, 1, -0.06],
  ahead: [0, 0, 0.14, -0.07, 0.5, 0.04, 1, 0.03],
  arch: [0, 0.1, 0.16, 0.24, 0.45, -0.22, 0.8, 0.12, 1, 0.1],
  head: [0, 0.6, 0.3, 0.7, 1, 0.6],
  jaw: [0, 0.1, 0.25, 0.4, 1, 0.15],
  ears: [0, 0.4, 0.2, 1, 1, 0.6],
  tail: [0, 0.4, 0.4, 0.9, 1, 0.5],
};

/** Sinks between its shoulders, weight on the hind legs, the tail up like a flag. */
const WINDUP: Curves = {
  withers: [0, -0.06, 0.3, -0.19, 0.85, -0.205, 1, -0.235],
  hips: [0, -0.04, 0.34, -0.17, 0.85, -0.18, 1, -0.225],
  ahead: [0, 0, 0.35, -0.09, 0.85, -0.12, 1, -0.17],
  head: [0, 0.55, 0.3, 0.44, 1, 0.4],
  nod: [0, 0, 0.3, -0.06, 1, -0.02],
  arch: [0, 0.05, 0.4, 0.18, 1, 0.34],
  jaw: [0, 0.1, 0.4, 0.3, 1, 0.5],
  ears: [0, 0.4, 0.2, 1],
  tail: [0, 0.9, 0.25, 1.95, 1, 2.05],
  wide: [0, 1.05, 0.4, 1.25],
  eyes: [0, 0.3, 0.08, 1],
};

/** Off the hind paws, stretched in the air, and down onto the front paws. */
const STRIKE: Curves = {
  withers: [0, -0.21, 0.16, 0.08, 0.42, 0.18, 0.72, 0.09, 1, -0.1],
  hips: [0, -0.21, 0.16, -0.08, 0.45, 0.1, 0.75, 0.18, 1, 0.12],
  ahead: [0, -0.17, 0.35, 0.06, 1, 0.04],
  head: [0, 0.42, 0.25, 0.8, 0.55, 0.82, 1, 0.6],
  nod: [0, 0, 0.3, -0.12, 0.7, 0.05, 1, 0.1],
  arch: [0, 0.34, 0.3, -0.42, 0.55, -0.3, 1, 0.45],
  jaw: [0, 0.5, 0.3, 0.85, 0.8, 0.8, 1, 0.35],
  ears: [0, 1],
  tail: [0, 2, 0.35, 0.95, 0.7, 0.7, 1, 1.15],
  wide: [0, 1.2, 0.4, 1.35, 1, 1.15],
  eyes: [0, 1, 0.12, 0],
};

/** The front legs give, the hind legs swing in below, and it gathers itself. */
const RECOVER: Curves = {
  withers: [0, -0.1, 0.13, -0.225, 0.34, -0.15, 0.7, -0.07, 1, -0.03],
  hips: [0, 0.13, 0.16, 0.0, 0.34, -0.165, 0.62, -0.09, 1, -0.02],
  ahead: [0, 0.04, 0.18, 0.12, 0.5, 0.0, 1, 0],
  arch: [0, 0.45, 0.25, 0.3, 0.6, 0.12, 1, 0],
  head: [0, 0.62, 0.15, 0.46, 0.42, 0.52, 0.75, 0.6, 1, 0.63],
  nod: [0, 0.1, 0.15, 0.22, 0.45, -0.05, 1, 0],
  look: [0, 0, 0.4, 0.12, 0.62, -0.14, 0.85, 0],
  tilt: [0.35, 0, 0.5, 0.2, 0.65, -0.16, 0.8, 0],
  jaw: [0, 0.35, 0.2, 0.1, 0.6, 0.2, 1, 0.05],
  ears: [0, 0.9, 1, 0.1],
  tail: [0, 1.2, 0.2, 1.35, 0.6, 0.4, 1, 0.15],
  wag: [0, 0, 0.25, 0.5, 0.55, -0.4, 0.9, 0],
  wide: [0, 1.2, 1, 1],
};

/** Pushed over to the left: the body goes first, the paws catch up, the head whips after. */
const STAGGER: Curves = {
  aside: [0, 0, 0.2, 0.34, 0.45, 0.24, 1, 0],
  ahead: [0, 0, 0.2, -0.14, 0.6, -0.08, 1, 0],
  roll: [0, 0, 0.18, -0.66, 0.38, -0.42, 0.62, 0.16, 0.85, -0.03, 1, 0],
  withers: [0, -0.05, 0.28, -0.17, 0.55, -0.09, 1, -0.02],
  hips: [0, -0.03, 0.34, -0.15, 0.62, -0.06, 1, -0.01],
  bend: [0, 0, 0.16, -0.5, 0.5, 0.2, 1, 0],
  head: [0, 0.6, 0.2, 0.62, 0.45, 0.47, 1, 0.62],
  look: [0, 0, 0.14, -0.75, 0.42, 0.35, 0.75, -0.05, 1, 0],
  tilt: [0, 0, 0.16, 0.45, 0.45, -0.3, 0.8, 0],
  nod: [0, 0, 0.18, -0.2, 0.45, 0.25, 1, 0],
  jaw: [0, 0.2, 0.14, 0.6, 0.6, 0.12, 1, 0.05],
  ears: [0, 0.6, 0.1, 1, 0.7, 0.8, 1, 0.2],
  tail: [0, 0.6, 0.25, 1.1, 0.6, 0.5, 1, 0.1],
  wag: [0, 0, 0.2, -0.9, 0.5, 0.8, 1, 0],
  wide: [0, 1.1, 0.4, 1.5, 1, 1],
};

/** Seconds from the last blow until it lies still, and the most that this may take of the phase. */
const DEATH_TIME = 1.25;
const DEATH_SHARE = 0.78;
/** How far the fall is, from 0 to 1. It is never cut off, and then the body lies for a while. */
export const fallen = ({ seconds, length }: Pick<BeastState, 'seconds' | 'length'>): number =>
  Math.min(1, seconds / Math.min(DEATH_TIME, DEATH_SHARE * (length || Infinity)));
/** The front legs go, then the hind legs, and it rolls onto its left side. */
const DEATH: Curves = {
  withers: [
    0, -0.09, 0.1, -0.13, 0.22, -0.22, 0.42, -0.35, 0.62, -0.457, 0.72, -0.444, 0.82, -0.457,
  ],
  hips: [0, 0, 0.25, -0.06, 0.5, -0.3, 0.7, -0.475, 0.79, -0.465, 0.88, -0.475],
  roll: [0, 0, 0.25, -0.12, 0.48, -0.75, 0.68, -1.5, 0.78, -1.42, 0.88, -1.48],
  aside: [0, 0, 0.6, 0.2, 0.8, 0.22],
  ahead: [0, 0, 0.4, 0.1, 0.8, 0.12],
  arch: [0, 0.1, 0.4, 0.3, 0.9, 0.16],
  bend: [0, 0, 0.35, 0.25, 0.85, -0.1],
  head: [0, 0.78, 0.12, 0.72, 0.4, 0.4, 0.72, 0.225, 0.8, 0.245, 0.92, 0.225],
  nod: [0, -0.45, 0.12, -0.35, 0.45, 0.25, 0.85, 0.12],
  look: [0, -0.4, 0.15, -0.3, 0.8, 0.1],
  tilt: [0, 0, 0.4, 0.1, 0.74, -1.15, 0.9, -1.1],
  jaw: [0, 0.6, 0.15, 0.6, 0.6, 0.3, 1, 0.35],
  ears: [0, 0.4, 0.6, 0.7],
  tail: [0, 0.5, 0.5, 0.3, 0.9, 0],
  wide: [0, 1, 0.4, 1.2],
};

/** The head goes down to smell the ground: metres, and radians of the nose. */
const SMELLS = { down: 0.3, nod: 0.25 };

/** The posture of going at a speed: low and level when it stalks, long when it gallops. */
function going(state: BeastState, gait: Gait, seconds: number): Posture {
  const stalks = state.phase === 'approach' ? gait.walk : 0;
  const stands = 1 - smooth(0.1, 0.8, Math.abs(state.speed));
  const breath = Math.sin(seconds * 1.9);
  // Slow, never quite repeating: weight from leg to leg, a look around.
  const drift = Math.sin(seconds * 0.71) + 0.6 * Math.sin(seconds * 1.13 + 1);
  const glance = smooth(0.35, 0.8, Math.sin(seconds * 0.43 + 0.6));
  const other = smooth(0.45, 0.85, Math.sin(seconds * 0.37 + 3.4));
  // And now and then it lowers its head and smells the ground.
  const smells = smooth(0.72, 0.96, Math.sin(seconds * 0.39 + 3.9));
  const flicks = smooth(0.3, 0.9, Math.sin(seconds * 0.9 + 1.2));
  const calm = state.phase === 'idle' ? stands : 0;
  return {
    ...STANDING,
    hips: -0.035 * stalks - 0.02 * gait.trot - 0.03 * gait.gallop + 0.003 * breath * stands,
    withers: -0.06 * stalks - 0.025 * gait.trot - 0.045 * gait.gallop + 0.005 * breath * stands,
    aside: 0.02 * drift * calm,
    roll: 0.024 * drift * calm,
    bend: (0.1 * glance - 0.08 * other) * calm,
    arch: 0.03 * stands + 0.06 * gait.gallop,
    head:
      mixed(HEAD, 0.6, stalks) -
      SMELLS.down * smells * calm -
      0.02 * gait.gallop -
      0.01 * gait.walk * (1 - stands),
    nod: 0.04 * stalks - 0.03 * gait.gallop + 0.02 * breath * calm + SMELLS.nod * smells * calm,
    look: (0.5 * glance - 0.42 * other) * calm,
    tilt: 0.05 * drift * calm,
    jaw: 0.04 + 0.03 * breath * stands + 0.16 * gait.gallop,
    ears: 0.35 * gait.gallop - 0.15 * stalks,
    tail: 0.12 * stalks + 0.35 * gait.trot + 0.75 * gait.gallop,
    curl: 0.1 * gait.gallop,
    wag:
      (0.36 * Math.sin(seconds * 1.35) + 0.4 * flicks * Math.sin(seconds * 6.5)) *
      (stands + 0.6 * gait.walk * (1 - stands)),
    wide: mixed(0.62, 1, stands),
  };
}

/** `seconds` is the age of the picture, for what never stops: breath, glances, the tail. */
export function postureOf(state: BeastState, gait: Gait, seconds: number, side: number): Posture {
  const base = going(state, gait, seconds);
  const t = state.length > 0 ? state.seconds / state.length : 1;
  switch (state.phase) {
    case 'idle':
    case 'approach':
      return base;
    case 'notice':
      return along({ ...base, wag: 0, look: 0, bend: 0 }, NOTICE, t);
    case 'dodge':
      return hopping(state, { ...base, wag: 0, look: 0 }, t);
    case 'windup':
      return along({ ...base, wag: 0 }, WINDUP, t);
    case 'strike':
      return along({ ...base, wag: 0 }, STRIKE, t);
    case 'recover':
      return along(base, RECOVER, t);
    case 'stagger':
      return mirrored(along(base, STAGGER, t), side);
    case 'dead':
      return mirrored(along(STANDING, DEATH, fallen(state)), side);
  }
}

/** Between the hop aside and the one ahead, by how much of its way goes where. */
function hopping(state: BeastState, base: Posture, t: number): Posture {
  const { ahead, left } = hopOf(state);
  const posture = mirrored(along(base, DODGE, t), left < 0 ? -1 : 1);
  const springs = along(base, SPRING, t);
  for (const name of Object.keys(posture) as Trait[]) {
    posture[name] = mixed(posture[name], springs[name], ahead * ahead);
  }
  return posture;
}

/** The same towards the right when `side` is -1. */
function mirrored(posture: Posture, side: number): Posture {
  const result = { ...posture };
  for (const name of ['aside', 'roll', 'bend', 'look', 'tilt', 'wag'] as const) {
    result[name] *= side;
  }
  return result;
}
