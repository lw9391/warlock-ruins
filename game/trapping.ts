import type { Who } from './events.ts';
import { strikePlayer } from './hurt.ts';
import type { LevelTrap } from './level.ts';
import { MONSTERS } from './monsters.ts';
import { hurtMonster } from './prowling.ts';
import type { Reaction, Touch } from './reactions.ts';
import { alongLane, inArea, type Point } from './shapes.ts';
import type { GameState, TrapPhase, TrapState } from './state.ts';
import { TRAPS } from './traps.ts';
import { PLAYER_HEIGHT } from './tuning.ts';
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
  const traps = state.traps.map((trap) => {
    if (trap.id !== on) return trap;
    const stopped = trap.phase === 'ready' ? trap : enter(turn, trap, 'ready');
    return { ...stopped, frozenTicks: row.ticks };
  });
  return { ...state, traps };
}

function enter(turn: Turn, trap: TrapState, phase: TrapPhase): TrapState {
  const spec = turn.level.traps.find(({ id }) => id === trap.id);
  turn.tell({ type: 'trap-phase', who: trap.id, phase });
  const length = (spec && TRAPS[spec.kind].lasts[phase]) ?? 0;
  return { ...trap, phase, tick: 1, length, struck: [] };
}

const AFTER: Readonly<Partial<Record<TrapPhase, TrapPhase>>> = {
  warning: 'strike',
  strike: 'rest',
  rest: 'ready',
};

/** Time passes: ice melts, and a phase goes on or is over. */
export function passTraps(turn: Turn, state: GameState): GameState {
  const traps = state.traps.map((before, i) => {
    const spec = turn.level.traps[i];
    if (spec && before.frozenTicks === 1) {
      const { x, y, z } = spec;
      turn.tell({ type: 'wore-off', who: before.id, did: 'freeze', at: { x, y, z } });
    }
    const trap = { ...before, frozenTicks: Math.max(0, before.frozenTicks - 1) };
    const after = AFTER[trap.phase];
    if (!after || trap.tick < trap.length) return { ...trap, tick: trap.tick + 1 };
    return enter(turn, trap, after);
  });
  return { ...state, traps };
}

/** Steps on the plates set the traps off, and those that strike hit everybody in their lane. */
export function springTraps(turn: Turn, state: GameState): GameState {
  let next = state;
  for (const [i, spec] of turn.level.traps.entries()) {
    const trap = next.traps[i];
    if (!trap) continue;
    if (trap.phase === 'ready' && trap.frozenTicks === 0 && isPressed(spec, next)) {
      next = replace(next, enter(turn, trap, 'warning'));
    } else if (trap.phase === 'strike') {
      next = shoot(turn, next, spec, trap);
    }
  }
  return next;
}

const replace = (state: GameState, trap: TrapState): GameState => ({
  ...state,
  traps: state.traps.map((one) => (one.id === trap.id ? trap : one)),
});

const isPressed = ({ plate }: LevelTrap, { player, monsters }: GameState): boolean =>
  (player.onGround && player.doing?.kind !== 'die' && inArea(player, plate)) ||
  monsters.some((monster) => monster.phase !== 'dead' && inArea(monster, plate));

function shoot(turn: Turn, state: GameState, spec: LevelTrap, trap: TrapState): GameState {
  const { damage, damageToMonsters } = TRAPS[spec.kind];
  const isHit = (who: Who, at: Point, height: number): boolean =>
    !trap.struck.includes(who) &&
    alongLane(spec.lane, at) !== null &&
    at.y < spec.y + spec.height &&
    spec.y < at.y + height;

  let next = state;
  const struck = [...trap.struck];
  for (const { id, kind, phase, x, y, z } of state.monsters) {
    const { height } = MONSTERS[kind];
    if (phase === 'dead' || !isHit(id, { x, y, z }, height)) continue;
    const at = { x, y: y + height / 2, z };
    next = hurtMonster(turn, next, id, { by: trap.id, damage: damageToMonsters, spell: null, at });
    struck.push(id);
  }
  if (isHit('player', next.player, PLAYER_HEIGHT)) {
    const after = strikePlayer(turn, next, { by: trap.id, damage });
    next = after.state;
    if (after.done) struck.push('player');
  }
  return struck.length === trap.struck.length ? next : replace(next, { ...trap, struck });
}
