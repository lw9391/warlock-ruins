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
  /** From the press until the spell leaves the staff. */
  readonly windup: number;
  /** From one cast to the next, which is also how long the cast lasts. */
  readonly ticks: number;
  /** The first tick of the cast in which more than a roll may break it off. */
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
    windup: 21,
    ticks: 54,
    cancelTick: 34,
    flight: { speed: 28, reach: 30 },
    cone: null,
  },
  force: {
    element: 'push',
    damage: 5,
    mana: 25,
    windup: 27,
    ticks: 66,
    cancelTick: 42,
    flight: null,
    cone: { reach: 8, angle: Math.PI / 3 },
  },
  frost: {
    element: 'freeze',
    damage: 0,
    mana: 30,
    windup: 36,
    ticks: 84,
    cancelTick: 52,
    flight: null,
    cone: { reach: 6, angle: Math.PI / 3 },
  },
};
