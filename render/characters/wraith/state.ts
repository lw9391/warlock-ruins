import type { ShownMonster } from '../../blend.ts';

/** What the rules say about a wraith at one moment. `ShownMonster` has all that is needed. */
export interface WraithState extends Pick<
  ShownMonster,
  'phase' | 'seconds' | 'length' | 'speed' | 'yaw'
> {
  /** From 0, nearly unseen, to 1, fully there. Without it the wraith is there. */
  readonly revealed?: number;
  /** Radians from where it faces to where the player is, to the left. The mask looks there. */
  readonly look?: number;
}

export type WraithPhase = WraithState['phase'];
