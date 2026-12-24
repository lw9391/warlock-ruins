import type { Who } from './events.ts';
import type { Reaction, Touch } from './reactions.ts';
import type { GameState, TrapPhase, TrapState } from './state.ts';
import { TRAPS } from './traps.ts';
import type { Turn } from './turn.ts';

/** What one row does to a trap. */
export function touchTrap(
  turn: Turn,
  state: GameState,
  on: Who,
  row: Reaction,
  { at }: Touch,
): GameState {
  if (row.do !== 'freeze') return state;
  turn.tell({ type: 'reacted', who: on, did: row.do, at });
  // Whatever it was about to do does not happen any more.
  const traps = state.traps.map((trap) =>
    trap.id === on ? { ...enter(turn, trap, 'ready'), frozenTicks: row.ticks } : trap,
  );
  return { ...state, traps };
}

function enter(turn: Turn, trap: TrapState, phase: TrapPhase): TrapState {
  if (phase === trap.phase) return trap;
  const spec = turn.level.traps.find(({ id }) => id === trap.id);
  turn.tell({ type: 'trap-phase', who: trap.id, phase });
  return { ...trap, phase, tick: 1, length: (spec && TRAPS[spec.kind].lasts[phase]) ?? 0 };
}

export function passTraps(turn: Turn, state: GameState): GameState {
  const traps = state.traps.map((trap, i) => {
    const frozenTicks = Math.max(0, trap.frozenTicks - 1);
    const spec = turn.level.traps[i];
    if (spec && trap.frozenTicks === 1) {
      const { x, y, z } = spec;
      turn.tell({ type: 'wore-off', who: trap.id, did: 'freeze', at: { x, y, z } });
    }
    return { ...trap, frozenTicks, tick: trap.tick + 1 };
  });
  return { ...state, traps };
}
