import type { Element } from './reactions.ts';

export type Spell = 'ember' | 'force' | 'frost';

export interface Cone {
  readonly reach: number;
  readonly angle: number;
}

interface SpellRow {
  readonly element: Element;
  readonly damage: number;
  readonly mana: number;
  /** From one cast to the next, which is also how long the cast lasts. */
  readonly ticks: number;
  /** The first tick of the cast in which something else may break it off. */
  readonly cancelTick: number;
  /** Metres per second, and metres until it goes out. Null for a spell that does not fly. */
  readonly flight: { readonly speed: number; readonly reach: number } | null;
  /** What it covers at once, or null for a spell that flies. */
  readonly cone: Cone | null;
}

/** DESIGN, section 4. Angles are of the whole cone, in radians. */
export const SPELLS: Readonly<Record<Spell, SpellRow>> = {
  ember: {
    element: 'burn',
    damage: 10,
    mana: 12,
    ticks: 27,
    cancelTick: 9,
    flight: { speed: 28, reach: 30 },
    cone: null,
  },
  force: {
    element: 'push',
    damage: 5,
    mana: 25,
    ticks: 36,
    cancelTick: 12,
    flight: null,
    cone: { reach: 8, angle: Math.PI / 3 },
  },
  frost: {
    element: 'freeze',
    damage: 0,
    mana: 30,
    ticks: 48,
    cancelTick: 13,
    flight: null,
    cone: { reach: 6, angle: Math.PI / 3 },
  },
};
