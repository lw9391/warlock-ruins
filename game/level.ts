import type { Area, Box, Lane, Standing } from './shapes.ts';
import type { MonsterKind, TrapKind } from './state.ts';

/**
 * What the rules need to know of a place, in the smallest form that milestone 1 can be played in.
 * Task 2.1 replaces it with kit pieces on a grid.
 *
 * Boxes, monsters and everything else that has an `id` share one set of names.
 */
export interface Level {
  readonly solids: readonly Solid[];
  readonly objects: readonly LevelObject[];
  readonly monsters: readonly MonsterSpawn[];
  readonly traps: readonly LevelTrap[];
  readonly shrines: readonly Shrine[];
  /** Where the game begins, which counts as a shrine. */
  readonly start: Standing;
  /** Whoever sinks below this height has fallen into a pit or into deep water. */
  readonly fallBelow: number;
}

/** Stone that never changes. */
export interface Solid extends Box {
  /** Makes a ramp of the box: the side of its top that stays, while the opposite one is lowered. */
  readonly risesTo?: 'north' | 'east' | 'south' | 'west';
  /** Floor that nobody is returned to after a fall, because of a trap. */
  readonly unsafe?: true;
}

export type ObjectKind = 'brazier' | 'vines' | 'block' | 'water' | 'step';

/** Something that spells change. What it does is a row in `game/objects.ts`. */
export interface LevelObject extends Box {
  readonly id: string;
  readonly kind: ObjectKind;
  /** Nobody can see it, and only `reveal` touches it. */
  readonly hidden?: true;
  /** The line of 1 m cells it slides along: from the middle of the first to that of the last. */
  readonly groove?: { readonly axis: 'x' | 'z'; readonly from: number; readonly to: number };
}

export interface MonsterSpawn extends Standing {
  readonly id: string;
  readonly kind: MonsterKind;
  /** It never leaves this, and loses interest in a player who does. */
  readonly region: Area;
}

/** The box is the wall with the holes, for spells and the reticle to find. */
export interface LevelTrap extends Box {
  readonly id: string;
  readonly kind: TrapKind;
  /** Stepping here sets it off. */
  readonly plate: Area;
  readonly lane: Lane;
}

export interface Shrine extends Box {
  readonly id: string;
  /** Where the player stands after dying. */
  readonly stand: Standing;
}
