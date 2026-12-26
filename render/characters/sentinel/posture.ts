import type { ShownMonster } from '../../blend.ts';
import { curve, smooth } from '../curves.ts';

/** What the rules say about a sentinel at one moment. The last two are optional. */
export interface SentinelState extends Pick<
  ShownMonster,
  'phase' | 'seconds' | 'length' | 'speed' | 'yaw'
> {
  /** The core can be hurt just now: it shines brighter. */
  readonly exposed?: boolean;
  /**
   * Seconds since a spell last hit the shield. Whenever this gets smaller, the shield is jolted: a
   * mark for one tick would be missed by pictures that are drawn less often.
   */
  readonly blocked?: number;
}

export type Phase = SentinelState['phase'];

/** How the body is held, apart from what walking does to it. Metres and radians, seen from the root. */
export interface Posture {
  /** The hips: lower than at rest, ahead, to the left, and turned to the left. */
  down: number;
  ahead: number;
  aside: number;
  hips: number;
  /** The torso: leaning ahead, turned to the left, and over to the left. */
  lean: number;
  twist: number;
  tilt: number;
  /** The head, however the torso leans: down, to the left, and over to the left. */
  nod: number;
  look: number;
  cant: number;
  /** The middle of the shield: to the left, up, ahead; turned to the left, leaning ahead, and over. */
  sx: number;
  sy: number;
  sz: number;
  sturn: number;
  spitch: number;
  sroll: number;
  /** The slamming arm: 0 hangs, π/2 points ahead, π up. Outwards, and the share of its length. */
  swing: number;
  out: number;
  reach: number;
  /** The fist bends up in its wrist. */
  wrist: number;
  /** From 0, free, to 1, when the fist is on the ground at `gx` and `gz`, for its wrist. */
  grip: number;
  gx: number;
  gz: number;
  /** On the ground it stands on its knuckles at 0 and lies flat, pointing ahead, at 1. */
  lay: number;
  /** Metres that the left foot stands ahead, and how far both are apart; 1 is as at rest. */
  stance: number;
  wide: number;
  /** Light of the core, and how far it runs along its seams. */
  core: number;
  crack: number;
}

export type Trait = keyof Posture;

/** On guard: the shield between it and the player, the fist just above the ground. */
export const GUARD: Readonly<Posture> = {
  ...{ down: 0.05, ahead: 0, aside: 0, hips: 0, lean: 0.05, twist: 0, tilt: 0 },
  ...{ nod: 0.02, look: 0, cant: 0 },
  ...{ sx: 0.16, sy: 1.0, sz: 0.82, sturn: 0, spitch: 0, sroll: 0 },
  ...{ swing: 0.1, out: 0.24, reach: 0.89, wrist: 0, grip: 0, gx: -0.82, gz: 0.3, lay: 0 },
  ...{ stance: 0, wide: 1, core: 0.4, crack: 0.26 },
};

/** Asleep: head bowed, shield and fist set down. Nothing in it moves. */
const STATUE: Partial<Posture> = {
  ...{ down: 0.03, lean: 0.09, nod: 0.42, sx: 0.13, sy: 0.77, sz: 0.76, spitch: 0.03 },
  ...{ grip: 1, core: 0.12, crack: 0.14 },
};

/** Radians per second with which a phase leaves the posture before it behind. */
export const PACE: Readonly<Record<Phase, number>> = {
  idle: 5,
  notice: 12,
  approach: 7,
  dodge: 7,
  windup: 13,
  strike: 24,
  recover: 16,
  stagger: 14,
  dead: 10,
};

type Curves = Partial<Record<Trait, readonly number[]>>;

/** It wakes joint by joint: head, shoulders, fist, and last the shield is torn off the ground. */
const NOTICE: Curves = {
  nod: [0, 0.42, 0.1, 0.4, 0.2, -0.13, 0.3, 0.02, 1, 0.02],
  look: [0.2, 0, 0.3, 0.26, 0.4, 0.24, 0.52, -0.16, 0.7, 0],
  lean: [0, 0.09, 0.22, 0.09, 0.34, -0.06, 0.44, -0.02, 0.6, -0.04, 0.84, 0.09, 1, 0.05],
  twist: [0.24, 0, 0.36, 0.13, 0.46, 0.1, 0.58, -0.09, 0.8, 0],
  tilt: [0.28, 0, 0.38, -0.05, 0.56, 0.05, 0.75, 0],
  down: [0, 0.03, 0.3, -0.01, 0.62, 0.0, 0.84, 0.1, 1, 0.05],
  grip: [0.36, 1, 0.5, 0],
  swing: [0.36, 0.1, 0.54, 0.42, 0.72, 0.02, 0.86, 0.14, 1, 0.1],
  reach: [0.36, 0.89, 0.54, 0.8, 0.74, 0.92, 1, 0.89],
  sy: [0.5, 0.77, 0.56, 0.78, 0.74, 1.12, 0.88, 0.98, 1, 1],
  sz: [0.5, 0.76, 0.7, 0.7, 1, 0.82],
  spitch: [0.46, 0.03, 0.58, -0.12, 0.76, 0.05, 1, 0],
  core: [0, 0.12, 0.3, 0.8, 1, 0.4],
  crack: [0, 0.14, 0.35, 0.42, 1, 0.26],
};

/** The shield swings aside and the arm goes up, with the whole body behind it. Then it is held. */
const WINDUP: Curves = {
  swing: [0, 0.1, 0.13, -0.28, 0.3, 0.7, 0.52, 3.05, 0.62, 3.42, 0.72, 3.36, 1, 3.5],
  reach: [0, 0.89, 0.13, 0.9, 0.3, 0.64, 0.5, 0.86, 0.62, 0.96, 1, 0.94],
  out: [0, 0.24, 0.28, 0.5, 0.5, 0.2, 1, 0.24],
  wrist: [0, 0, 0.13, 0.15, 0.55, -0.35, 1, -0.55],
  twist: [0, 0, 0.13, 0.14, 0.55, -0.6, 0.7, -0.56, 1, -0.68],
  lean: [0, 0.05, 0.14, 0.2, 0.56, -0.27, 0.7, -0.24, 1, -0.33],
  tilt: [0, 0, 0.14, 0.06, 0.56, -0.13, 1, -0.16],
  down: [0, 0.05, 0.16, 0.14, 0.56, 0, 0.7, 0.02, 1, 0],
  ahead: [0, 0, 0.16, 0.05, 0.56, -0.09, 1, -0.14],
  aside: [0, 0, 0.16, 0.05, 0.56, -0.08, 1, -0.09],
  hips: [0, 0, 0.55, -0.2, 1, -0.24],
  stance: [0, 0, 0.02, 0.55],
  nod: [0, 0.02, 0.14, 0.12, 0.5, -0.02, 1, 0.12],
  cant: [0.3, 0, 0.6, -0.12, 1, -0.14],
  sx: [0, 0.16, 0.14, 0.1, 0.52, 0.8, 0.64, 0.86, 1, 0.84],
  sy: [0, 1, 0.14, 0.94, 0.52, 1.16, 1, 1.22],
  sz: [0, 0.82, 0.14, 0.84, 0.52, 0.5, 1, 0.42],
  sturn: [0, 0, 0.14, -0.08, 0.54, 0.95, 0.64, 1.05, 1, 1],
  sroll: [0.2, 0, 0.6, 0.2, 1, 0.24],
};

/** Metres from the root at which the wrist comes down. The fist is another half metre long. */
const HIT = { x: -0.2, z: 2.485 };

/** Everything falls, slow for a moment and then faster than the arm alone could. It ends in full
 * speed: the last point of a line lies beyond the end where the ground stops it. */
const STRIKE: Curves = {
  swing: [0, 3.5, 0.22, 3.4, 0.6, 2.35, 1, 1.05, 1.3, 0.3],
  reach: [0, 0.94, 0.5, 1, 1, 1],
  out: [0, 0.24, 1, -0.06],
  wrist: [0, -0.55, 0.45, -0.75, 1, 0.1],
  grip: [0.6, 0, 1, 1, 1.4, 1],
  gx: [0, HIT.x],
  gz: [0, HIT.z],
  lay: [0, 1],
  twist: [0, -0.68, 0.25, -0.6, 1, 0.62, 1.3, 1],
  lean: [0, -0.33, 0.25, -0.22, 1, 1.06, 1.3, 1.6],
  tilt: [0, -0.16, 1, 0.1, 1.3, 0.2],
  down: [0, 0, 0.35, -0.01, 1, 0.33, 1.3, 0.48],
  ahead: [0, -0.14, 0.3, -0.04, 1, 0.83, 1.3, 1.14],
  aside: [0, -0.09, 1, 0.08],
  hips: [0, -0.24, 1, 0.32],
  stance: [0, 0.55],
  nod: [0, 0.12, 0.4, 0, 1, -0.3],
  cant: [0, -0.14, 1, 0.05],
  sx: [0, 0.84, 0.6, 0.98, 1, 1],
  sy: [0, 1.22, 0.5, 1.24, 1, 0.95, 1.3, 0.8],
  sz: [0, 0.42, 1, 0.12],
  sturn: [0, 1, 1, 1.55],
  sroll: [0, 0.24, 1, 0.4],
};

/** Stuck. One pull that fails, one that drags the fist free over the ground; the shield comes last. */
const RECOVER: Curves = {
  swing: [0, 1.05, 0.5, 1, 0.66, 0.5, 0.82, -0.12, 1, 0.1],
  reach: [0, 1, 0.5, 0.96, 0.68, 0.84, 1, 0.89],
  out: [0, -0.06, 0.62, 0.2, 1, 0.24],
  wrist: [0, 0.1, 0.6, 0.2, 1, 0],
  grip: [0, 1, 0.58, 1, 0.74, 0],
  gx: [0, HIT.x, 0.4, HIT.x, 0.7, -0.55],
  gz: [0, HIT.z, 0.4, HIT.z, 0.46, HIT.z - 0.08, 0.7, 1.0, 1, 0.5],
  lay: [0, 1, 0.5, 0.92, 0.74, 0.2, 1, 0],
  lean: [
    0, 1.06, 0.06, 1.1, 0.14, 1.06, 0.25, 1.06, 0.32, 1.1, 0.38, 1.06, 0.56, 0.42, 0.74, -0.08,
    0.88, 0.1, 1, 0.05,
  ],
  down: [0, 0.33, 0.06, 0.34, 0.15, 0.34, 0.25, 0.3, 0.33, 0.34, 0.4, 0.32, 0.6, 0.12, 1, 0.05],
  ahead: [0, 0.83, 0.08, 0.85, 0.25, 0.83, 0.33, 0.86, 0.4, 0.81, 0.6, 0.24, 0.8, -0.03, 1, 0],
  aside: [0, 0.08, 0.5, 0.02, 1, 0],
  twist: [0, 0.62, 0.15, 0.64, 0.25, 0.6, 0.33, 0.64, 0.4, 0.6, 0.6, 0.05, 0.78, -0.12, 1, 0],
  tilt: [0, 0.1, 0.25, 0.16, 0.33, 0.08, 0.55, 0.1, 0.8, -0.03, 1, 0],
  hips: [0, 0.32, 0.4, 0.28, 0.7, 0, 1, 0],
  stance: [0, 0.55, 0.52, 0.55, 0.54, 0],
  nod: [0, -0.3, 0.1, -0.02, 0.25, -0.3, 0.34, -0.16, 0.55, -0.1, 0.7, 0.1, 1, 0.02],
  cant: [0, 0.05, 0.25, 0.14, 0.4, 0, 1, 0],
  sx: [0, 1, 0.1, 0.94, 0.45, 0.92, 0.68, 0.72, 0.86, 0.12, 1, 0.16],
  sy: [0, 0.95, 0.08, 0.86, 0.3, 0.96, 0.5, 0.95, 0.72, 1.14, 0.9, 0.96, 1, 1],
  sz: [0, 0.12, 0.45, 0.22, 0.7, 0.6, 0.88, 0.88, 1, 0.82],
  sturn: [0, 1.55, 0.45, 1.3, 0.7, 0.62, 0.88, -0.1, 1, 0],
  sroll: [0, 0.4, 0.5, 0.25, 0.85, -0.04, 1, 0],
};

/** Swung round by its own weight: arms fly outwards, and one heavy step catches it. */
const STAGGER: Curves = {
  twist: [0, 0, 0.1, 0.5, 0.28, 0.38, 0.5, -0.3, 0.68, 0.1, 0.85, 0],
  tilt: [0, 0, 0.14, -0.24, 0.34, -0.18, 0.52, 0.2, 0.7, -0.05, 0.88, 0],
  lean: [0, 0.05, 0.1, -0.2, 0.32, -0.02, 0.5, 0.36, 0.66, 0.1, 0.8, 0.0, 1, 0.05],
  down: [0, 0.05, 0.16, 0.01, 0.36, 0.08, 0.5, 0.24, 0.68, 0.1, 1, 0.05],
  aside: [0, 0, 0.18, 0.08, 0.42, 0.15, 0.6, 0.03, 0.8, 0],
  ahead: [0, 0, 0.12, -0.08, 0.45, 0.08, 0.7, 0],
  wide: [0, 1, 0.1, 1.15, 0.4, 1.38, 0.7, 1.3, 0.8, 1],
  sx: [0, 0.16, 0.2, 0.86, 0.42, 0.88, 0.64, 0.2, 0.8, 0.12, 1, 0.16],
  sy: [0, 1, 0.2, 1.36, 0.4, 1.2, 0.54, 0.86, 0.75, 1.04, 1, 1],
  sz: [0, 0.82, 0.2, 0.62, 0.42, 0.66, 0.64, 0.92, 1, 0.82],
  sturn: [0, 0, 0.2, 0.75, 0.42, 0.7, 0.66, -0.1, 0.85, 0],
  sroll: [0, 0, 0.2, 0.35, 0.5, -0.12, 0.75, 0],
  swing: [0, 0.1, 0.18, 0.75, 0.4, 0.2, 0.56, 0.5, 0.76, -0.05, 1, 0.1],
  out: [0, 0.24, 0.18, 1.0, 0.4, 0.95, 0.62, 0.5, 0.8, 0.34, 1, 0.24],
  reach: [0, 0.89, 0.2, 0.97, 0.45, 0.92, 1, 0.89],
  look: [0, 0, 0.12, -0.45, 0.4, 0.3, 0.65, 0],
  nod: [0, 0.02, 0.12, -0.25, 0.5, 0.28, 0.75, 0.02],
  cant: [0, 0, 0.14, 0.2, 0.5, -0.12, 0.75, 0],
};

/** Seconds of its last stand: something breaks inside, and it goes to its knees. */
const DEATH: Curves = {
  lean: [0, 0.05, 0.09, -0.22, 0.2, -0.12, 0.4, 0.2, 0.62, 0.6],
  down: [0, 0.05, 0.08, 0.0, 0.18, 0.12, 0.37, 0.5, 0.44, 0.46, 0.52, 0.5],
  ahead: [0, 0, 0.09, -0.05, 0.2, 0.06, 0.38, 0.44, 0.6, 0.5],
  tilt: [0, 0, 0.12, 0.05, 0.45, -0.12],
  twist: [0, 0, 0.1, -0.12, 0.45, 0.12],
  nod: [0, 0, 0.09, -0.4, 0.22, -0.2, 0.45, 0.5],
  swing: [0, 0.1, 0.1, -0.25, 0.4, 0.3],
  out: [0, 0.24, 0.1, 0.4, 0.4, 0.3],
  sy: [0, 1, 0.1, 1.08, 0.4, 0.74],
  sz: [0, 0.82, 0.4, 0.98],
  spitch: [0, 0, 0.1, -0.12, 0.45, 0.14],
  sroll: [0.1, 0, 0.45, -0.12],
  core: [0, 0.6, 0.06, 3.4, 0.2, 2.2, 0.36, 2.8, 0.58, 2.2, 0.9, 0],
  crack: [0, 0.26, 0.08, 0.5, 0.42, 1.12],
};

/**
 * Killed in the middle of something, it does not take up another posture first. What it was doing
 * comes to nothing while it goes to its knees, until `by`. Bowed deep, as when its fist is stuck, it
 * goes down as it is, and this share of each trait is left when the stones let go; 1 for the others.
 */
const LEAVES = {
  from: 0,
  by: 0.42,
  bowed: [0.3, 0.8],
  keeps: { down: 0, ahead: 0.5, lean: 0.95, twist: 0.6, sy: 0, gz: 0.6, core: 0, crack: 0 },
} as const satisfies {
  readonly keeps: Partial<Posture>;
  readonly [key: string]: unknown;
};

/** What is left of the posture `held` in which it was killed, seconds later on the clock of its
 * death. Goes over a posture that `holdTo` has written. */
export function dieFrom(posture: Posture, held: Readonly<Posture>, death: number): void {
  const [some, all] = LEAVES.bowed;
  const bowed = smooth(some, all, held.lean);
  const gone = smooth(LEAVES.from, LEAVES.by, death);
  const keeps: Partial<Posture> = LEAVES.keeps;
  for (const name of Object.keys(posture) as Trait[]) {
    const own = DEATH[name];
    const begins = own ? curve(own, 0) : GUARD[name];
    // A body that hangs down already has nothing to throw back.
    const thrown = (posture[name] - begins) * (LIGHTS.has(name) ? 0 : bowed * RECOILS.less);
    const recoils = thrown * (1 - smooth(RECOILS.from, RECOILS.until, death));
    const left = 1 - gone * (1 - bowed * (keeps[name] ?? 1));
    posture[name] += (held[name] - begins) * left - recoils;
  }
}
const LIGHTS: ReadonlySet<Trait> = new Set(['core', 'crack'] as const);
/** The share of the recoil that a bowed body leaves out, and when it is over. */
const RECOILS = { less: 1, from: 0.15, until: 0.35 };

/** The light of a core that can be hurt, and how it beats. */
const EXPOSED = { core: 1.9, beat: 0.45, pace: 7, crack: 0.42 };

function along(posture: Posture, curves: Curves, t: number): void {
  for (const name in curves) {
    const points = curves[name as Trait];
    if (points) posture[name as Trait] = curve(points, t);
  }
}

/** What is asked for besides the phase. */
export interface Mood {
  /** Seconds that the body has been shown. */
  readonly age: number;
  /** 1 while it is asleep and stands, 0 when it walks. */
  readonly asleep: number;
  /** 1 if it is swung to its left, -1 to its right. */
  readonly side: number;
  /** Seconds on the clock of its death (`collapse.ts`). */
  readonly death: number;
  /** From 0 to 1. */
  readonly exposed: number;
}

/** Writes into `posture` how the body is to be held at this moment. */
export function holdTo(posture: Posture, state: SentinelState, mood: Mood): void {
  Object.assign(posture, GUARD);
  const t = state.length > 0 ? state.seconds / state.length : 1;
  switch (state.phase) {
    case 'idle':
      for (const name in STATUE) {
        const trait = name as Trait;
        posture[trait] += ((STATUE[trait] ?? 0) - posture[trait]) * mood.asleep;
      }
      break;
    case 'approach':
    // It never dodges.
    case 'dodge':
      break;
    case 'notice':
      along(posture, NOTICE, t);
      break;
    case 'windup':
      along(posture, WINDUP, t);
      // Holding such a weight up is not still.
      posture.swing += HOLDS.tremble * Math.sin(state.seconds * HOLDS.pace) * Math.min(1, t * 1.5);
      break;
    case 'strike':
      along(posture, STRIKE, t);
      break;
    case 'recover':
      along(posture, RECOVER, t);
      break;
    case 'stagger':
      along(posture, STAGGER, t);
      for (const name of MIRRORED) posture[name] *= mood.side;
      break;
    case 'dead':
      along(posture, DEATH, mood.death);
      break;
  }
  if (state.phase !== 'dead') {
    const beat = 1 + EXPOSED.beat * Math.sin(mood.age * EXPOSED.pace);
    posture.core += (EXPOSED.core * beat - posture.core) * mood.exposed;
    posture.crack += (EXPOSED.crack - posture.crack) * mood.exposed;
  }
}

const HOLDS = { tremble: 0.012, pace: 38 };
/** The arms are not the same, so only the body falls to either side. */
const MIRRORED = ['twist', 'tilt', 'aside', 'look', 'cant'] as const;
