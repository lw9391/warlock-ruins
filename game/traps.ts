import type { LevelTrap } from './level.ts';
import type { TrapReaction } from './reactions.ts';
import type { TrapKind, TrapPhase, TrapState } from './state.ts';

interface TrapRow {
  readonly damage: number;
  readonly damageToMonsters: number;
  /** Ticks. `ready` lasts until something steps on the plate. */
  readonly lasts: Readonly<Partial<Record<TrapPhase, number>>>;
  readonly reactions: readonly TrapReaction[];
}

/** DESIGN, section 7. */
export const TRAPS: Readonly<Record<TrapKind, TrapRow>> = {
  darts: {
    damage: 1,
    damageToMonsters: 20,
    lasts: { warning: 24, strike: 9, rest: 60 },
    reactions: [{ on: 'freeze', do: 'freeze', ticks: 480 }],
  },
};

export function startTrap({ id, kind }: LevelTrap): TrapState {
  return {
    id,
    phase: 'ready',
    tick: 1,
    length: TRAPS[kind].lasts.ready ?? 0,
    met: [],
    frozenTicks: 0,
  };
}
