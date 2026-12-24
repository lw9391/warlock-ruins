import type { Element } from './reactions.ts';

export type Spell = 'ember' | 'force' | 'frost';

interface SpellRow {
  readonly element: Element;
  readonly damage: number;
  /** From one cast to the next, which is also how long the cast lasts. */
  readonly ticks: number;
  /** What it covers, or null for a spell that flies. */
  readonly cone: { readonly reach: number; readonly angle: number } | null;
}

/** DESIGN, section 4. Mana comes with task 1.4. Angles are of the whole cone, in radians. */
export const SPELLS: Readonly<Record<Spell, SpellRow>> = {
  ember: { element: 'burn', damage: 10, ticks: 27, cone: null },
  force: { element: 'push', damage: 5, ticks: 36, cone: { reach: 8, angle: Math.PI / 3 } },
  frost: { element: 'freeze', damage: 0, ticks: 48, cone: { reach: 6, angle: Math.PI / 3 } },
};
