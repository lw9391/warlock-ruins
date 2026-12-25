/**
 * What the picture of the Guardian needs to know. For whoever writes its rules (task 3.5): this is
 * the smallest state that shows a whole fight. The rules own where a blow lands and when. The
 * picture works out the way of the hands to it, and never asks for more than is in here.
 *
 * A slam lands in the tick in which its wind-up is over: then the hand is down on `target`. A sweep
 * runs through its strike, and `sweepAngle` says where the hand is. The shots of a volley leave
 * during its strike, at `shotAt`, from the points of the fingers (`Guardian.fingertips`).
 */
import type { Point } from '../../../game/shapes.ts';
import type { ShownMonster } from '../../blend.ts';

export type Blow = 'slam' | 'sweep' | 'volley';
export type HandAct =
  /** On the floor like a piece of scenery, before the fight. */
  | 'lie'
  /** Gets up from there. As long as the `notice` of the head, about 3 s. */
  | 'wake'
  /** Between two blows, for as long as the rules like. */
  | 'hover'
  | Blow
  /** Stuck in the floor where a slowed slam has landed. */
  | 'stuck'
  /** Knocked away by Force, until it is back: the head should be `exposed` for as long. */
  | 'thrown'
  | 'dead';

export interface HandState {
  readonly act: HandAct;
  /** Only read for the three blows. After `recover` the rules go on with `hover`. */
  readonly phase: 'windup' | 'strike' | 'recover';
  /** Seconds since the act, or this phase of a blow, began. Frost lets them pass more slowly. */
  readonly seconds: number;
  /** Seconds that it lasts in all. Not read for `lie` and `hover`. */
  readonly length: number;
  /**
   * In the world. Slam: the middle of the circle that it hits; two hands that come down at once need
   * theirs about 1.9 m apart. Sweep: the middle of the band. Both stay the same from the wind-up to
   * the end of the strike. Volley: whom it aims at, may move. Stuck: where the slam has landed. Not
   * read for the others.
   */
  readonly target: Point | null;
  readonly slowed: boolean;
}

/**
 * The head is the monster itself: `phase` and the rest are those of `ShownMonster`, and x, z and yaw
 * never change. `idle` sleeps, `notice` wakes up, `approach` is the fight between blows, `windup`,
 * `strike` and `recover` go with those of a hand, `stagger` is not needed, `dead` takes about 4 s.
 * All that is added here may be left out: then the hands follow the phase by themselves.
 */
export interface GuardianState extends ShownMonster {
  /** Its left hand, then its right one. */
  readonly hands?: readonly [HandState, HandState];
  /** Whom it looks at, in the world. */
  readonly look?: Point | null;
  /** The mask is open and Ember burns the pale stone behind it. */
  readonly exposed?: boolean;
  /** Below half health. */
  readonly worn?: boolean;
  /** Seconds since it was last hurt. Whenever this gets smaller, the head jerks back. */
  readonly hurt?: number;
}

/** What the blows cover on the floor as they are drawn: metres and radians. */
export const COVERS = {
  /** A circle around `target`: from the wrist to the points of the fingers. */
  slam: { radius: 1.15 },
  /**
   * A band around the head through `target`: `across` metres to its inner and its outer side, and to
   * the left and right of it as far as `sweepHalf` says: `half` radians, but no more than `along`
   * metres, or a hand that is far away would be too fast to be seen.
   */
  sweep: { half: 1.05, along: 5.5, across: 0.85 },
  /** One from each finger, the index first and the thumb last. */
  volley: { shots: 5 },
} as const;

/** How far a sweep goes to each side of its target, in radians around the head. */
export const sweepHalf = (radius: number): number =>
  Math.min(COVERS.sweep.half, COVERS.sweep.along / radius);

/**
 * Where the middle of a sweeping hand is, `share` of its strike being over: an angle around the head,
 * from 1 (its own side) to -1 (the other one), in units of `sweepHalf` from `target`.
 */
export const sweepAngle = (share: number): number => 1 - 2 * share * (1.2 - 0.2 * share);

/** The share of a volley's strike at which a finger shoots, counted from 0. */
export const shotAt = (finger: number): number => (finger + 0.5) / COVERS.volley.shots;

/** How far a phase is, from 0 to 1. */
export const shareOf = ({ seconds, length }: { seconds: number; length: number }): number =>
  length > 0 ? Math.min(1, Math.max(0, seconds / length)) : 1;

const RESTING = { phase: 'windup', seconds: 0, length: 0, target: null, slowed: false } as const;

/** Hands for a state that does not mention them: enough to show every phase. */
export function handsOf(state: GuardianState): readonly [HandState, HandState] {
  if (state.phase === 'dead') {
    const dead = { ...RESTING, act: 'dead', seconds: state.seconds, length: state.length } as const;
    return [dead, dead];
  }
  if (state.hands) return state.hands;
  const { phase, seconds, length } = state;
  if (phase === 'idle') {
    const lies = { ...RESTING, act: 'lie', seconds } as const;
    return [lies, lies];
  }
  if (phase === 'notice') {
    const wakes = { ...RESTING, act: 'wake', seconds, length } as const;
    return [wakes, wakes];
  }
  const hovers = { ...RESTING, act: 'hover', seconds } as const;
  if (phase === 'approach' || phase === 'stagger') return [hovers, hovers];
  const target = {
    x: state.x - Math.sin(state.yaw) * SLAMS_AHEAD,
    y: state.y,
    z: state.z - Math.cos(state.yaw) * SLAMS_AHEAD,
  };
  return [hovers, { act: 'slam', phase, seconds, length, target, slowed: false }];
}
/** Metres before the head at which a hand comes down of which nothing more is known. */
const SLAMS_AHEAD = 4;
