/**
 * What the picture of the Guardian needs to know, and nothing else. What concerns its hands and its
 * blows is in blows.ts.
 */
import type { Point } from '../../../game/shapes.ts';
import type { ShownMonster } from '../../blend.ts';
import type { HandAct, HandState } from './blows.ts';

/**
 * The head is the monster itself; x, z and yaw never change. Of the phases of `ShownMonster`, `idle`
 * sleeps, `notice` wakes up (3 s), `dead` falls apart (4 s), and all others are the fight: what
 * happens in it is said by `hands`. Left out, the right hand slams with `windup`, `strike` and
 * `recover`, so that it can be shown like any other monster.
 */
export interface GuardianState extends ShownMonster {
  /** Its left hand, then its right one. Not read while it sleeps, wakes up or is dead. */
  readonly hands?: readonly [HandState, HandState];
  /** Whom it looks at, in the world. */
  readonly looksAt?: Point | null;
  /** The mask is open and Ember burns the pale stone behind it. */
  readonly exposed?: boolean;
  /** Below half health. */
  readonly worn?: boolean;
  /** Seconds since it was last hurt. Whenever this gets smaller, the head jerks back. */
  readonly hurt?: number;
}

/** What a hand is shown to do: on the floor like scenery, getting up from there, or in ruins. */
export type ShownAct = HandAct | 'lie' | 'wake' | 'dead';
export interface ShownHand extends Omit<HandState, 'act'> {
  readonly act: ShownAct;
}

const RESTING = { phase: 'windup', seconds: 0, length: 0, target: null, slowed: false } as const;
const ACTS = { idle: 'lie', notice: 'wake', dead: 'dead' } as const;

/** What both hands do. */
export function handsOf(state: GuardianState): readonly [ShownHand, ShownHand] {
  const { phase, seconds, length } = state;
  if (phase === 'idle' || phase === 'notice' || phase === 'dead') {
    const both = { ...RESTING, act: ACTS[phase], seconds, length };
    return [both, both];
  }
  if (state.hands) return state.hands;
  const hovers = { ...RESTING, act: 'hover', seconds } as const;
  if (phase === 'approach' || phase === 'dodge' || phase === 'stagger') return [hovers, hovers];
  const target = {
    x: state.x - Math.sin(state.yaw) * SLAMS_AHEAD,
    y: state.y,
    z: state.z - Math.cos(state.yaw) * SLAMS_AHEAD,
  };
  return [hovers, { act: 'slam', phase, seconds, length, target, slowed: false }];
}
/** Metres before the head at which a hand comes down of which nothing more is known. */
const SLAMS_AHEAD = 5;
